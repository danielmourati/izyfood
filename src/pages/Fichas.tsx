import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Ticket, Search, Plus, Minus, Trash2, Printer, CheckCircle2, RefreshCw, Scissors, ShoppingBag, History, X, ChevronUp, ArrowLeftRight, Loader2, Calendar } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useStore } from '@/contexts/StoreContext';
import { usePrinter, NO_PRINT_HOST_MESSAGE, PRINT_QUEUED_MESSAGE } from '@/hooks/use-printer';
import { supabase } from '@/integrations/supabase/client';
import { CheckoutModal } from '@/components/CheckoutModal';
import { MasterPasswordConfirmModal } from '@/components/MasterPasswordConfirmModal';
import { VoucherExchangeModal, type VoucherExchangeConfirmPayload } from '@/components/VoucherExchangeModal';
import { hasTenantMasterPassword } from '@/lib/master-password';
import { logAudit } from '@/lib/audit';
import { fmt } from '@/lib/utils';
import { isProductOutOfStock, OUT_OF_STOCK_MESSAGE } from '@/lib/stock';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { Order, OrderItem, Product } from '@/types';
import {
  type ConsumptionVoucher,
  type VoucherCartItem,
  type VoucherDatePreset,
  type VoucherStatus,
  VOUCHER_DATE_PRESETS,
  computeVoucherExchangeDiff,
  exchangeVoucher,
  expandCartToVouchers,
  fetchVouchersHistory,
  getVoucherDateRange,
  groupFinalizedBatchesByMonth,
  incrementVouchersReprint,
  insertVouchersBatch,
  isVoucherInDateRange,
  redeemVouchersBatch,
  sortCategoriesForVouchers,
  updateVoucherStatus,
  voucherToReceiptData,
} from '@/lib/vouchers';

const STATUS_BADGE: Record<VoucherStatus, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
  emitida: { label: 'Emitida', variant: 'default' },
  consumida: { label: 'Consumida', variant: 'secondary' },
  cancelada: { label: 'Cancelada', variant: 'destructive' },
};

