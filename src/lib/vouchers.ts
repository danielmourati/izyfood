import { supabase } from '@/integrations/supabase/client';
import type { VoucherReceiptData } from '@/lib/escpos';
import { PIAUAI_VOUCHER_LOSS_DISCLAIMER, usesMinimalPiauaiVoucherLayout } from '@/lib/voucher-feature';
import type { Product } from '@/types';

export type VoucherStatus = 'emitida' | 'consumida' | 'cancelada';

export type VoucherExchangeReason = 'produto_esgotado' | 'desistencia' | 'outro';

export type VoucherDatePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'custom';

export const VOUCHER_DATE_PRESETS: { key: VoucherDatePreset; label: string }[] = [
  { key: 'all', label: 'Todas as datas' },
  { key: 'today', label: 'Hoje' },
  { key: 'yesterday', label: 'Ontem' },
  { key: 'this_week', label: 'Esta semana' },
  { key: 'last_week', label: 'Semana passada' },
  { key: 'this_month', label: 'Este mês' },
  { key: 'last_month', label: 'Mês passado' },
  { key: 'custom', label: 'Período' },
];

function formatDateInSaoPaulo(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function addCalendarDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  utc.setUTCDate(utc.getUTCDate() + deltaDays);
  return utc.toISOString().slice(0, 10);
}

function dayOfWeekForYmd(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

function dayBoundsSaoPaulo(fromDay?: string, toDay?: string): { from?: string; to?: string } {
  const out: { from?: string; to?: string } = {};
  if (fromDay && /^\d{4}-\d{2}-\d{2}$/.test(fromDay)) {
    out.from = new Date(`${fromDay}T00:00:00-03:00`).toISOString();
  }
  if (toDay && /^\d{4}-\d{2}-\d{2}$/.test(toDay)) {
    out.to = new Date(`${toDay}T23:59:59.999-03:00`).toISOString();
  }
  return out;
}

export function getVoucherDateRange(
  preset: VoucherDatePreset,
  opts?: { customFrom?: string; customTo?: string; referenceDate?: Date },
): { from?: string; to?: string } {
  if (preset === 'all') return {};
  if (preset === 'custom') {
    return dayBoundsSaoPaulo(opts?.customFrom, opts?.customTo);
  }

  const today = formatDateInSaoPaulo(opts?.referenceDate ?? new Date());
  if (preset === 'today') return dayBoundsSaoPaulo(today, today);
  if (preset === 'yesterday') {
    const yest = addCalendarDays(today, -1);
    return dayBoundsSaoPaulo(yest, yest);
  }
  if (preset === 'this_week') {
    const dow = dayOfWeekForYmd(today);
    const offsetFromMonday = (dow + 6) % 7;
    const start = addCalendarDays(today, -offsetFromMonday);
    return dayBoundsSaoPaulo(start, today);
  }
  if (preset === 'last_week') {
    const dow = dayOfWeekForYmd(today);
    const offsetFromMonday = (dow + 6) % 7;
    const thisWeekStart = addCalendarDays(today, -offsetFromMonday);
    const lastWeekStart = addCalendarDays(thisWeekStart, -7);
    const lastWeekEnd = addCalendarDays(thisWeekStart, -1);
    return dayBoundsSaoPaulo(lastWeekStart, lastWeekEnd);
  }
  if (preset === 'this_month') {
    const [y, m] = today.split('-');
    return dayBoundsSaoPaulo(`${y}-${m}-01`, today);
  }
  if (preset === 'last_month') {
    const [y, m] = today.split('-').map(Number);
    const prevYear = m === 1 ? y - 1 : y;
    const prevMonth = m === 1 ? 12 : m - 1;
    const prevMonthStr = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
    const lastDayNum = new Date(Date.UTC(prevYear, prevMonth, 0, 12, 0, 0)).getUTCDate();
    return dayBoundsSaoPaulo(
      `${prevMonthStr}-01`,
      `${prevMonthStr}-${String(lastDayNum).padStart(2, '0')}`,
    );
  }
  return {};
}

export function isVoucherInDateRange(
  issuedAt: string,
  range: { from?: string; to?: string },
): boolean {
  if (!range.from && !range.to) return true;
  const ts = Date.parse(issuedAt);
  if (Number.isNaN(ts)) return false;
  if (range.from && ts < Date.parse(range.from)) return false;
  if (range.to && ts > Date.parse(range.to)) return false;
  return true;
}

export function groupFinalizedBatchesByMonth<T extends { issuedAt: string }>(
  batches: T[],
): { monthKey: string; monthLabel: string; batches: T[] }[] {
  const map = new Map<string, { monthKey: string; monthLabel: string; batches: T[] }>();
  const labelFmt = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'America/Sao_Paulo',
  });

  for (const batch of batches) {
    const dateObj = new Date(batch.issuedAt);
    const monthKey = Number.isNaN(dateObj.getTime())
      ? '0000-00'
      : formatDateInSaoPaulo(dateObj).slice(0, 7);
    let group = map.get(monthKey);
    if (!group) {
      let monthLabel = 'Outros';
      if (monthKey !== '0000-00') {
        const rawLabel = labelFmt.format(dateObj);
        monthLabel = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
      }
      group = { monthKey, monthLabel, batches: [] };
      map.set(monthKey, group);
    }
    group.batches.push(batch);
  }

  return [...map.values()].sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}

