import { supabase } from '@/integrations/supabase/client';
import type { VoucherReceiptData } from '@/lib/escpos';
import { PIAUAI_VOUCHER_LOSS_DISCLAIMER, usesMinimalPiauaiVoucherLayout } from '@/lib/voucher-feature';
import type { Product } from '@/types';

export type VoucherStatus = 'emitida' | 'consumida' | 'cancelada';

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

export async function fetchVouchersHistory(tenantId: string, limit = 250): Promise<ConsumptionVoucher[]> {
  if (!tenantId) return [];
  try {
    const { data, error } = await (supabase.from('consumption_vouchers' as any) as any)
      .select('*')
      .eq('tenant_id', tenantId)
      .order('issued_at', { ascending: false })
      .order('code', { ascending: true })
      .limit(limit);
    if (!error && Array.isArray(data)) {
      const mapped = data.map(dbRowToVoucher);
      writeLocalVoucherCache(tenantId, mapped);
      return mapped;
    }
  } catch (err) {
    console.warn('[vouchers] erro ao buscar histórico:', err);
  }
  return readLocalVoucherCache(tenantId);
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