export default function Fichas() {
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const { user, isAdmin } = useAuth();
  const effectiveSlug = routeSlug || user?.tenantSlug;
  const { products, categories } = useStore();
  const { printVouchers, printBill } = usePrinter();

  const [activeTab, setActiveTab] = useState<'emitir' | 'historico'>('emitir');
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [cart, setCart] = useState<VoucherCartItem[]>([]);
  const [alsoPrintSummary, setAlsoPrintSummary] = useState(true);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [draftOrder, setDraftOrder] = useState<Order | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});

  const pageScrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [history, setHistory] = useState<ConsumptionVoucher[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | VoucherStatus>('all');
  const [datePreset, setDatePreset] = useState<VoucherDatePreset>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [reprintTarget, setReprintTarget] = useState<ConsumptionVoucher[] | null>(null);
  const [reprintRequirePassword, setReprintRequirePassword] = useState(false);
  const [exchangeVoucherTarget, setExchangeVoucherTarget] = useState<ConsumptionVoucher | null>(null);
  const [pendingExchange, setPendingExchange] = useState<{
    voucher: ConsumptionVoucher;
    payload: VoucherExchangeConfirmPayload;
  } | null>(null);
  const [exchangeRequirePassword, setExchangeRequirePassword] = useState(false);
  const [exchanging, setExchanging] = useState(false);
  const [redeemBatchTarget, setRedeemBatchTarget] = useState<{
    batchId: string;
    vouchers: ConsumptionVoucher[];
  } | null>(null);
  const [redeemingBatch, setRedeemingBatch] = useState(false);

  const dateRange = useMemo(
    () => getVoucherDateRange(datePreset, { customFrom, customTo }),
    [datePreset, customFrom, customTo],
  );

  const loadHistory = useCallback(async () => {
    if (!user?.tenantId) return;
    setLoadingHistory(true);
    try {
      const rows = await fetchVouchersHistory(user.tenantId, {
        limit: datePreset === 'all' ? 300 : 1000,
        from: dateRange.from,
        to: dateRange.to,
      });
      setHistory(rows);
    } finally {
      setLoadingHistory(false);
    }
  }, [user?.tenantId, datePreset, dateRange.from, dateRange.to]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const orderedCategories = useMemo(() => sortCategoriesForVouchers(categories), [categories]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(p => {
      if (p.active === false) return false;
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.searchCode || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      );
    });
  }, [products, selectedCategoryId, search]);

  const totalVouchersCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart],
  );
  const totalAmount = useMemo(
    () => cart.reduce((sum, item) => sum + Number(item.product.price) * item.quantity, 0),
    [cart],
  );

  const clearQtyDraft = (productId: string) => {
    setQtyDrafts(prev => {
      if (!(productId in prev)) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const addQuantity = (product: Product, delta: number) => {
    if (delta <= 0) return;
    if (isProductOutOfStock(product)) {
      toast.error(OUT_OF_STOCK_MESSAGE);
      return;
    }
    clearQtyDraft(product.id);
    setCart(prev => {
      const idx = prev.findIndex(c => c.product.id === product.id);
      if (idx === -1) return [...prev, { product, quantity: delta }];
      return prev.map((c, i) => (i === idx ? { ...c, quantity: c.quantity + delta } : c));
    });
  };

  const setItemQuantity = (productId: string, rawQty: number, keepDraft = false) => {
    const qty = Math.floor(rawQty);
    if (!keepDraft) {
      clearQtyDraft(productId);
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      clearQtyDraft(productId);
      setCart(prev => prev.filter(c => c.product.id !== productId));
      return;
    }
    setCart(prev => prev.map(c => (c.product.id === productId ? { ...c, quantity: qty } : c)));
  };

  const decrementProduct = (productId: string) => {
    const current = cart.find(c => c.product.id === productId);
    if (!current) return;
    setItemQuantity(productId, current.quantity - 1);
  };

  const removeFromCart = (productId: string) => {
    clearQtyDraft(productId);
    setCart(prev => prev.filter(c => c.product.id !== productId));
  };

  const clearCart = () => {
    setQtyDrafts({});
    setCart([]);
  };

  const handleAddMoreItems = () => {
    setMobileCartOpen(false);
    setSearch('');
    setSelectedCategoryId('all');
    pageScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
  };

  const handleOpenCheckout = () => {
    if (!user?.tenantId || cart.length === 0) return;
    setMobileCartOpen(false);
    const orderItems: OrderItem[] = cart.map(c => ({
      id: crypto.randomUUID(),
      productId: c.product.id,
      name: c.product.name,
      price: Number(c.product.price),
      quantity: c.quantity,
      subtotal: Number(c.product.price) * c.quantity,
      addedBy: user.id,
      addedByName: user.name,
      printed: true,
    }));

    setDraftOrder({
      id: crypto.randomUUID(),
      openedBy: user.id,
      openedByName: user.name,
      items: orderItems,
      total: totalAmount,
      orderType: 'balcao',
      status: 'aberto',
      pickupNotes: `Fichas de consumação (${totalVouchersCount})`,
      createdAt: new Date().toISOString(),
    });
    setCheckoutOpen(true);
  };

  const handleBeforeCompleteSale = async (finalOrder: Order) => {
    if (!user?.tenantId) throw new Error('Loja não identificada.');
    const payload: Record<string, unknown> = {
      id: finalOrder.id,
      tenant_id: user.tenantId,
      opened_by: finalOrder.openedBy || user.id,
      opened_by_name: finalOrder.openedByName || user.name,
      items: finalOrder.items,
      total: finalOrder.total,
      order_type: 'balcao',
      status: 'aberto',
      pickup_notes: finalOrder.pickupNotes || `Fichas de consumação (${totalVouchersCount})`,
    };
    const { error } = await supabase.from('orders').insert(payload as any);
    if (error && (error as any).code !== '23505') {
      throw error;
    }
  };

  const handleCheckoutComplete = async (finalizedOrder?: Order) => {
    if (!user?.tenantId || !finalizedOrder) return;
    const cartSnapshot = [...cart];

    let saleId: string | null = null;
    try {
      const { data: saleRow } = await supabase
        .from('sales')
        .select('id')
        .eq('order_id', finalizedOrder.id)
        .order('date', { ascending: false })
        .limit(1)
        .maybeSingle();
      saleId = (saleRow as any)?.id ?? null;
    } catch { }

    const vouchers = expandCartToVouchers({
      tenantId: user.tenantId,
      orderId: finalizedOrder.id,
      saleId,
      items: cartSnapshot,
      issuedBy: user.id,
      issuedByName: user.name,
      issuedAt: finalizedOrder.completedAt || new Date().toISOString(),
    });

    const { persistedInDb } = await insertVouchersBatch(user.tenantId, vouchers);
    if (!persistedInDb) {
      toast.warning('Fichas geradas localmente; verifique se a tabela consumption_vouchers foi aplicada no banco.');
    }

    const receipts = vouchers.map(v =>
      voucherToReceiptData(v, { tenantSlug: effectiveSlug, storeName: user?.tenantName }),
    );
    try {
      const printRes = await printVouchers(receipts);
      if (printRes?.queued) {
        toast.success(printRes.hostOnline === false ? NO_PRINT_HOST_MESSAGE : PRINT_QUEUED_MESSAGE);
      } else if (printRes?.ok === false) {
        toast.warning(`Pagamento registrado, mas a impressão falhou: ${printRes.reason || 'verifique a impressora'}. Você pode reimprimir na aba Histórico.`);
      } else {
        toast.success(`${vouchers.length} ficha(s) gerada(s) e enviada(s) para impressão com corte individual!`);
      }
    } catch (err: any) {
      toast.warning(`Pagamento registrado, mas falhou ao imprimir fichas: ${err?.message || 'erro de impressora'}`);
    }

    if (alsoPrintSummary) {
      try {
        await printBill(finalizedOrder);
      } catch { }
    }

    void logAudit({
      userId: user.id,
      userName: user.name,
      action: 'issue_vouchers',
      entityType: 'consumption_voucher',
      entityId: vouchers[0]?.batchId,
      details: {
        order_id: finalizedOrder.id,
        quantidade_fichas: vouchers.length,
        total: finalizedOrder.total,
        itens: cartSnapshot.map(c => `${c.quantity}x ${c.product.name}`),
      },
    });

    setCart([]);
    setQtyDrafts({});
    setDraftOrder(null);
    void loadHistory();
  };

  const requestReprint = async (targets: ConsumptionVoucher[]) => {
    const eligible = targets.filter(v => v.status === 'emitida');
    if (!user?.tenantId || eligible.length === 0) return;
    const hasMaster = await hasTenantMasterPassword(user.tenantId);
    if (hasMaster && !isAdmin) {
      setReprintRequirePassword(true);
      setReprintTarget(eligible);
      return;
    }
    setReprintRequirePassword(false);
    setReprintTarget(eligible);
  };

  const executeReprint = async (payload: { reason: string; authorizedByPassword: boolean }) => {
    if (!user?.tenantId || !reprintTarget || reprintTarget.length === 0) return;
    const targets = reprintTarget;
    setReprintTarget(null);

    try {
      const receipts = targets.map(v =>
        voucherToReceiptData(v, { isReprint: true, tenantSlug: effectiveSlug, storeName: user?.tenantName }),
      );
      const res = await printVouchers(receipts);
      if (res?.ok === false && !res?.queued) {
        toast.error(res.reason || 'Não foi possível reimprimir as fichas.');
        return;
      }
      await incrementVouchersReprint(user.tenantId, targets);
      void logAudit({
        userId: user.id,
        userName: user.name,
        action: 'reprint_voucher',
        entityType: 'consumption_voucher',
        entityId: targets.length === 1 ? targets[0].id : targets[0].batchId,
        details: {
          quantidade: targets.length,
          codigos: targets.map(t => t.code),
          motivo: payload.reason,
          autorizado_por_senha_mestra: payload.authorizedByPassword,
        },
      });
      toast.success(
        res?.queued
          ? `Reimpressão de ${targets.length} ficha(s) enviada para o caixa.`
          : `${targets.length} ficha(s) reimpressa(s) com sucesso!`,
      );
      void loadHistory();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao reimprimir fichas.');
    }
  };

  const handleRedeemVoucher = async (voucher: ConsumptionVoucher) => {
    if (!user?.tenantId || voucher.status !== 'emitida') return;
    await updateVoucherStatus(user.tenantId, voucher.id, 'consumida');
    void logAudit({
      userId: user.id,
      userName: user.name,
      action: 'redeem_voucher',
      entityType: 'consumption_voucher',
      entityId: voucher.id,
      details: { codigo: voucher.code, produto: voucher.productName },
    });
    toast.success(`Ficha ${voucher.code} marcada como consumida.`);
    void loadHistory();
  };

  const handleConfirmRedeemBatch = async () => {
    if (!user?.tenantId || !redeemBatchTarget || redeemBatchTarget.vouchers.length === 0 || redeemingBatch) {
      return;
    }
    const target = redeemBatchTarget;
    setRedeemingBatch(true);
    try {
      const { updatedCount } = await redeemVouchersBatch(
        user.tenantId,
        target.vouchers.map(v => v.id),
      );
      void logAudit({
        userId: user.id,
        userName: user.name,
        action: 'redeem_vouchers_batch',
        entityType: 'consumption_voucher',
        entityId: target.batchId,
        details: {
          quantidade: updatedCount,
          codigos: target.vouchers.map(v => v.code),
          produtos: target.vouchers.map(v => v.productName),
        },
      });
      toast.success(`${updatedCount} ficha(s) baixada(s) como consumida(s)!`);
      setRedeemBatchTarget(null);
      void loadHistory();
    } finally {
      setRedeemingBatch(false);
    }
  };

  const executeExchange = async (
    voucher: ConsumptionVoucher,
    payload: VoucherExchangeConfirmPayload,
    authInfo: { reason: string; authorizedByPassword: boolean },
  ) => {
    if (!user?.tenantId) return;
    setExchanging(true);
    try {
      const res = await exchangeVoucher({
        tenantId: user.tenantId,
        originalVoucher: voucher,
        newProduct: payload.newProduct,
        issuedBy: user.id,
        issuedByName: user.name,
      });
      if (!res.ok || !res.newVoucher) {
        toast.error(res.error || 'Não foi possível realizar a troca da ficha.');
        return;
      }

      const diff = computeVoucherExchangeDiff(voucher.unitPrice, Number(payload.newProduct.price));
      let financialNote = 'sem_diferenca';

      if (diff > 0 && payload.recordFinancialAdjustment) {
        try {
          const { error: saleErr } = await supabase.from('sales').insert({
            id: crypto.randomUUID(),
            tenant_id: user.tenantId,
            order_id: null,
            total: diff,
            payment_method: payload.paymentMethod,
            date: new Date().toISOString(),
            items: [
              {
                id: crypto.randomUUID(),
                productId: payload.newProduct.id,
                name: `Diferença troca (${voucher.code}: ${voucher.productName} → ${payload.newProduct.name})`,
                price: diff,
                quantity: 1,
                subtotal: diff,
              },
            ],
          } as any);
          if (saleErr) {
            toast.warning(`Troca concluída, mas falhou ao registrar diferença de R$ ${fmt(diff)} nas vendas.`);
            financialNote = 'erro_venda_diferenca';
          } else {
            financialNote = `venda_diferenca_${payload.paymentMethod}`;
          }
        } catch {
          toast.warning(`Troca concluída, mas falhou ao registrar diferença de R$ ${fmt(diff)} nas vendas.`);
          financialNote = 'erro_venda_diferenca';
        }
      } else if (diff < 0 && payload.recordFinancialAdjustment) {
        try {
          const { data: openReg } = await supabase
            .from('cash_registers')
            .select('id')
            .eq('tenant_id', user.tenantId)
            .eq('status', 'aberto')
            .order('opened_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (openReg?.id) {
            const { error: movErr } = await supabase.from('cash_movements').insert({
              tenant_id: user.tenantId,
              cash_register_id: openReg.id,
              type: 'saida',
              amount: Math.abs(diff),
              description: `Troca ficha ${voucher.code} → ${res.newVoucher.code} (${voucher.productName} → ${payload.newProduct.name})`,
            } as any);
            if (movErr) {
              toast.warning(`Troca concluída, mas falhou ao registrar saída de R$ ${fmt(Math.abs(diff))} no caixa.`);
              financialNote = 'erro_saida_caixa';
            } else {
              financialNote = 'saida_caixa';
            }
          } else {
            toast.warning(`Troca concluída, mas não há caixa aberto para registrar a devolução de R$ ${fmt(Math.abs(diff))}.`);
            financialNote = 'caixa_fechado';
          }
        } catch {
          toast.warning(`Troca concluída, mas falhou ao registrar saída de R$ ${fmt(Math.abs(diff))} no caixa.`);
          financialNote = 'erro_saida_caixa';
        }
      }

      if (payload.printNewVoucher) {
        try {
          const receipt = voucherToReceiptData(res.newVoucher, {
            isReprint: false,
            tenantSlug: effectiveSlug,
            storeName: user?.tenantName,
          });
          const printRes = await printVouchers([receipt]);
          if (printRes?.queued) {
            toast.success(printRes.hostOnline === false ? NO_PRINT_HOST_MESSAGE : PRINT_QUEUED_MESSAGE);
          } else if (printRes?.ok === false) {
            toast.warning(`Troca realizada, mas a impressão da nova ficha falhou: ${printRes.reason || 'verifique a impressora'}.`);
          }
        } catch (err: any) {
          toast.warning(`Troca realizada, mas falhou ao imprimir nova ficha: ${err?.message || 'erro de impressora'}`);
        }
      }

      void logAudit({
        userId: user.id,
        userName: user.name,
        action: 'exchange_voucher',
        entityType: 'consumption_voucher',
        entityId: voucher.id,
        details: {
          ficha_anterior: voucher.code,
          produto_anterior: voucher.productName,
          valor_anterior: voucher.unitPrice,
          nova_ficha: res.newVoucher.code,
          novo_produto: payload.newProduct.name,
          novo_valor: Number(payload.newProduct.price),
          diferenca: diff,
          motivo: authInfo.reason || payload.reasonText,
          motivo_chave: payload.reasonKey,
          forma_pagamento_diferenca: diff > 0 ? payload.paymentMethod : null,
          movimentacao_financeira: financialNote,
          autorizado_por_senha_mestra: authInfo.authorizedByPassword,
        },
      });

      toast.success(`Ficha ${voucher.code} cancelada e trocada por ${res.newVoucher.code} (${payload.newProduct.name})!`);
      void loadHistory();
    } finally {
      setExchanging(false);
    }
  };

  const handleExchangeModalConfirm = async (payload: VoucherExchangeConfirmPayload) => {
    if (!user?.tenantId || !exchangeVoucherTarget) return;
    const voucher = exchangeVoucherTarget;
    setExchangeVoucherTarget(null);

    const hasMaster = await hasTenantMasterPassword(user.tenantId);
    if (hasMaster && !isAdmin) {
      setExchangeRequirePassword(true);
      setPendingExchange({ voucher, payload });
      return;
    }

    setExchangeRequirePassword(false);
    await executeExchange(voucher, payload, {
      reason: payload.reasonText,
      authorizedByPassword: false,
    });
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return history.filter(v => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (!isVoucherInDateRange(v.issuedAt, dateRange)) return false;
      if (!q) return true;
      return (
        v.code.toLowerCase().includes(q) ||
        v.productName.toLowerCase().includes(q) ||
        (v.issuedByName || '').toLowerCase().includes(q)
      );
    });
  }, [history, historySearch, statusFilter, dateRange]);

  const groupedBatches = useMemo(() => {
    const map = new Map<string, ConsumptionVoucher[]>();
    for (const v of filteredHistory) {
      const list = map.get(v.batchId) || [];
      list.push(v);
      map.set(v.batchId, list);
    }
    return [...map.entries()].map(([batchId, vouchers]) => {
      const activeVouchers = vouchers.filter(v => v.status !== 'cancelada');
      const emittedVouchers = vouchers.filter(v => v.status === 'emitida');
      return {
        batchId,
        vouchers,
        activeVouchers,
        emittedVouchers,
        issuedAt: vouchers[0].issuedAt,
        issuedByName: vouchers[0].issuedByName || 'Caixa',
        totalValue: activeVouchers.reduce((s, v) => s + v.unitPrice, 0),
      };
    });
  }, [filteredHistory]);

  const openBatches = useMemo(
    () => groupedBatches.filter(b => b.emittedVouchers.length > 0),
    [groupedBatches],
  );
  const finalizedBatches = useMemo(
    () => groupedBatches.filter(b => b.emittedVouchers.length === 0),
    [groupedBatches],
  );
  const finalizedByMonth = useMemo(
    () => groupFinalizedBatchesByMonth(finalizedBatches),
    [finalizedBatches],
  );

  const renderCartContent = (surface: 'desktop' | 'mobile') => {
    const switchId = `voucher-print-summary-${surface}`;
    return (
      <div className="space-y-4">
        {cart.length === 0 ? (
          <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
            Selecione os itens e quantidades ao lado (ex.: +10 cervejas, +5 drinks) para gerar as fichas.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {cart.map(item => {
              const draftValue = qtyDrafts[item.product.id] ?? String(item.quantity);
              return (
                <div key={item.product.id} className="rounded-lg border p-2.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-tight">{item.product.name}</p>
                      <p className="text-xs text-muted-foreground">
                        Unit: R$ {fmt(item.product.price)} · Subtotal: <span className="font-semibold text-foreground">R$ {fmt(Number(item.product.price) * item.quantity)}</span>
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive shrink-0"
                      onClick={() => removeFromCart(item.product.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-7 w-7"
                      onClick={() => setItemQuantity(item.product.id, item.quantity - 1)}
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </Button>
                    <Input
                      type="number"
                      min={1}
                      value={draftValue}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setQtyDrafts(prev => ({ ...prev, [item.product.id]: raw }));
                        const parsed = parseInt(raw, 10);
                        if (Number.isFinite(parsed) && parsed >= 1) {
                          setItemQuantity(item.product.id, parsed, true);
                        }
                      }}
                      onBlur={(e) => {
                        const parsed = parseInt(e.target.value, 10);
                        const committed = Number.isFinite(parsed) && parsed >= 1 ? parsed : item.quantity;
                        setItemQuantity(item.product.id, committed);
                      }}
                      className="h-7 w-20 text-center font-bold tabular-nums"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-7 w-7"
                      onClick={() => setItemQuantity(item.product.id, item.quantity + 1)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                    <span className="text-[11px] text-muted-foreground ml-auto">
                      {item.quantity} ficha{item.quantity > 1 ? 's' : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {cart.length > 0 && (
          <Button
            type="button"
            variant="outline"
            onClick={handleAddMoreItems}
            className="w-full gap-1.5 border-dashed border-primary/50 text-primary hover:bg-primary/5"
          >
            <Plus className="h-4 w-4" />
            Adicionar mais itens
          </Button>
        )}

        <div className="rounded-lg bg-muted/60 p-3 space-y-1.5 text-sm">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Produtos diferentes no lote</span>
            <span className="font-bold text-foreground tabular-nums">{cart.length}</span>
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Fichas individuais a imprimir</span>
            <span className="font-bold text-foreground tabular-nums">{totalVouchersCount}</span>
          </div>
          <div className="flex justify-between items-baseline">
            <span className="font-semibold">Total a pagar</span>
            <span className="text-lg font-extrabold text-primary tabular-nums">R$ {fmt(totalAmount)}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-lg border p-2.5">
          <Label htmlFor={switchId} className="text-xs cursor-pointer">
            Imprimir também resumo do pagamento
          </Label>
          <Switch
            id={switchId}
            checked={alsoPrintSummary}
            onCheckedChange={setAlsoPrintSummary}
          />
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={cart.length === 0}
            onClick={clearCart}
            className="shrink-0"
          >
            Limpar
          </Button>
          <Button
            type="button"
            disabled={cart.length === 0}
            onClick={handleOpenCheckout}
            className="flex-1 gap-2 font-bold"
          >
            <Printer className="h-4 w-4" />
            Pagar e Emitir {totalVouchersCount > 0 ? `${totalVouchersCount} Ficha${totalVouchersCount > 1 ? 's' : ''}` : 'Fichas'}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={pageScrollRef}
      className={`h-full overflow-y-auto p-4 md:p-6 space-y-4 ${activeTab === 'emitir' && cart.length > 0 ? 'pb-28 lg:pb-6' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Ticket className="h-6 w-6 text-primary" />
            Fichas de Consumação
          </h1>
          <p className="text-sm text-muted-foreground">
            Venda antecipada com impressão individualizada e corte automático a cada ficha.
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'emitir' | 'historico')} className="space-y-4">
        <TabsList>
          <TabsTrigger value="emitir" className="gap-1.5">
            <ShoppingBag className="h-4 w-4" /> Emitir Fichas
          </TabsTrigger>
          <TabsTrigger value="historico" className="gap-1.5">
            <History className="h-4 w-4" /> Histórico & Reimpressão ({history.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="emitir" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Seleção de Produtos */}
            <div className="lg:col-span-7 xl:col-span-8 space-y-3">
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={searchInputRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar cerveja, drink, dose, petisco..."
                  className="pl-9 pr-9"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Limpar busca"
                    onClick={() => {
                      setSearch('');
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={selectedCategoryId === 'all' ? 'default' : 'outline'}
                  onClick={() => setSelectedCategoryId('all')}
                  className="h-7 text-xs"
                >
                  Todas
                </Button>
                {orderedCategories.map(cat => (
                  <Button
                    key={cat.id}
                    type="button"
                    size="sm"
                    variant={selectedCategoryId === cat.id ? 'default' : 'outline'}
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className="h-7 text-xs"
                  >
                    {cat.name}
                  </Button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {filteredProducts.map(prod => {
                  const inCart = cart.find(c => c.product.id === prod.id);
                  const outOfStock = isProductOutOfStock(prod);
                  return (
                    <Card key={prod.id} className={outOfStock ? 'opacity-60 bg-muted/30' : inCart ? 'border-primary/60 bg-primary/5' : ''}>
                      <CardContent className="p-3 flex flex-col justify-between gap-2.5 h-full">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm leading-snug">{prod.name}</p>
                            <p className={`text-xs font-bold mt-0.5 ${outOfStock ? 'text-muted-foreground' : 'text-primary'}`}>R$ {fmt(prod.price)}</p>
                          </div>
                          {outOfStock ? (
                            <Badge variant="destructive" className="shrink-0 text-[10px]">
                              Sem estoque
                            </Badge>
                          ) : inCart ? (
                            <Badge variant="default" className="shrink-0 tabular-nums">
                              {inCart.quantity}x
                            </Badge>
                          ) : null}
                        </div>
                        <div className={`grid gap-1.5 ${inCart ? 'grid-cols-4' : 'grid-cols-3'}`}>
                          {inCart && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs font-bold text-destructive hover:text-destructive"
                              onClick={() => decrementProduct(prod.id)}
                            >
                              -1
                            </Button>
                          )}
                          <Button type="button" size="sm" variant="outline" disabled={outOfStock} className="h-8 text-xs font-bold" onClick={() => addQuantity(prod, 1)}>
                            +1
                          </Button>
                          <Button type="button" size="sm" variant="outline" disabled={outOfStock} className="h-8 text-xs font-bold" onClick={() => addQuantity(prod, 5)}>
                            +5
                          </Button>
                          <Button type="button" size="sm" variant="secondary" disabled={outOfStock} className="h-8 text-xs font-bold" onClick={() => addQuantity(prod, 10)}>
                            +10
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <p className="text-sm text-muted-foreground col-span-full py-8 text-center">
                    Nenhum produto encontrado com o filtro atual.
                  </p>
                )}
              </div>
            </div>

            {/* Resumo do Lote (Desktop) */}
            <Card className="hidden lg:block lg:col-span-5 xl:col-span-4 sticky top-4">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span>Lote de Fichas</span>
                    {cart.length > 0 && (
                      <span className="text-xs font-normal text-muted-foreground">
                        ({cart.length} {cart.length === 1 ? 'item' : 'itens'})
                      </span>
                    )}
                  </div>
                  <Badge variant="outline" className="gap-1 shrink-0">
                    <Scissors className="h-3 w-3" />
                    {totalVouchersCount} corte{totalVouchersCount === 1 ? '' : 's'}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {renderCartContent('desktop')}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="historico" className="space-y-4">
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar por código (F-...), produto ou atendente..."
                className="pl-9"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'emitida', 'consumida', 'cancelada'] as const).map(st => (
                <Button
                  key={st}
                  type="button"
                  size="sm"
                  variant={statusFilter === st ? 'default' : 'outline'}
                  onClick={() => setStatusFilter(st)}
                  className="h-8 text-xs"
                >
                  {st === 'all' ? 'Todas' : STATUS_BADGE[st].label}
                </Button>
              ))}
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => void loadHistory()} disabled={loadingHistory}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loadingHistory ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
          </div>

          <div className="flex flex-wrap gap-1.5 items-center">
            <Calendar className="h-3.5 w-3.5 text-muted-foreground mr-0.5 shrink-0" />
            {VOUCHER_DATE_PRESETS.map(p => (
              <Button
                key={p.key}
                type="button"
                size="sm"
                variant={datePreset === p.key ? 'default' : 'outline'}
                onClick={() => setDatePreset(p.key)}
                className="h-7 text-xs px-2.5"
              >
                {p.label}
              </Button>
            ))}
            {datePreset === 'custom' && (
              <div className="flex flex-wrap items-center gap-1.5 ml-1">
                <Input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-7 text-xs w-36"
                  aria-label="Data inicial"
                />
                <span className="text-xs text-muted-foreground">até</span>
                <Input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-7 text-xs w-36"
                  aria-label="Data final"
                />
              </div>
            )}
          </div>

          {groupedBatches.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Nenhuma ficha encontrada para os filtros selecionados.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {openBatches.length > 0 && (
                <div className="space-y-3">
                  {openBatches.map(batch => (
                    <Card key={batch.batchId}>
                      <CardHeader className="py-3 px-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b bg-muted/30 space-y-0">
                        <div className="text-xs space-y-0.5 min-w-0">
                          <div className="font-semibold text-sm">
                            Lote · {batch.vouchers.length} ficha{batch.vouchers.length > 1 ? 's' : ''} · R$ {fmt(batch.totalValue)}
                          </div>
                          <div className="text-muted-foreground">
                            {new Date(batch.issuedAt).toLocaleString('pt-BR')} · Operador: {batch.issuedByName}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1.5 text-xs flex-1 sm:flex-none justify-center"
                            onClick={() => void requestReprint(batch.emittedVouchers)}
                          >
                            <Printer className="h-3.5 w-3.5 shrink-0" />
                            <span>Reimprimir lote ({batch.emittedVouchers.length})</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-8 gap-1.5 text-xs flex-1 sm:flex-none justify-center"
                            onClick={() => setRedeemBatchTarget({ batchId: batch.batchId, vouchers: batch.emittedVouchers })}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Dar baixa em lote ({batch.emittedVouchers.length})</span>
                          </Button>
                        </div>
                      </CardHeader>
                      <CardContent className="p-0 divide-y">
                        {batch.vouchers.map(v => {
                          const badge = STATUS_BADGE[v.status] || STATUS_BADGE.emitida;
                          return (
                            <div key={v.id} className="px-3 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs">
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                    <span className="font-mono font-bold text-primary whitespace-nowrap shrink-0">{v.code}</span>
                                    <span className="font-semibold text-sm text-foreground break-words">{v.productName}</span>
                                  </div>
                                  <span className="font-bold text-sm tabular-nums shrink-0 sm:hidden">R$ {fmt(v.unitPrice)}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge variant="outline" className="text-[10px] whitespace-nowrap">
                                    Ficha {String(v.sequenceNumber).padStart(2, '0')}/{String(v.batchItemTotal).padStart(2, '0')}
                                  </Badge>
                                  <Badge variant={badge.variant} className="text-[10px] whitespace-nowrap">{badge.label}</Badge>
                                  {v.reprintCount > 0 && (
                                    <Badge variant="secondary" className="text-[10px] whitespace-nowrap">
                                      Reimpressa {v.reprintCount}x
                                    </Badge>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 sm:shrink-0">
                                <span className="hidden sm:inline font-bold tabular-nums mr-1">R$ {fmt(v.unitPrice)}</span>
                                {v.status === 'emitida' && (
                                  <>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-8 sm:h-7 px-2.5 sm:px-2 text-xs gap-1 flex-1 sm:flex-none justify-center"
                                      onClick={() => void requestReprint([v])}
                                    >
                                      <Printer className="h-3 w-3 shrink-0" /> Reimprimir
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-8 sm:h-7 px-2.5 sm:px-2 text-xs gap-1 flex-1 sm:flex-none justify-center"
                                      onClick={() => setExchangeVoucherTarget(v)}
                                    >
                                      <ArrowLeftRight className="h-3 w-3 shrink-0" /> Trocar
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      className="h-8 sm:h-7 px-2.5 sm:px-2 text-xs gap-1 flex-1 sm:flex-none justify-center"
                                      onClick={() => void handleRedeemVoucher(v)}
                                    >
                                      <CheckCircle2 className="h-3 w-3 shrink-0" /> Dar baixa
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}

              {finalizedByMonth.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 pt-2 border-t">
                    <h3 className="text-sm font-bold text-foreground">
                      Lotes finalizados ({finalizedBatches.length})
                    </h3>
                  </div>

                  <Accordion type="multiple" className="space-y-2.5">
                    {finalizedByMonth.map(monthGroup => {
                      const monthTotal = monthGroup.batches.reduce((s, b) => s + b.totalValue, 0);
                      const monthVouchersCount = monthGroup.batches.reduce((s, b) => s + b.vouchers.length, 0);
                      return (
                        <AccordionItem
                          key={monthGroup.monthKey}
                          value={monthGroup.monthKey}
                          className="rounded-lg border bg-card overflow-hidden"
                        >
                          <AccordionTrigger className="px-3 sm:px-4 py-3 hover:no-underline hover:bg-muted/40 text-left">
                            <div className="flex flex-1 flex-col sm:flex-row sm:items-center justify-between gap-1 pr-3 text-xs">
                              <span className="font-bold text-sm text-foreground flex items-center gap-1.5">
                                <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
                                {monthGroup.monthLabel}
                              </span>
                              <span className="text-xs text-muted-foreground font-medium tabular-nums">
                                {monthGroup.batches.length} lote{monthGroup.batches.length > 1 ? 's' : ''} · {monthVouchersCount} ficha{monthVouchersCount > 1 ? 's' : ''} · R$ {fmt(monthTotal)}
                              </span>
                            </div>
                          </AccordionTrigger>
                          <AccordionContent className="px-2.5 sm:px-3 pt-2.5 pb-3 border-t bg-muted/15">
                            <Accordion type="multiple" className="space-y-2">
                              {monthGroup.batches.map(batch => {
                                const allCanceled = batch.activeVouchers.length === 0;
                                return (
                                  <AccordionItem
                                    key={batch.batchId}
                                    value={batch.batchId}
                                    className="rounded-lg border bg-card overflow-hidden"
                                  >
                                    <AccordionTrigger className="px-3 sm:px-4 py-3 hover:no-underline hover:bg-muted/30 text-left">
                                      <div className="text-xs space-y-0.5 pr-3">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-semibold text-sm text-foreground">
                                            Lote · {batch.vouchers.length} ficha{batch.vouchers.length > 1 ? 's' : ''} · R$ {fmt(batch.totalValue)}
                                          </span>
                                          <Badge variant={allCanceled ? 'destructive' : 'secondary'} className="text-[10px] whitespace-nowrap">
                                            {allCanceled ? 'Cancelado' : 'Baixado'}
                                          </Badge>
                                        </div>
                                        <div className="text-muted-foreground font-normal">
                                          {new Date(batch.issuedAt).toLocaleString('pt-BR')} · Operador: {batch.issuedByName}
                                        </div>
                                      </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="pb-0 border-t">
                                      <div className="divide-y">
                                        {batch.vouchers.map(v => {
                                          const badge = STATUS_BADGE[v.status] || STATUS_BADGE.emitida;
                                          return (
                                            <div key={v.id} className="px-3 sm:px-4 py-2.5 flex flex-col gap-1.5 text-xs">
                                              <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                                  <span className="font-mono font-bold text-primary whitespace-nowrap shrink-0">{v.code}</span>
                                                  <span className="font-semibold text-sm text-foreground break-words">{v.productName}</span>
                                                </div>
                                                <span className="font-bold text-sm tabular-nums shrink-0">R$ {fmt(v.unitPrice)}</span>
                                              </div>
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <Badge variant="outline" className="text-[10px] whitespace-nowrap">
                                                  Ficha {String(v.sequenceNumber).padStart(2, '0')}/{String(v.batchItemTotal).padStart(2, '0')}
                                                </Badge>
                                                <Badge variant={badge.variant} className="text-[10px] whitespace-nowrap">{badge.label}</Badge>
                                                {v.reprintCount > 0 && (
                                                  <Badge variant="secondary" className="text-[10px] whitespace-nowrap">
                                                    Reimpressa {v.reprintCount}x
                                                  </Badge>
                                                )}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </AccordionContent>
                                  </AccordionItem>
                                );
                              })}
                            </Accordion>
                          </AccordionContent>
                        </AccordionItem>
                      );
                    })}
                  </Accordion>
                </div>
              )}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {activeTab === 'emitir' && cart.length > 0 && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t bg-background/95 backdrop-blur px-3 py-2.5 shadow-lg">
          <div className="flex items-center justify-between gap-2 max-w-3xl mx-auto">
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="flex flex-col items-start text-left min-w-0"
            >
              <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                <span>
                  {cart.length} {cart.length === 1 ? 'item' : 'itens'} · {totalVouchersCount} {totalVouchersCount === 1 ? 'ficha' : 'fichas'}
                </span>
                <ChevronUp className="h-3.5 w-3.5 shrink-0" />
              </span>
              <span className="text-base font-extrabold text-primary tabular-nums">
                R$ {fmt(totalAmount)}
              </span>
            </button>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setMobileCartOpen(true)}
              >
                Ver lote
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleOpenCheckout}
                className="gap-1.5 font-bold"
              >
                <Printer className="h-4 w-4" />
                Pagar ({totalVouchersCount})
              </Button>
            </div>
          </div>
        </div>
      )}

      <Sheet open={mobileCartOpen} onOpenChange={setMobileCartOpen}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl px-4 pb-6 pt-4">
          <SheetHeader className="pb-3 text-left">
            <SheetTitle className="flex items-center justify-between pr-6 text-base">
              <span>Lote de Fichas</span>
              <Badge variant="outline" className="gap-1">
                <Scissors className="h-3 w-3" />
                {totalVouchersCount} corte{totalVouchersCount === 1 ? '' : 's'}
              </Badge>
            </SheetTitle>
          </SheetHeader>
          {renderCartContent('mobile')}
        </SheetContent>
      </Sheet>

      <CheckoutModal
        open={checkoutOpen}
        onClose={() => {
          setCheckoutOpen(false);
          setDraftOrder(null);
        }}
        order={draftOrder}
        suppressDefaultBillPrint={true}
        beforeCompleteSale={handleBeforeCompleteSale}
        onComplete={handleCheckoutComplete}
      />

      <Dialog
        open={!!redeemBatchTarget}
        onOpenChange={(next) => {
          if (!next && !redeemingBatch) setRedeemBatchTarget(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              Dar baixa em lote
            </DialogTitle>
            <DialogDescription className="text-xs">
              Confirmar baixa de todas as {redeemBatchTarget?.vouchers.length || 0} ficha(s) emitida(s) deste lote como consumidas?
            </DialogDescription>
          </DialogHeader>
          {redeemBatchTarget && (
            <div className="max-h-48 overflow-y-auto rounded-md border divide-y text-xs">
              {redeemBatchTarget.vouchers.map(v => (
                <div key={v.id} className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 truncate">
                    <span className="font-mono font-bold text-primary mr-2">{v.code}</span>
                    <span className="font-medium text-foreground">{v.productName}</span>
                  </div>
                  <span className="font-bold tabular-nums shrink-0">R$ {fmt(v.unitPrice)}</span>
                </div>
              ))}
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRedeemBatchTarget(null)}
              disabled={redeemingBatch}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void handleConfirmRedeemBatch()}
              disabled={redeemingBatch}
              className="gap-1.5 font-bold"
            >
              {redeemingBatch && <Loader2 className="h-4 w-4 animate-spin" />}
              Dar baixa ({redeemBatchTarget?.vouchers.length || 0})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <VoucherExchangeModal
        open={!!exchangeVoucherTarget}
        voucher={exchangeVoucherTarget}
        products={products}
        categories={categories}
        submitting={exchanging}
        onClose={() => setExchangeVoucherTarget(null)}
        onConfirm={(payload) => void handleExchangeModalConfirm(payload)}
      />

      <MasterPasswordConfirmModal
        open={!!pendingExchange}
        onClose={() => setPendingExchange(null)}
        title="Confirmar Troca de Ficha"
        description="A ficha original será cancelada e uma nova ficha será emitida com o produto substituto."
        summaryText={
          pendingExchange
            ? `${pendingExchange.voucher.code} (${pendingExchange.voucher.productName}) → ${pendingExchange.payload.newProduct.name} · ${pendingExchange.payload.reasonText}`
            : undefined
        }
        target="order"
        entityId={pendingExchange?.voucher.id}
        confirmButtonLabel="Confirmar Troca"
        requireReason={false}
        authorizationRequired={exchangeRequirePassword}
        onAuthorized={async (authInfo) => {
          const target = pendingExchange;
          setPendingExchange(null);
          if (!target) return;
          await executeExchange(target.voucher, target.payload, {
            reason: authInfo.reason || target.payload.reasonText,
            authorizedByPassword: authInfo.authorizedByPassword,
          });
        }}
      />

      <MasterPasswordConfirmModal
        open={!!reprintTarget}
        onClose={() => setReprintTarget(null)}
        title="Confirmar Reimpressão de Ficha"
        description="A ficha será impressa novamente com o selo *** REIMPRESSÃO *** e registrada na auditoria."
        summaryText={
          reprintTarget
            ? `${reprintTarget.length} ficha(s): ${reprintTarget.slice(0, 3).map(v => `${v.code} (${v.productName})`).join(', ')}${reprintTarget.length > 3 ? '...' : ''}`
            : undefined
        }
        target="order"
        entityId={reprintTarget?.[0]?.batchId}
        confirmButtonLabel="Confirmar Reimpressão"
        requireReason={false}
        authorizationRequired={reprintRequirePassword}
        onAuthorized={executeReprint}
      />
    </div>
  );
}