export const VOUCHER_EXCHANGE_REASONS: { key: VoucherExchangeReason; label: string }[] = [
  { key: 'produto_esgotado', label: 'Produto esgotado / Não tem mais' },
  { key: 'desistencia', label: 'Desistência do cliente' },
  { key: 'outro', label: 'Outro motivo' },
];

export function computeVoucherExchangeDiff(originalUnitPrice: number, newUnitPrice: number): number {
  return Math.round((Number(newUnitPrice || 0) - Number(originalUnitPrice || 0)) * 100) / 100;
}

export function buildReplacementVoucher(params: {
  originalVoucher: ConsumptionVoucher;
  newProduct: Product;
  issuedBy?: string | null;
  issuedByName?: string | null;
  issuedAt?: string;
  replacementCode?: string;
}): ConsumptionVoucher {
  const { originalVoucher, newProduct } = params;
  return {
    id: crypto.randomUUID(),
    tenantId: originalVoucher.tenantId,
    batchId: originalVoucher.batchId,
    orderId: originalVoucher.orderId,
    saleId: originalVoucher.saleId,
    productId: newProduct.id,
    productName: newProduct.name,
    unitPrice: Number(newProduct.price),
    code: params.replacementCode || `F-${generateShortBatchPrefix(4)}-01`,
    sequenceNumber: 1,
    batchItemTotal: 1,
    status: 'emitida',
    issuedBy: params.issuedBy ?? originalVoucher.issuedBy ?? null,
    issuedByName: params.issuedByName ?? originalVoucher.issuedByName ?? null,
    issuedAt: params.issuedAt || new Date().toISOString(),
    redeemedAt: null,
    reprintCount: 0,
    expiresAt: originalVoucher.expiresAt ?? null,
  };
}

export interface ConsumptionVoucher {
  id: string;
  tenantId: string;
  batchId: string;
  orderId: string | null;
  saleId: string | null;
  productId: string | null;
  productName: string;
  unitPrice: number;
  code: string;
  sequenceNumber: number;
  batchItemTotal: number;
  status: VoucherStatus;
  issuedBy?: string | null;
  issuedByName?: string | null;
  issuedAt: string;
  redeemedAt?: string | null;
  reprintCount: number;
  expiresAt?: string | null;
}

export interface VoucherCartItem {
  product: Product;
  quantity: number;
}

const VOUCHER_CACHE_PREFIX = 'degust_vouchers_cache:';
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateShortBatchPrefix(length = 4): string {
  let out = '';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    return out;
  }
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

export function expandCartToVouchers(params: {
  tenantId: string;
  batchId?: string;
  orderId: string;
  saleId?: string | null;
  items: VoucherCartItem[];
  issuedBy?: string | null;
  issuedByName?: string | null;
  issuedAt?: string;
  batchCode?: string;
}): ConsumptionVoucher[] {
  const batchId = params.batchId || crypto.randomUUID();
  const issuedAt = params.issuedAt || new Date().toISOString();
  const prefix = (params.batchCode || generateShortBatchPrefix(4)).toUpperCase();
  const vouchers: ConsumptionVoucher[] = [];
  let globalIdx = 0;

  for (const line of params.items) {
    const qty = Math.max(0, Math.floor(line.quantity));
    for (let seq = 1; seq <= qty; seq += 1) {
      globalIdx += 1;
      vouchers.push({
        id: crypto.randomUUID(),
        tenantId: params.tenantId,
        batchId,
        orderId: params.orderId,
        saleId: params.saleId ?? null,
        productId: line.product.id,
        productName: line.product.name,
        unitPrice: Number(line.product.price),
        code: `F-${prefix}-${String(globalIdx).padStart(2, '0')}`,
        sequenceNumber: seq,
        batchItemTotal: qty,
        status: 'emitida',
        issuedBy: params.issuedBy ?? null,
        issuedByName: params.issuedByName ?? null,
        issuedAt,
        redeemedAt: null,
        reprintCount: 0,
        expiresAt: null,
      });
    }
  }

  return vouchers;
}

export function voucherToReceiptData(
  voucher: ConsumptionVoucher,
  opts?: { isReprint?: boolean; validityText?: string; tenantSlug?: string | null; storeName?: string | null },
): VoucherReceiptData {
  const minimalLayout = usesMinimalPiauaiVoucherLayout(opts?.tenantSlug);
  return {
    code: voucher.code,
    productName: voucher.productName,
    unitPrice: voucher.unitPrice,
    sequenceNumber: voucher.sequenceNumber,
    batchItemTotal: voucher.batchItemTotal,
    issuedAt: voucher.issuedAt,
    issuedByName: voucher.issuedByName || undefined,
    isReprint: Boolean(opts?.isReprint),
    validityText: opts?.validityText || 'Válida na data de emissão',
    ...(minimalLayout
      ? {
          minimalLayout: true,
          lossDisclaimer: PIAUAI_VOUCHER_LOSS_DISCLAIMER,
          storeNameOverride: opts?.storeName || 'PiaUai',
        }
      : {}),
  };
}

const PRIORITY_CATEGORY_KEYWORDS = ['cerveja', 'drink', 'bebida', 'destilado', 'dose', 'petisco'];

export function sortCategoriesForVouchers<T extends { name: string }>(categories: T[]): T[] {
  const rank = (name: string) => {
    const lower = name.toLowerCase();
    const idx = PRIORITY_CATEGORY_KEYWORDS.findIndex(k => lower.includes(k));
    return idx === -1 ? PRIORITY_CATEGORY_KEYWORDS.length : idx;
  };
  return [...categories].sort((a, b) => rank(a.name) - rank(b.name));
}

function readLocalVoucherCache(tenantId: string): ConsumptionVoucher[] {
  if (typeof localStorage === 'undefined' || !tenantId) return [];
  try {
    const raw = localStorage.getItem(`${VOUCHER_CACHE_PREFIX}${tenantId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as ConsumptionVoucher[]) : [];
  } catch {
    return [];
  }
}

function writeLocalVoucherCache(tenantId: string, vouchers: ConsumptionVoucher[]): void {
  if (typeof localStorage === 'undefined' || !tenantId) return;
  try {
    localStorage.setItem(`${VOUCHER_CACHE_PREFIX}${tenantId}`, JSON.stringify(vouchers.slice(0, 500)));
  } catch { }
}

function dbRowToVoucher(r: any): ConsumptionVoucher {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    batchId: r.batch_id,
    orderId: r.order_id ?? null,
    saleId: r.sale_id ?? null,
    productId: r.product_id ?? null,
    productName: r.product_name,
    unitPrice: Number(r.unit_price),
    code: r.code,
    sequenceNumber: Number(r.sequence_number),
    batchItemTotal: Number(r.batch_item_total),
    status: (r.status || 'emitida') as VoucherStatus,
    issuedBy: r.issued_by ?? null,
    issuedByName: r.issued_by_name ?? null,
    issuedAt: r.issued_at,
    redeemedAt: r.redeemed_at ?? null,
    reprintCount: Number(r.reprint_count || 0),
    expiresAt: r.expires_at ?? null,
  };
}

export async function insertVouchersBatch(
  tenantId: string,
  vouchers: ConsumptionVoucher[],
): Promise<{ persistedInDb: boolean }> {
  const existingLocal = readLocalVoucherCache(tenantId);
  writeLocalVoucherCache(tenantId, [...vouchers, ...existingLocal]);
  if (!tenantId || vouchers.length === 0) return { persistedInDb: true };

  const rows = vouchers.map(v => ({
    id: v.id,
    tenant_id: tenantId,
    batch_id: v.batchId,
    order_id: v.orderId,
    sale_id: v.saleId,
    product_id: v.productId,
    product_name: v.productName,
    unit_price: v.unitPrice,
    code: v.code,
    sequence_number: v.sequenceNumber,
    batch_item_total: v.batchItemTotal,
    status: v.status,
    issued_by: v.issuedBy ?? null,
    issued_by_name: v.issuedByName ?? null,
    issued_at: v.issuedAt,
    redeemed_at: v.redeemedAt ?? null,
    reprint_count: v.reprintCount,
    expires_at: v.expiresAt ?? null,
  }));

  try {
    const { error } = await (supabase.from('consumption_vouchers' as any) as any).insert(rows);
    if (error) {
      console.warn('[vouchers] fallback para cache local:', error);
      return { persistedInDb: false };
    }
    return { persistedInDb: true };
  } catch (err) {
    console.warn('[vouchers] erro ao salvar lote no banco:', err);
    return { persistedInDb: false };
  }
}

export async function fetchVouchersHistory(
  tenantId: string,
  opts?: number | { limit?: number; from?: string; to?: string },
): Promise<ConsumptionVoucher[]> {
  if (!tenantId) return [];
  const limit = typeof opts === 'number' ? opts : (opts?.limit ?? 300);
  const from = typeof opts === 'object' ? opts?.from : undefined;
  const to = typeof opts === 'object' ? opts?.to : undefined;
  const hasDateFilter = Boolean(from || to);

  try {
    let query = (supabase.from('consumption_vouchers' as any) as any)
      .select('*')
      .eq('tenant_id', tenantId);
    if (from) query = query.gte('issued_at', from);
    if (to) query = query.lte('issued_at', to);
    const { data, error } = await query
      .order('issued_at', { ascending: false })
      .order('code', { ascending: true })
      .limit(limit);
    if (!error && Array.isArray(data)) {
      const mapped = data.map(dbRowToVoucher);
      if (!hasDateFilter) {
        writeLocalVoucherCache(tenantId, mapped);
      }
      return mapped;
    }
  } catch (err) {
    console.warn('[vouchers] erro ao buscar histórico:', err);
  }
  return readLocalVoucherCache(tenantId).filter(v => isVoucherInDateRange(v.issuedAt, { from, to }));
}

export async function updateVoucherStatus(
  tenantId: string,
  voucherId: string,
  status: VoucherStatus,
): Promise<void> {
  const redeemedAt = status === 'consumida' ? new Date().toISOString() : null;
  const cached = readLocalVoucherCache(tenantId).map(v =>
    v.id === voucherId ? { ...v, status, redeemedAt } : v,
  );
  writeLocalVoucherCache(tenantId, cached);
  try {
    await (supabase.from('consumption_vouchers' as any) as any)
      .update({ status, redeemed_at: redeemedAt })
      .eq('tenant_id', tenantId)
      .eq('id', voucherId);
  } catch (err) {
    console.warn('[vouchers] erro ao atualizar status:', err);
  }
}

export async function redeemVouchersBatch(
  tenantId: string,
  voucherIds: string[],
): Promise<{ updatedCount: number }> {
  const uniqueIds = Array.from(new Set(voucherIds.filter(Boolean)));
  if (!tenantId || uniqueIds.length === 0) return { updatedCount: 0 };

  const idSet = new Set(uniqueIds);
  const redeemedAt = new Date().toISOString();
  const cached = readLocalVoucherCache(tenantId).map(v =>
    idSet.has(v.id) && v.status === 'emitida'
      ? { ...v, status: 'consumida' as VoucherStatus, redeemedAt }
      : v,
  );
  writeLocalVoucherCache(tenantId, cached);

  try {
    const { data, error } = await (supabase.from('consumption_vouchers' as any) as any)
      .update({ status: 'consumida', redeemed_at: redeemedAt })
      .eq('tenant_id', tenantId)
      .in('id', uniqueIds)
      .eq('status', 'emitida')
      .select('id');
    if (error) {
      console.warn('[vouchers] erro ao dar baixa em lote:', error);
      return { updatedCount: uniqueIds.length };
    }
    if (Array.isArray(data)) {
      return { updatedCount: data.length };
    }
  } catch (err) {
    console.warn('[vouchers] erro ao dar baixa em lote:', err);
  }
  return { updatedCount: uniqueIds.length };
}

export async function incrementVouchersReprint(tenantId: string, vouchers: ConsumptionVoucher[]): Promise<void> {
  if (!tenantId || vouchers.length === 0) return;
  const idSet = new Set(vouchers.map(v => v.id));
  const cached = readLocalVoucherCache(tenantId).map(v =>
    idSet.has(v.id) ? { ...v, reprintCount: (v.reprintCount || 0) + 1 } : v,
  );
  writeLocalVoucherCache(tenantId, cached);
  for (const v of vouchers) {
    try {
      await (supabase.from('consumption_vouchers' as any) as any)
        .update({ reprint_count: (v.reprintCount || 0) + 1 })
        .eq('tenant_id', tenantId)
        .eq('id', v.id);
    } catch (err) {
      console.warn('[vouchers] erro ao atualizar reprint_count:', err);
    }
  }
}

function isMissingVoucherTableError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function voucherToDbRow(v: ConsumptionVoucher, tenantId: string) {
  return {
    id: v.id,
    tenant_id: tenantId,
    batch_id: v.batchId,
    order_id: v.orderId,
    sale_id: v.saleId,
    product_id: v.productId,
    product_name: v.productName,
    unit_price: v.unitPrice,
    code: v.code,
    sequence_number: v.sequenceNumber,
    batch_item_total: v.batchItemTotal,
    status: v.status,
    issued_by: v.issuedBy ?? null,
    issued_by_name: v.issuedByName ?? null,
    issued_at: v.issuedAt,
    redeemed_at: v.redeemedAt ?? null,
    reprint_count: v.reprintCount,
    expires_at: v.expiresAt ?? null,
  };
}

export async function exchangeVoucher(params: {
  tenantId: string;
  originalVoucher: ConsumptionVoucher;
  newProduct: Product;
  issuedBy?: string | null;
  issuedByName?: string | null;
}): Promise<{ ok: boolean; newVoucher?: ConsumptionVoucher; persistedInDb: boolean; error?: string }> {
  const { tenantId, originalVoucher, newProduct, issuedBy, issuedByName } = params;
  if (!tenantId) {
    return { ok: false, persistedInDb: false, error: 'Loja não identificada.' };
  }
  if (originalVoucher.status !== 'emitida') {
    return { ok: false, persistedInDb: false, error: 'Apenas fichas com status Emitida podem ser trocadas.' };
  }

  let newVoucher = buildReplacementVoucher({
    originalVoucher,
    newProduct,
    issuedBy,
    issuedByName,
  });

  let persistedInDb = true;

  try {
    const { data: updatedRows, error: updErr } = await (supabase.from('consumption_vouchers' as any) as any)
      .update({ status: 'cancelada', redeemed_at: null })
      .eq('tenant_id', tenantId)
      .eq('id', originalVoucher.id)
      .eq('status', 'emitida')
      .select('id');

    if (updErr) {
      if (isMissingVoucherTableError(updErr)) {
        persistedInDb = false;
      } else {
        return { ok: false, persistedInDb: false, error: updErr.message || 'Erro ao cancelar ficha original.' };
      }
    } else if (Array.isArray(updatedRows) && updatedRows.length === 0) {
      return { ok: false, persistedInDb: true, error: 'Esta ficha já foi consumida ou cancelada.' };
    } else {
      let { error: insErr } = await (supabase.from('consumption_vouchers' as any) as any)
        .insert(voucherToDbRow(newVoucher, tenantId));

      if (insErr && String(insErr.code || '') === '23505') {
        newVoucher = buildReplacementVoucher({
          originalVoucher,
          newProduct,
          issuedBy,
          issuedByName,
        });
        const retry = await (supabase.from('consumption_vouchers' as any) as any)
          .insert(voucherToDbRow(newVoucher, tenantId));
        insErr = retry.error;
      }

      if (insErr) {
        // Roll back cancellation so the original voucher remains valid
        await (supabase.from('consumption_vouchers' as any) as any)
          .update({ status: 'emitida' })
          .eq('tenant_id', tenantId)
          .eq('id', originalVoucher.id);
        return { ok: false, persistedInDb: true, error: insErr.message || 'Erro ao emitir nova ficha.' };
      }
    }
  } catch (err: any) {
    console.warn('[vouchers] erro ao trocar ficha no banco:', err);
    persistedInDb = false;
  }

  const cached = readLocalVoucherCache(tenantId).map(v =>
    v.id === originalVoucher.id ? { ...v, status: 'cancelada' as VoucherStatus, redeemedAt: null } : v,
  );
  writeLocalVoucherCache(tenantId, [newVoucher, ...cached]);

  // Best-effort stock adjustment when replacing with a different product
  if (originalVoucher.productId !== newProduct.id) {
    try {
      if (originalVoucher.productId) {
        const { data: oldProd } = await supabase
          .from('products')
          .select('stock, control_stock')
          .eq('id', originalVoucher.productId)
          .maybeSingle();
        if (oldProd && oldProd.control_stock !== false) {
          await supabase
            .from('products')
            .update({ stock: Number(oldProd.stock) + 1 })
            .eq('id', originalVoucher.productId);
        }
      }
      const { data: nextProd } = await supabase
        .from('products')
        .select('stock, control_stock')
        .eq('id', newProduct.id)
        .maybeSingle();
      if (nextProd && nextProd.control_stock !== false) {
        await supabase
          .from('products')
          .update({ stock: Math.max(0, Number(nextProd.stock) - 1) })
          .eq('id', newProduct.id);
      }
    } catch (err) {
      console.warn('[vouchers] erro ao ajustar estoque na troca:', err);
    }
  }

  return { ok: true, newVoucher, persistedInDb };
}
