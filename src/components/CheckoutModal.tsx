import React, { useState, useMemo, useEffect, useRef } from 'react';
import { computeServiceFee } from '@/lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useStore } from '@/contexts/StoreContext';
import { supabase } from '@/integrations/supabase/client';
import { Order, PaidItemAllocation, PaymentMethod, PaymentSplit, Customer } from '@/types';
import { fmt, formatBRLInput, parseBRLInput } from '@/lib/utils';
import {
  computeSelectedItemsPayment,
  formatPaidItemsLabel,
  getPaidItemsMap,
} from '@/lib/item-payments';
import { formatWeightKg } from '@/lib/weight';
import { OrderItemDetails } from '@/components/OrderItemDetails';
import { Checkbox } from '@/components/ui/checkbox';
import { PixPaymentView } from '@/components/PixPaymentView';
import {
  CreditCard, QrCode, Wallet, Banknote, Plus, Minus, Trash2, Percent, DollarSign,
  Ticket, Star, AlertTriangle, ExternalLink, ChevronDown, ChevronUp, Printer,
  Info, CheckCircle2, ChevronLeft, ShoppingBag, X, Check, Search, Brush, UserPlus, Menu, Unlock, ListChecks
} from 'lucide-react';
import { useTenantNavigate } from '@/hooks/use-tenant-navigate';
import { useIsMobile } from '@/hooks/use-mobile';
import { useEscapeLayer } from '@/lib/escape-stack';
import { usePrinter } from '@/hooks/use-printer';
import { useAuth } from '@/contexts/AuthContext';
import { useAttendantPermissions } from '@/hooks/use-attendant-permissions';
import { logAudit } from '@/lib/audit';
import { MasterPasswordConfirmModal } from '@/components/MasterPasswordConfirmModal';
import { MASTER_PASSWORD_NOT_CONFIGURED_REASON } from '@/lib/master-password';
import { toast } from 'sonner';

interface CheckoutModalProps {
  open: boolean;
  onClose: () => void;
  order: Order | null;
  selectedCustomerId?: string | null;
  onComplete: (finalizedOrder?: Order) => void | Promise<void>;
  beforeCompleteSale?: (finalOrder: Order) => Promise<void>;
  suppressDefaultBillPrint?: boolean;
  onSplitsChange?: (nextSplits: PaymentSplit[]) => void;
}

type SubModalType = 'list' | 'items' | 'dinheiro' | 'cartao' | 'fiado' | 'pix';
type CardBrand = 'visa' | 'master' | 'amex' | 'outra';

const paymentMethodsConfig: { key: PaymentMethod; cardSubtype?: 'credito' | 'debito' | 'refeicao'; shortcut: string; label: string; icon: React.ElementType }[] = [
  { key: 'dinheiro', shortcut: 'A', label: 'Dinheiro', icon: Banknote },
  { key: 'pix', shortcut: 'P', label: 'Pix', icon: QrCode },
  { key: 'cartao', cardSubtype: 'credito', shortcut: 'C', label: 'Crédito', icon: CreditCard },
  { key: 'cartao', cardSubtype: 'debito', shortcut: 'B', label: 'Débito', icon: CreditCard },
  { key: 'cartao', cardSubtype: 'refeicao', shortcut: 'D', label: 'V. Refeição', icon: ShoppingBag },
  { key: 'fiado', shortcut: 'F', label: 'Fiado', icon: Wallet },
];

export function CheckoutModal({
  open,
  onClose,
  order,
  selectedCustomerId,
  onComplete,
  beforeCompleteSale,
  suppressDefaultBillPrint = false,
  onSplitsChange,
}: CheckoutModalProps) {
  const navigate = useTenantNavigate();
  const { completeSale, customers, setCustomers, coupons, products, isCashRegisterOpen, settings, setOrders, orders: storeOrders, fetchAll } = useStore();
  const { user, isAdmin } = useAuth();
  const { permissions } = useAttendantPermissions();
  const { printBill } = usePrinter();

  const [cashRegisterChecked, setCashRegisterChecked] = useState(false);
  const [localCashOpen, setLocalCashOpen] = useState(false);
  const [openCashModal, setOpenCashModal] = useState(false);
  const [openingCashAmount, setOpeningCashAmount] = useState('');
  const [openingCashLoading, setOpeningCashLoading] = useState(false);
  const canOpenCashRegister = isAdmin || !!permissions.open_cash_register;
  const [splits, setSplits] = useState<PaymentSplit[]>([]);
  const [pendingRemoveSplitIdx, setPendingRemoveSplitIdx] = useState<number | null>(null);
  const [finalizing, setFinalizing] = useState(false);
  const [activeSubModal, setActiveSubModal] = useState<SubModalType>('list');
  const [cardSubtype, setCardSubtype] = useState<'credito' | 'debito' | 'refeicao'>('credito');

  // Selected customer for Fiado or Order
  const [selectedCustomer, setSelectedCustomer] = useState<string | null>(null);
  const [cashGiven, setCashGiven] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('fixed');
  const [discountValue, setDiscountValue] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [showTaxDiscountModal, setShowTaxDiscountModal] = useState(false);
  const [summaryAccordionOpen, setSummaryAccordionOpen] = useState(true);

  // Sub-modal specific states
  const [subAmountStr, setSubAmountStr] = useState('');
  const [subNotes, setSubNotes] = useState('');
  const [shiftPressed, setShiftPressed] = useState(false);

  // Cartão sub-modal states
  const [selectedCardBrand, setSelectedCardBrand] = useState<CardBrand>('visa');
  const [posTerminal, setPosTerminal] = useState('Maquininha 1');
  const [authorizationCode, setAuthorizationCode] = useState('');
  const [nsuCode, setNsuCode] = useState('');

  // Individual item payment states
  const [itemSelection, setItemSelection] = useState<Record<string, number>>({});
  const [includeItemServiceFee, setIncludeItemServiceFee] = useState(true);
  const [pendingItemPayment, setPendingItemPayment] = useState<{
    paidItems: PaidItemAllocation[];
    totalAmount: number;
    itemsSubtotal: number;
    serviceFeeTotal: number;
    summaryText: string;
  } | null>(null);
  const [itemsAccordionOpen, setItemsAccordionOpen] = useState(true);
  const [printingBill, setPrintingBill] = useState(false);

  // Fiado search & quick new customer
  const [fiadoSearch, setFiadoSearch] = useState('');
  const [selectedFiadoCustomerId, setSelectedFiadoCustomerId] = useState<string | null>(null);
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');

  // Track SHIFT key state for quick bill summation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { if (e.key === 'Shift') setShiftPressed(true); };
    const handleKeyUp = (e: KeyboardEvent) => { if (e.key === 'Shift') setShiftPressed(false); };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);


  const splitsPersistedRef = useRef<string>('');
  const splitsLoadedRef = useRef(false);
  const onSplitsChangeRef = useRef(onSplitsChange);
  onSplitsChangeRef.current = onSplitsChange;
  const [splitsSaveError, setSplitsSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      supabase.from('cash_registers').select('id').is('closed_at', null).limit(1).then(({ data }) => {
        setLocalCashOpen(!!(data && data.length > 0));
        setCashRegisterChecked(true);
      });
      splitsLoadedRef.current = false;
      setSplitsSaveError(null);
      setItemSelection({});
      setIncludeItemServiceFee(true);
      setPendingItemPayment(null);
      const storeOrder = order?.id ? storeOrders.find(o => o.id === order.id) : undefined;
      const existing = storeOrder?.paymentSplits || order?.paymentSplits || [];
      splitsPersistedRef.current = JSON.stringify(existing);
      setSplits(existing);
      setActiveSubModal('list');
      // Fonte da verdade: banco de dados
      if (order?.id) {
        const orderId = order.id;
        supabase.from('orders').select('payment_splits').eq('id', orderId).maybeSingle().then(({ data }) => {
          const dbSplits = (data?.payment_splits as unknown as PaymentSplit[] | null) || [];
          if (dbSplits.length > 0) {
            setSplits(prev => {
              if (prev.length > 0 && JSON.stringify(prev) !== splitsPersistedRef.current) return prev;
              splitsPersistedRef.current = JSON.stringify(dbSplits);
              onSplitsChangeRef.current?.(dbSplits);
              return dbSplits;
            });
          }
          splitsLoadedRef.current = true;
        }, () => { splitsLoadedRef.current = true; });
      } else {
        splitsLoadedRef.current = true;
      }
    } else {
      setCashRegisterChecked(false);
      setOpenCashModal(false);
      setOpeningCashAmount('');
      setItemSelection({});
      setIncludeItemServiceFee(true);
      setPendingItemPayment(null);
    }
  }, [open]);

  // Persiste pagamentos parciais no pedido (banco de dados) a cada inclusão/remoção
  useEffect(() => {
    if (!open || !order?.id || finalizing) return;
    const key = JSON.stringify(splits);
    if (key === splitsPersistedRef.current) return;
    splitsPersistedRef.current = key;
    const orderId = order.id;
    const value = splits.length > 0 ? splits : undefined;
    onSplitsChangeRef.current?.(splits);
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, paymentSplits: value } : o));
    supabase.from('orders').update({ payment_splits: (value as any) ?? null }).eq('id', orderId).then(({ error }) => {
      setSplitsSaveError(error ? 'Não foi possível salvar o valor recebido. Verifique a conexão.' : null);
    });
  }, [splits, open, order?.id, finalizing, setOrders]);

  const effectiveCashOpen = isCashRegisterOpen || (cashRegisterChecked && localCashOpen);

  useEffect(() => {
    if (open && selectedCustomerId) {
      setSelectedCustomer(selectedCustomerId);
    }
  }, [open, selectedCustomerId]);

  const itemsSum = Math.round((order?.items || []).reduce((s: number, it: any) => s + (Number(it.subtotal) || 0), 0) * 100) / 100;
  const subtotal = itemsSum > 0 ? itemsSum : (order?.total ?? 0);

  const discountAmount = useMemo(() => {
    const val = discountType === 'fixed'
      ? parseBRLInput(discountValue)
      : parseFloat(discountValue.replace(',', '.')) || 0;
    if (appliedCoupon) {
      const coupon = coupons.find(c => c.id === appliedCoupon);
      if (coupon) {
        return coupon.type === 'percentage' ? (subtotal * coupon.value) / 100 : coupon.value;
      }
    }
    if (val <= 0) return 0;
    return discountType === 'percentage' ? (subtotal * val) / 100 : val;
  }, [discountValue, discountType, subtotal, appliedCoupon, coupons]);

  const serviceFeePercentage = settings.serviceFeePercentage ?? 0;
  const isMesa = order?.orderType === 'mesa';
  const serviceFeeAmount = computeServiceFee(order, products, serviceFeePercentage);
  const finalTotal = Math.max(0, subtotal - discountAmount + serviceFeeAmount);
  const totalAssigned = splits.reduce((s, p) => s + p.amount, 0);
  const remaining = Math.max(0, Math.round((finalTotal - totalAssigned) * 100) / 100);
  const hasFiado = splits.some(s => s.method === 'fiado');

  const orderItems = order?.items || [];
  const paidItemsMap = useMemo(
    () => getPaidItemsMap(orderItems, splits),
    [orderItems, splits],
  );
  const hasUnpaidItems = useMemo(
    () => orderItems.some(it => !paidItemsMap[it.id]?.isFullyPaid),
    [orderItems, paidItemsMap],
  );
  const selectedPaymentCalc = useMemo(
    () => computeSelectedItemsPayment(orderItems, splits, itemSelection, {
      orderType: order?.orderType,
      products,
      serviceFeePercentage,
      includeServiceFee: includeItemServiceFee,
      maxRemaining: remaining,
    }),
    [orderItems, splits, itemSelection, order?.orderType, products, serviceFeePercentage, includeItemServiceFee, remaining],
  );

  const getValidSplitAmount = () => {
    const amount = Math.round(parseBRLInput(subAmountStr) * 100) / 100;
    if (amount <= 0) {
      toast.error('Informe um valor válido maior que zero.');
      return null;
    }
    if (amount > remaining + 0.01) {
      toast.error(`O valor não pode ultrapassar o saldo de R$ ${fmt(remaining)}.`);
      return null;
    }
    const clamped = Math.min(amount, remaining);
    if (pendingItemPayment && Math.abs(clamped - pendingItemPayment.totalAmount) > 0.01) {
      toast.error(`O valor informado difere dos itens selecionados (R$ ${fmt(pendingItemPayment.totalAmount)}). Ajuste o valor ou clique em "Pagar valor livre".`);
      return null;
    }
    return clamped;
  };

  // Handle global shortcuts for opening sub-modals (I, A, P, C, B, D, F) when in 'list' mode
  useEffect(() => {
    if (!open || activeSubModal !== 'list' || openCashModal) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing inside an input or textarea
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;

      const key = e.key.toUpperCase();
      if (key === 'I' && hasUnpaidItems && remaining > 0) {
        setActiveSubModal('items');
      } else if (key === 'A') openSubModal('dinheiro');
      else if (key === 'P') openSubModal('pix');
      else if (key === 'C') openSubModal('cartao', 'credito');
      else if (key === 'B') openSubModal('cartao', 'debito');
      else if (key === 'D') openSubModal('cartao', 'refeicao');
      else if (key === 'F') openSubModal('fiado');
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, activeSubModal, remaining, openCashModal, hasUnpaidItems, pendingItemPayment]);

  const isMobile = useIsMobile();
  // Tela cheia no mobile não é janela padrão: registra a própria camada de ESC.
  useEscapeLayer(open && !!order && isMobile && !openCashModal, onClose);
  // Sub-telas (forma de pagamento) fecham antes do pagamento.
  useEscapeLayer(open && !!order && activeSubModal !== 'list' && !openCashModal, () => setActiveSubModal('list'));

  if (!order) return null;

  // Open specific payment sub-modal
  const openSubModal = (modal: SubModalType, cardType?: 'credito' | 'debito' | 'refeicao') => {
    setActiveSubModal(modal);
    if (modal !== 'items') {
      const targetAmount = pendingItemPayment ? pendingItemPayment.totalAmount : remaining;
      setSubAmountStr(formatBRLInput(targetAmount));
      setSubNotes('');
    }
    if (cardType) setCardSubtype(cardType);
    if (modal === 'fiado') {
      setSelectedFiadoCustomerId(selectedCustomer || (customers[0]?.id || null));
    }
  };

  const openItemsSelector = () => {
    // Drop already paid items from selection before opening
    setItemSelection(prev => {
      const next: Record<string, number> = {};
      for (const item of orderItems) {
        const status = paidItemsMap[item.id];
        if (!status || status.isFullyPaid) continue;
        const current = prev[item.id] || 0;
        if (current > 0) next[item.id] = Math.min(current, status.remainingQty);
      }
      return next;
    });
    setActiveSubModal('items');
  };

  const toggleItemSelection = (itemId: string) => {
    const status = paidItemsMap[itemId];
    if (!status || status.isFullyPaid) return;
    setItemSelection(prev => {
      const next = { ...prev };
      if (next[itemId] > 0) {
        delete next[itemId];
      } else {
        next[itemId] = 1;
      }
      return next;
    });
  };

  const adjustItemSelectionQty = (itemId: string, delta: number) => {
    const status = paidItemsMap[itemId];
    if (!status || status.isFullyPaid) return;
    setItemSelection(prev => {
      const current = prev[itemId] || 0;
      const updated = Math.min(status.remainingQty, Math.max(0, current + delta));
      const next = { ...prev };
      if (updated <= 0) delete next[itemId];
      else next[itemId] = updated;
      return next;
    });
  };

  const selectAllRemainingItems = () => {
    const next: Record<string, number> = {};
    for (const item of orderItems) {
      const status = paidItemsMap[item.id];
      if (!status || status.isFullyPaid) continue;
      next[item.id] = status.remainingQty;
    }
    setItemSelection(next);
  };

  const clearItemSelection = () => {
    setItemSelection({});
  };

  const handleAdvanceFromItems = () => {
    if (selectedPaymentCalc.allocations.length === 0 || selectedPaymentCalc.payableTotal <= 0) {
      toast.error('Selecione pelo menos um item para avançar.');
      return;
    }
    setPendingItemPayment({
      paidItems: selectedPaymentCalc.allocations,
      totalAmount: selectedPaymentCalc.payableTotal,
      itemsSubtotal: selectedPaymentCalc.itemsSubtotal,
      serviceFeeTotal: selectedPaymentCalc.serviceFeeTotal,
      summaryText: selectedPaymentCalc.summaryText,
    });
    setActiveSubModal('list');
    toast.success(`Itens somados: R$ ${fmt(selectedPaymentCalc.payableTotal)}. Escolha a forma de pagamento.`);
  };

  const clearPendingItemPayment = () => {
    setPendingItemPayment(null);
    setItemSelection({});
    setSubAmountStr(formatBRLInput(remaining));
  };

  const buildSplitWithPendingItems = (
    method: PaymentMethod,
    amount: number,
    baseNotes?: string,
  ): PaymentSplit => {
    const parts = [pendingItemPayment?.summaryText, baseNotes?.trim()].filter(Boolean);
    return {
      id: crypto.randomUUID(),
      method,
      amount,
      ...(parts.length > 0 ? { notes: parts.join(' | ') } : {}),
      ...(pendingItemPayment ? { paidItems: pendingItemPayment.paidItems } : {}),
    };
  };

  const finalizeSplitAdded = () => {
    if (pendingItemPayment) {
      setPendingItemPayment(null);
      setItemSelection({});
    }
    setActiveSubModal('list');
  };

  const handlePrintBillClick = async () => {
    if (printingBill) return;
    setPrintingBill(true);
    try {
      const billPayload: Order = {
        ...order,
        total: finalTotal,
        paymentSplits: splits.length > 0 ? splits : undefined,
        discount: discountAmount > 0 ? discountAmount : undefined,
        discountType: discountAmount > 0 ? discountType : undefined,
        serviceFee: serviceFeeAmount > 0 ? serviceFeeAmount : undefined,
      };
      const res = await printBill(billPayload);
      if (res && res.ok === false) {
        toast.error(res.reason || 'Não foi possível imprimir o cupom.');
      } else {
        toast.success('Cupom da conta enviado para impressão!');
      }
    } catch {
      toast.error('Erro ao imprimir o cupom da conta.');
    } finally {
      setPrintingBill(false);
    }
  };

  // Quick Bill buttons handler (Click = set, Shift+Click = sum)
  const handleQuickBillClick = (billVal: number) => {
    const currentVal = parseBRLInput(subAmountStr);
    if (shiftPressed) {
      const newVal = currentVal + billVal;
      setSubAmountStr(formatBRLInput(newVal));
    } else {
      setSubAmountStr(formatBRLInput(billVal));
    }
  };

  // Save Split from Dinheiro or Cartão Sub-modal
  const handleSaveSubSplit = (method: PaymentMethod) => {
    const amt = getValidSplitAmount();
    if (amt == null) return;

    let notesFormatted = subNotes.trim();
    if (method === 'cartao') {
      const details = [];
      details.push(`[${cardSubtype.toUpperCase()}]`);
      if (selectedCardBrand) details.push(`Bandeira: ${selectedCardBrand.toUpperCase()}`);
      if (posTerminal) details.push(`POS: ${posTerminal}`);
      if (authorizationCode) details.push(`Aut: ${authorizationCode}`);
      if (nsuCode) details.push(`NSU: ${nsuCode}`);
      if (subNotes) details.push(`Obs: ${subNotes}`);
      notesFormatted = details.join(' | ');
    }

    setSplits(prev => [...prev, buildSplitWithPendingItems(method, amt, notesFormatted)]);
    toast.success(`Pagamento de R$ ${fmt(amt)} adicionado em ${method.toUpperCase()}`);
    finalizeSplitAdded();
  };

  // Save Fiado Split
  const handleSaveFiadoSplit = () => {
    if (!selectedFiadoCustomerId) {
      toast.error('Selecione um cliente para marcar Fiado.');
      return;
    }
    const amt = getValidSplitAmount();
    if (amt == null) return;
    const cust = customers.find(c => c.id === selectedFiadoCustomerId);
    setSelectedCustomer(selectedFiadoCustomerId);
    setSplits(prev => [...prev, buildSplitWithPendingItems('fiado', amt, `Cliente: ${cust?.name || ''}`)]);
    toast.success(`Fiado no valor de R$ ${fmt(amt)} registrado para ${cust?.name || 'Cliente'}`);
    finalizeSplitAdded();
  };

  // Save PIX Split
  const handleSavePixSplit = () => {
    const amt = getValidSplitAmount();
    if (amt == null) return;
    setSplits(prev => [...prev, buildSplitWithPendingItems('pix', amt)]);
    toast.success(`Pagamento Pix de R$ ${fmt(amt)} adicionado!`);
    finalizeSplitAdded();
  };

  const removeSplit = (idx: number) => {
    setPendingRemoveSplitIdx(idx);
  };

  const executeRemoveSplit = async (idx: number, reason?: string, authorizedByPassword = false) => {
    const targetSplit = splits[idx];
    setSplits(prev => prev.filter((_, i) => i !== idx));
    if (targetSplit) {
      await logAudit({
        action: 'payment_deleted',
        entityType: 'payment',
        entityId: order.id,
        details: {
          order_id: order.id,
          mesa: order.tableNumber ?? null,
          tipo_pedido: order.orderType,
          payment_id: targetSplit.id || null,
          metodo: targetSplit.method,
          valor: targetSplit.amount,
          observacoes: targetSplit.notes || null,
          itens_pagos: targetSplit.paidItems || null,
          motivo: reason || 'Não informado',
          autorizado_por_senha_mestra: authorizedByPassword,
          executado_por: user?.name || user?.email,
        },
      });
      toast.success(`Pagamento de R$ ${fmt(targetSplit.amount)} (${targetSplit.method.toUpperCase()}) removido.`);
    }
  };

  // Create new customer quick modal
  const handleCreateCustomer = () => {
    if (!newCustName.trim()) {
      toast.error('Informe o nome do cliente.');
      return;
    }
    const newId = crypto.randomUUID();
    const newCust: Customer = {
      id: newId,
      name: newCustName.trim(),
      phone: newCustPhone.trim() || '',
      address: newCustAddress.trim() || '',
      notes: '',
      creditBalance: 0,
      loyaltyPoints: 0,
    };
    setCustomers(prev => [...prev, newCust]);
    setSelectedFiadoCustomerId(newId);
    setNewCustomerOpen(false);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    toast.success(`Cliente ${newCust.name} cadastrado e selecionado!`);
  };

  const handleFinalize = async (printAfter = false) => {
    if (finalizing) return;
    if (!effectiveCashOpen) {
      toast.error('O caixa não está aberto.');
      return;
    }
    if (finalTotal > 0 && splits.length === 0) {
      toast.error('Adicione pelo menos uma forma de pagamento.');
      return;
    }
    if (Math.round(finalTotal * 100) > 0 && Math.round(totalAssigned * 100) < Math.round(finalTotal * 100)) {
      toast.error('O valor pago é inferior ao total do pedido.');
      return;
    }
    if (hasFiado && !selectedCustomer) {
      toast.error('Selecione um cliente para venda no Fiado.');
      return;
    }

    const primaryMethod = splits.length > 0
      ? splits.reduce((a, b) => a.amount >= b.amount ? a : b).method
      : 'pix';

    const finalOrder: Order = {
      ...order,
      total: finalTotal,
      paymentMethod: primaryMethod,
      paymentSplits: splits,
      discount: discountAmount > 0 ? discountAmount : undefined,
      discountType: discountAmount > 0 ? discountType : undefined,
      couponId: appliedCoupon || undefined,
      customerId: selectedCustomer || order.customerId,
      serviceFee: serviceFeeAmount > 0 ? serviceFeeAmount : undefined,
    };

    setFinalizing(true);
    try {
      if (beforeCompleteSale) {
        await beforeCompleteSale(finalOrder);
      }
      await completeSale(finalOrder);
    } catch (err) {
      console.error('[CheckoutModal] completeSale error:', err);
      toast.error('Não foi possível concluir o pagamento. Verifique a conexão e tente novamente.');
      setFinalizing(false);
      return;
    }
    if (printAfter && !suppressDefaultBillPrint) {
      try {
        const cash = splits.filter(s => s.method === 'dinheiro').reduce((a, s) => a + s.amount, 0);
        const given = parseBRLInput(cashGiven) || 0;
        await printBill({ ...finalOrder, cashGiven: given > 0 ? given : undefined, change: given > cash && cash > 0 ? given - cash : undefined });
      } catch (err) {
        console.error('[CheckoutModal] print after finalize failed:', err);
      }
    }
    setFinalizing(false);

    setSplits([]);
    setActiveSubModal('list');
    setSelectedCustomer(null);
    setCashGiven('');
    setDiscountValue('');
    setAppliedCoupon(null);
    setItemSelection({});
    setPendingItemPayment(null);
    await onComplete(finalOrder);
    onClose();
  };


  const cashSplit = splits.find(s => s.method === 'dinheiro');
  const cashChange = cashSplit && cashGiven ? parseBRLInput(cashGiven) - cashSplit.amount : 0;
  const shortOrderId = order.id.slice(0, 4);

  const filteredCustomers = customers.filter(c =>
    (c.name || '').toLowerCase().includes(fiadoSearch.toLowerCase()) ||
    (c.phone && c.phone.includes(fiadoSearch))
  );

  const renderPendingItemPaymentBanner = (mode: 'list' | 'sub') => {
    if (!pendingItemPayment) return null;
    return (
      <div className="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-foreground flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold flex items-center gap-1.5">
            <ListChecks className="h-3.5 w-3.5 text-primary shrink-0" />
            <span>
              Pagando itens selecionados — <span className="text-primary">R$ {fmt(pendingItemPayment.totalAmount)}</span>
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground truncate">
            {pendingItemPayment.summaryText}
            {pendingItemPayment.serviceFeeTotal > 0 ? ` (+ Serviço R$ ${fmt(pendingItemPayment.serviceFeeTotal)})` : ''}
            {mode === 'list' ? ' — Escolha a forma de pagamento abaixo.' : ''}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => setActiveSubModal('items')}>
            Alterar itens
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 text-[11px] text-muted-foreground" onClick={clearPendingItemPayment}>
            {mode === 'list' ? 'Cancelar' : 'Pagar valor livre'}
          </Button>
        </div>
      </div>
    );
  };

  const renderItemsSelectorView = () => (
    <div className="p-3 sm:p-5 max-w-3xl mx-auto space-y-3 bg-card text-card-foreground">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-border">
        <div>
          <h4 className="text-base font-extrabold text-foreground flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-primary" />
            Pagar por Itens
          </h4>
          <p className="text-xs text-muted-foreground">
            Selecione os itens que este cliente vai pagar agora. Itens já pagos ficam riscados.
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={selectAllRemainingItems}
            disabled={!hasUnpaidItems}
          >
            Selecionar restantes
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={clearItemSelection}
            disabled={selectedPaymentCalc.selectedUnitsCount === 0}
          >
            Limpar
          </Button>
        </div>
      </div>

      <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-0.5">
        {orderItems.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground italic">
            Nenhum item lançado neste pedido.
          </div>
        ) : (
          orderItems.map(item => {
            const status = paidItemsMap[item.id];
            if (!status) return null;
            const isPaid = status.isFullyPaid;
            const isPartial = status.isPartiallyPaid;
            const isWeighted = item.weight != null && Number(item.weight) > 0;
            const selectedQty = !isPaid ? (itemSelection[item.id] || 0) : 0;
            const isSelected = selectedQty > 0;
            const lineQtyLabel = isWeighted ? formatWeightKg(item.weight!) : `${status.totalQty}x`;
            const unitPreview = !isPaid && !isWeighted && status.totalQty > 0
              ? status.itemTotal / status.totalQty
              : status.itemTotal;

            return (
              <div
                key={item.id}
                onClick={() => { if (!isPaid) toggleItemSelection(item.id); }}
                className={`border rounded-md p-3 transition-colors flex items-start gap-3 ${
                  isPaid
                    ? 'bg-muted/40 border-border/60 opacity-65 cursor-not-allowed'
                    : isSelected
                      ? 'bg-primary/10 border-primary cursor-pointer'
                      : 'bg-background border-border hover:bg-muted/40 cursor-pointer'
                }`}
              >
                <Checkbox
                  checked={isPaid || isSelected}
                  disabled={isPaid}
                  onCheckedChange={() => { if (!isPaid) toggleItemSelection(item.id); }}
                  onClick={e => e.stopPropagation()}
                  className="mt-0.5 shrink-0"
                />

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-xs font-bold ${isPaid ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                      {lineQtyLabel} {item.name}
                    </span>
                    {isPaid && (
                      <Badge variant="outline" className="text-[10px] py-0 px-1.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 gap-0.5">
                        <CheckCircle2 className="h-2.5 w-2.5" /> Pago
                      </Badge>
                    )}
                    {isPartial && (
                      <Badge variant="outline" className="text-[10px] py-0 px-1.5 bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30">
                        {status.paidQty}/{status.totalQty} pago
                      </Badge>
                    )}
                  </div>
                  <OrderItemDetails item={item} compact />
                  <div className={`text-[11px] text-muted-foreground ${isPaid ? 'line-through' : ''}`}>
                    {isWeighted
                      ? `Total: R$ ${fmt(status.itemTotal)}`
                      : `Unit: R$ ${fmt(unitPreview)} · Restante: ${status.remainingQty}/${status.totalQty} (R$ ${fmt(status.remainingAmount)})`}
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <span className={`text-xs font-extrabold ${isPaid ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                    R$ {fmt(isPaid ? status.itemTotal : status.remainingAmount)}
                  </span>

                  {!isPaid && !isWeighted && status.remainingQty > 1 && isSelected && (
                    <div
                      className="flex items-center gap-1 border border-border rounded bg-card p-0.5"
                      onClick={e => e.stopPropagation()}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => adjustItemSelectionQty(item.id, -1)}
                        title="Diminuir quantidade"
                      >
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="text-xs font-bold min-w-[20px] text-center">{selectedQty}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        disabled={selectedQty >= status.remainingQty}
                        onClick={() => adjustItemSelectionQty(item.id, 1)}
                        title="Aumentar quantidade"
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {isMesa && serviceFeePercentage > 0 && (
        <label className="flex items-center justify-between gap-2 p-2.5 rounded-md border border-border bg-muted/30 text-xs cursor-pointer">
          <span className="flex items-center gap-2 font-medium text-foreground">
            <Checkbox
              checked={includeItemServiceFee}
              onCheckedChange={checked => setIncludeItemServiceFee(Boolean(checked))}
            />
            Incluir taxa de serviço ({serviceFeePercentage}%) nos itens selecionados
          </span>
          <span className="font-bold text-foreground shrink-0">
            + R$ {fmt(selectedPaymentCalc.serviceFeeTotal)}
          </span>
        </label>
      )}

      <div className="rounded-md bg-muted/40 border border-border p-3 text-xs space-y-1">
        <div className="flex justify-between text-muted-foreground">
          <span>Itens selecionados ({selectedPaymentCalc.selectedUnitsCount}):</span>
          <span className="font-semibold text-foreground">R$ {fmt(selectedPaymentCalc.itemsSubtotal)}</span>
        </div>
        {selectedPaymentCalc.serviceFeeTotal > 0 && (
          <div className="flex justify-between text-muted-foreground">
            <span>Taxa de serviço ({serviceFeePercentage}%):</span>
            <span className="font-semibold text-foreground">R$ {fmt(selectedPaymentCalc.serviceFeeTotal)}</span>
          </div>
        )}
        <div className="flex justify-between text-sm font-extrabold text-foreground border-t border-border pt-1.5 mt-1">
          <span>Total desta cobrança:</span>
          <span className="text-primary">R$ {fmt(selectedPaymentCalc.payableTotal)}</span>
        </div>
        {selectedPaymentCalc.cappedByRemaining && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">
            Valor ajustado ao saldo restante do pedido (R$ {fmt(remaining)}).
          </p>
        )}
      </div>

      <div className="flex justify-between items-center gap-2 pt-2 border-t border-border">
        <Button
          type="button"
          variant="outline"
          onClick={() => setActiveSubModal('list')}
          className="h-10 px-4 text-xs font-bold"
        >
          <ChevronLeft className="h-4 w-4 mr-1" /> Voltar
        </Button>
        <Button
          type="button"
          onClick={handleAdvanceFromItems}
          disabled={selectedPaymentCalc.allocations.length === 0 || selectedPaymentCalc.payableTotal <= 0}
          className="h-10 px-5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
        >
          <Check className="h-4 w-4 mr-1" /> Avançar para Pagamento — R$ {fmt(selectedPaymentCalc.payableTotal)}
        </Button>
      </div>
    </div>
  );

  // Fiado view shared by desktop and mobile (responsive: cards on small screens, table on md+)
  const renderFiadoView = () => (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4 bg-card text-card-foreground">
      {renderPendingItemPaymentBanner('sub')}

      {/* Fiado Header Bar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-border">
        <div>
          <h4 className="text-base font-extrabold text-foreground">Marcar Fiado - Selecione um Contato</h4>
          <p className="text-xs text-muted-foreground">Escolha o cliente para registrar a venda a prazo</p>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto">
          <span className="text-xs font-extrabold text-amber-600 dark:text-amber-400 uppercase">
            TOTAL (FALTANDO): R$ {fmt(remaining)}
          </span>
          <Button
            type="button"
            size="sm"
            onClick={() => setNewCustomerOpen(true)}
            className="bg-primary text-primary-foreground font-bold text-xs gap-1 h-9"
          >
            <UserPlus className="h-3.5 w-3.5" /> Novo Cliente
          </Button>
        </div>
      </div>

      <div className="space-y-1 max-w-sm">
        <Label className="text-xs font-semibold">Valor no Fiado</Label>
        <CurrencyInput
          value={subAmountStr}
          onValueChange={setSubAmountStr}
          className="h-11 text-lg font-bold bg-background"
        />
      </div>

      {/* Customer Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Buscar cliente por nome ou telefone..."
          value={fiadoSearch}
          onChange={e => setFiadoSearch(e.target.value)}
          className="pl-9 h-10 bg-background border-input text-xs"
        />
      </div>

      {/* Customers: table on md+, stacked cards on mobile */}
      <div className="border border-border rounded-md overflow-hidden bg-background max-h-72 overflow-y-auto">
        <div className="hidden md:block">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-muted text-foreground border-b border-border font-bold">
              <tr>
                <th className="py-2.5 px-3 w-16 text-center">Selecionar</th>
                <th className="py-2.5 px-3">Nome</th>
                <th className="py-2.5 px-3">Fone Principal</th>
                <th className="py-2.5 px-3">Celular</th>
                <th className="py-2.5 px-3 text-right">Saldo Atual</th>
                <th className="py-2.5 px-3 text-right">Limite de Crédito</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted-foreground italic">
                    Não há registros para mostrar.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map(c => {
                  const isSelected = selectedFiadoCustomerId === c.id;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedFiadoCustomerId(c.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-primary/15 font-bold text-foreground' : 'hover:bg-muted/40 text-foreground'
                      }`}
                    >
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="radio"
                          name="fiadoCustomer"
                          checked={isSelected}
                          onChange={() => setSelectedFiadoCustomerId(c.id)}
                          className="accent-primary h-4 w-4"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-semibold">{c.name}</td>
                      <td className="py-2.5 px-3 text-muted-foreground">{c.phone || '-'}</td>
                      <td className="py-2.5 px-3 text-muted-foreground">{c.phone || '-'}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-amber-600 dark:text-amber-400">
                        R$ {fmt(c.creditBalance || 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-muted-foreground">
                        R$ 500,00
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="md:hidden divide-y divide-border/60">
          {filteredCustomers.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground italic text-xs">
              Não há registros para mostrar.
            </div>
          ) : (
            filteredCustomers.map(c => {
              const isSelected = selectedFiadoCustomerId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedFiadoCustomerId(c.id)}
                  className={`w-full text-left p-3 flex items-start gap-2.5 transition-colors ${
                    isSelected ? 'bg-primary/15 font-bold text-foreground' : 'hover:bg-muted/40 text-foreground'
                  }`}
                >
                  <input
                    type="radio"
                    name="fiadoCustomerMobile"
                    checked={isSelected}
                    onChange={() => setSelectedFiadoCustomerId(c.id)}
                    className="accent-primary h-4 w-4 mt-0.5 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{c.name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{c.phone || '-'}</p>
                    <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                      Saldo: R$ {fmt(c.creditBalance || 0)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">Limite: R$ 500,00</p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="flex justify-between items-center pt-4 border-t border-border">
        <Button
          type="button"
          variant="outline"
          onClick={() => setActiveSubModal('list')}
          className="bg-secondary hover:bg-secondary/80 text-secondary-foreground font-bold h-10 px-5 text-xs border-border"
        >
          <ChevronLeft className="h-4 w-4 mr-1" /> Voltar
        </Button>

        <Button
          type="button"
          onClick={handleSaveFiadoSplit}
          disabled={!selectedFiadoCustomerId}
          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-10 px-6 text-xs shadow-md"
        >
          <Check className="h-4 w-4 mr-1" /> Selecionar
        </Button>
      </div>
    </div>
  );

  // Quick New Customer Dialog (for Fiado) — shared by desktop and mobile
  const targetRemoveSplit = pendingRemoveSplitIdx != null ? splits[pendingRemoveSplitIdx] : undefined;
  const removeSplitConfirmDialog = (
    <MasterPasswordConfirmModal
      open={pendingRemoveSplitIdx !== null}
      onClose={() => setPendingRemoveSplitIdx(null)}
      title="Confirmar Exclusão de Pagamento"
      description="Informe a Senha Mestra do estabelecimento para autorizar o estorno/exclusão deste pagamento já salvo. A ação será registrada nos logs de auditoria."
      summaryText={
        targetRemoveSplit
          ? `${targetRemoveSplit.method.toUpperCase()} — R$ ${fmt(targetRemoveSplit.amount)}${targetRemoveSplit.notes ? ` (${targetRemoveSplit.notes})` : ''}`
          : undefined
      }
      target="payment"
      entityId={order.id}
      auditContext={{
        mesa: order.tableNumber ?? null,
        metodo: targetRemoveSplit?.method,
        valor: targetRemoveSplit?.amount,
      }}
      confirmButtonLabel="Confirmar Exclusão do Pagamento"
      onAuthorized={async ({ reason, authorizedByPassword }) => {
        if (pendingRemoveSplitIdx !== null) {
          await executeRemoveSplit(pendingRemoveSplitIdx, reason, authorizedByPassword);
        }
        setPendingRemoveSplitIdx(null);
      }}
    />
  );

  const newCustomerDialog = (
    <Dialog open={newCustomerOpen} onOpenChange={setNewCustomerOpen}>
      <DialogContent className="bg-card text-card-foreground border-border max-w-sm p-4 font-sans">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold">Cadastrar Novo Cliente</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2 text-xs">
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Nome Completo *</Label>
            <Input
              placeholder="Ex: João da Silva"
              value={newCustName}
              onChange={e => setNewCustName(e.target.value)}
              className="bg-background border-input text-foreground h-9"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Telefone / WhatsApp</Label>
            <Input
              placeholder="(00) 00000-0000"
              value={newCustPhone}
              onChange={e => setNewCustPhone(e.target.value)}
              className="bg-background border-input text-foreground h-9"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Endereço</Label>
            <Input
              placeholder="Rua, número, bairro"
              value={newCustAddress}
              onChange={e => setNewCustAddress(e.target.value)}
              className="bg-background border-input text-foreground h-9"
            />
          </div>
          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1 h-9 text-xs"
              onClick={() => setNewCustomerOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="flex-1 h-9 text-xs font-bold bg-primary text-primary-foreground"
              onClick={handleCreateCustomer}
            >
              Salvar Cliente
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );

  const handleOpenCashRegisterInline = async () => {
    if (!canOpenCashRegister) {
      toast.error('Você não tem permissão para abrir o caixa. Solicite a um administrador.');
      return;
    }
    const amount = openingCashAmount.trim() ? parseBRLInput(openingCashAmount) : 0;
    if (isNaN(amount) || amount < 0) {
      toast.error('Informe um valor válido para o fundo de troco.');
      return;
    }
    setOpeningCashLoading(true);
    try {
      const { data: existing } = await supabase
        .from('cash_registers')
        .select('id')
        .is('closed_at', null)
        .limit(1);
      if (existing && existing.length > 0) {
        setLocalCashOpen(true);
        setCashRegisterChecked(true);
        setOpenCashModal(false);
        setOpeningCashAmount('');
        void fetchAll();
        toast.success('O caixa já está aberto! Pode continuar o pagamento.');
        return;
      }

      const { data, error } = await supabase
        .from('cash_registers')
        .insert({
          opened_by: user!.id,
          initial_amount: amount,
        })
        .select()
        .single();

      if (error || !data) {
        toast.error('Erro ao abrir caixa. Tente novamente.');
        return;
      }

      setLocalCashOpen(true);
      setCashRegisterChecked(true);
      setOpenCashModal(false);
      setOpeningCashAmount('');
      void logAudit({
        userId: user!.id,
        userName: user!.name,
        action: 'open',
        entityType: 'cash_register',
        entityId: data.id,
        details: { fundo_troco: amount, origem: 'checkout_modal' },
      });
      void fetchAll();
      toast.success('Caixa aberto com sucesso! Continue o recebimento do pagamento.');
    } catch {
      toast.error('Não foi possível abrir o caixa. Verifique a conexão.');
    } finally {
      setOpeningCashLoading(false);
    }
  };

  const openCashRegisterDialog = (
    <Dialog open={openCashModal} onOpenChange={setOpenCashModal}>
      <DialogContent className="bg-card text-card-foreground border-border max-w-sm p-4 font-sans z-[110]">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold flex items-center gap-2">
            <Unlock className="h-4 w-4 text-primary" />
            Abrir Caixa
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-1 text-xs">
          <p className="text-muted-foreground">
            Informe o fundo de troco inicial. O recebimento deste pedido continuará exatamente de onde parou.
          </p>
          {!canOpenCashRegister ? (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription className="text-xs">
                Você não possui permissão para abrir o caixa. Solicite a um administrador.
              </AlertDescription>
            </Alert>
          ) : (
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Fundo de troco (R$)</Label>
              <CurrencyInput
                value={openingCashAmount}
                onValueChange={setOpeningCashAmount}
                className="bg-background border-input text-foreground h-9"
              />
            </div>
          )}
          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1 h-9 text-xs"
              disabled={openingCashLoading}
              onClick={() => setOpenCashModal(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="flex-1 h-9 text-xs font-bold"
              disabled={!canOpenCashRegister || openingCashLoading}
              onClick={handleOpenCashRegisterInline}
            >
              {openingCashLoading ? 'Abrindo...' : 'Abrir Caixa e Continuar'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );

  if (!open || !order) return null;

  if (isMobile) {
    return (
      <div className="fixed inset-0 z-[95] bg-background flex flex-col h-full overflow-hidden font-sans">
        {/* Blue Header matching Anexo 5 */}
        <div className="bg-[#0099ff] text-white px-4 py-3 flex justify-between items-center shadow-sm shrink-0">
          <span className="text-lg font-bold">Pagar Pedido - Mesa {order.tableNumber || 1}</span>
          <Button variant="ghost" size="icon" onClick={onClose} className="text-white hover:bg-white/10">
            <Menu className="h-6 w-6" />
          </Button>
        </div>

        {/* Content Container */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {!effectiveCashOpen && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription className="text-xs font-medium flex items-center justify-between gap-2">
                <span>Caixa fechado. Abra o caixa para finalizar esta venda.</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs border-destructive/50 text-destructive hover:bg-destructive/10 shrink-0"
                  onClick={() => setOpenCashModal(true)}
                >
                  <Unlock className="h-3 w-3 mr-1" />
                  Abrir Caixa
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {activeSubModal === 'items' ? (
            renderItemsSelectorView()
          ) : activeSubModal === 'fiado' ? (
            renderFiadoView()
          ) : activeSubModal === 'pix' ? (
            <div className="space-y-3">
              {renderPendingItemPaymentBanner('sub')}
              <PixPaymentView value={subAmountStr} remaining={remaining} onValueChange={setSubAmountStr}
                onBack={() => setActiveSubModal('list')} onConfirm={handleSavePixSplit}
                hideQuickAmounts={Boolean(pendingItemPayment)} />
            </div>
          ) : activeSubModal !== 'list' ? (
            <div className="space-y-4">
              {renderPendingItemPaymentBanner('sub')}
              <div className="border border-border bg-card p-4 rounded-md space-y-3">
                <div>
                  <h3 className="font-bold text-foreground">
                    {activeSubModal === 'dinheiro' && 'Pagamento em Dinheiro'}
                    {activeSubModal === 'cartao' && `Pagamento no Cartão (${cardSubtype})`}
                  </h3>
                  <p className="text-xs text-muted-foreground">Saldo restante: R$ {fmt(remaining)}</p>
                </div>

                <div className="space-y-1">
                  <Label>Valor desta forma de pagamento</Label>
                  <CurrencyInput
                    value={subAmountStr}
                    onValueChange={setSubAmountStr}
                    className="h-12 text-lg font-bold"
                  />
                </div>


                <div className="flex gap-2 pt-2">
                  <Button variant="outline" className="flex-1" onClick={() => setActiveSubModal('list')}>
                    <ChevronLeft className="h-4 w-4 mr-1" /> Voltar
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={() => {
                      if (activeSubModal === 'dinheiro' || activeSubModal === 'cartao') handleSaveSubSplit(activeSubModal);
                    }}
                  >
                    <Check className="h-4 w-4 mr-1" /> Adicionar
                  </Button>
                </div>
              </div>
            </div>
          ) : (
          <>
          {/* Yellow Summary Block (Anexo 5) */}
          <div className="bg-[#fff3d6] border border-[#ffe099] p-3 rounded text-xs font-mono font-bold text-[#553a00] space-y-1">
            <div className="flex justify-between">
              <span>+ Total Itens:</span>
              <span>R$ {fmt(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>+ Total Serviço:</span>
              <span>R$ {fmt(serviceFeeAmount)}</span>
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>- Desconto:</span>
              <span>R$ {fmt(discountAmount)}</span>
            </div>
            <div className="flex justify-between text-sm border-t border-[#ffe099] pt-1.5 mt-1">
              <span>= Total a Pagar:</span>
              <span>R$ {fmt(finalTotal)}</span>
            </div>
          </div>

          {/* Pink Summary Block (Anexo 5) */}
          <div className="bg-[#f5d0f5] border border-[#f0b0f0] p-3 rounded text-xs font-mono font-bold text-[#600060] space-y-1">
            <div className="flex justify-between">
              <span>Total Pago:</span>
              <span>R$ {fmt(totalAssigned)}</span>
            </div>
            <div className="flex justify-between text-sm border-t border-[#f0b0f0] pt-1 mt-1 text-purple-900">
              <span>Falta Pagar:</span>
              <span>R$ {fmt(remaining > 0 ? remaining : 0)}</span>
            </div>
          </div>

          {/* Orange Warning Banner (Anexo 5) */}
          {splits.length === 0 ? (
            <div className="bg-[#ff9400] text-white font-bold p-3 rounded text-xs flex items-center gap-2 shadow-xs">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Não há pagamentos efetuados.</span>
            </div>
          ) : (
            <div className="space-y-1">
              {splits.map((s, idx) => {
                const itemsLabel = formatPaidItemsLabel(s.paidItems);
                return (
                  <div key={idx} className="bg-muted p-2 rounded text-xs flex justify-between items-center gap-2">
                    <div className="min-w-0">
                      <span className="font-bold">{s.method.toUpperCase()} - R$ {fmt(s.amount)}</span>
                      {itemsLabel && <p className="text-[10px] text-muted-foreground truncate">{itemsLabel}</p>}
                    </div>
                    <button onClick={() => removeSplit(idx)} className="text-destructive p-1 shrink-0" title="Excluir pagamento (Senha Mestra)">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {renderPendingItemPaymentBanner('list')}

          {/* Pay by Individual Items Button */}
          {orderItems.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={openItemsSelector}
              disabled={!hasUnpaidItems || remaining <= 0}
              className="w-full h-11 text-xs font-bold border-primary/50 bg-primary/5 hover:bg-primary/10 text-foreground flex items-center justify-center gap-2"
            >
              <ListChecks className="h-4 w-4 text-primary" />
              {!hasUnpaidItems || remaining <= 0 ? 'Todos os itens pagos' : 'Pagar por Itens Individuais'}
            </Button>
          )}

          {/* Payment Method Grid 3x2 (Anexo 5) */}
          <div className="pt-2">
            <div className="grid grid-cols-3 gap-2">
              <Button
                variant="outline"
                onClick={() => openSubModal('pix')}
                className="h-auto whitespace-normal bg-card border border-border hover:bg-muted p-4 rounded-md flex flex-col items-center justify-center text-center shadow-xs active:scale-95"
              >
                <QrCode className="h-6 w-6 text-foreground mb-1" />
                <span className="text-[11px] font-bold text-foreground">PIX</span>
              </Button>

              <button
                onClick={() => openSubModal('dinheiro')}
                className="bg-card border border-border hover:bg-muted p-4 rounded-md flex flex-col items-center justify-center text-center shadow-xs active:scale-95"
              >
                <Banknote className="h-6 w-6 text-foreground mb-1" />
                <span className="text-[11px] font-bold text-foreground">DINHEIRO</span>
              </button>

              <button
                onClick={() => openSubModal('cartao', 'debito')}
                className="bg-card border border-border hover:bg-muted p-4 rounded-md flex flex-col items-center justify-center text-center shadow-xs active:scale-95"
              >
                <CreditCard className="h-6 w-6 text-foreground mb-1" />
                <span className="text-[11px] font-bold text-foreground">DÉBITO</span>
              </button>

              <button
                onClick={() => openSubModal('cartao', 'credito')}
                className="bg-card border border-border hover:bg-muted p-4 rounded-md flex flex-col items-center justify-center text-center shadow-xs active:scale-95"
              >
                <CreditCard className="h-6 w-6 text-foreground mb-1" />
                <span className="text-[11px] font-bold text-foreground">CRÉDITO</span>
              </button>

              <button
                onClick={() => openSubModal('cartao', 'refeicao')}
                className="bg-card border border-border hover:bg-muted p-4 rounded-md flex flex-col items-center justify-center text-center shadow-xs active:scale-95"
              >
                <ShoppingBag className="h-6 w-6 text-foreground mb-1" />
                <span className="text-[11px] font-bold text-foreground">VALE ALIM.</span>
              </button>

              <button
                onClick={() => openSubModal('fiado')}
                className="bg-card border border-border hover:bg-muted p-4 rounded-md flex flex-col items-center justify-center text-center shadow-xs active:scale-95"
              >
                <Wallet className="h-6 w-6 text-foreground mb-1" />
                <span className="text-[11px] font-bold text-foreground">FIADO</span>
              </button>
            </div>
          </div>
          </>
          )}
        </div>

        {/* Bottom Footer Action Bar matching Anexo 5 */}
        <div className="p-3 bg-card border-t border-border flex gap-3 shrink-0">
          <Button
            variant="outline"
            onClick={onClose}
            className="flex-1 h-12 text-xs font-bold flex items-center justify-center gap-2 border-border"
          >
            <ChevronLeft className="h-4 w-4" /> VOLTAR
          </Button>
          <Button
            variant="outline"
            onClick={() => handleFinalize(true)}
            disabled={finalizing || !effectiveCashOpen || (Math.round(finalTotal * 100) > 0 && remaining > 0)}
            className="flex-1 h-12 text-[11px] font-bold flex items-center justify-center gap-1"
          >
            <Printer className="h-4 w-4" /> FINALIZAR E IMPRIMIR
          </Button>
          <Button
            onClick={() => handleFinalize()}
            disabled={finalizing || !effectiveCashOpen || (Math.round(finalTotal * 100) > 0 && remaining > 0)}
            className="flex-1 h-12 text-xs font-bold bg-[#00b050] hover:bg-[#009544] text-white flex items-center justify-center gap-2 shadow-md"
          >
            <Check className="h-4 w-4" /> {finalizing ? 'FINALIZANDO...' : !effectiveCashOpen ? 'CAIXA FECHADO' : remaining <= 0 ? 'FINALIZAR VENDA' : 'PAGAMENTO INCOMPLETO'}
          </Button>
        </div>
        {newCustomerDialog}
        {removeSplitConfirmDialog}
        {openCashRegisterDialog}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl w-[95vw] max-h-[90vh] flex flex-col overflow-hidden bg-card text-card-foreground border-border p-0 font-sans shadow-2xl [&>button.absolute]:hidden">
        
        {/* Custom Titlebar (Matching Anexo 3/Degust Theme) */}
        <div className="bg-muted/70 px-4 py-2.5 flex justify-between items-center border-b border-border shrink-0">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Wallet className="h-4 w-4 text-primary" />
            Pagamento — Pedido #{shortOrderId}
          </h3>
          <button
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground p-1.5 rounded-md hover:bg-muted transition-colors"
            title="Fechar (ESC)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-Header Bar (Conferir e rachar | Caixa status) */}
        <div className="bg-muted/30 px-4 py-2 flex items-center justify-between border-b border-border text-xs shrink-0">
          <div className="flex items-center gap-2 text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-blue-500 inline-block" />
            <span>Conferir e rachar a conta (Múltiplos pagamentos)</span>
          </div>

          <div className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
            <Info className="h-3.5 w-3.5" />
            <span>{effectiveCashOpen ? 'Caixa aberto' : 'Caixa fechado'}</span>
          </div>
        </div>

        {!effectiveCashOpen && (
          <div className="p-3 bg-destructive/10 border-b border-destructive/30 shrink-0">
            <Alert variant="destructive" className="border-none p-0 bg-transparent">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription className="text-xs font-medium flex items-center justify-between gap-2">
                <span>O caixa não está aberto. Abra o caixa antes de finalizar uma venda.</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs border-destructive/50 text-destructive hover:bg-destructive/10"
                  onClick={() => setOpenCashModal(true)}
                >
                  <Unlock className="h-3 w-3 mr-1" />
                  Abrir Caixa
                </Button>
              </AlertDescription>
            </Alert>
          </div>
        )}

        {/* ================= BODY CONTENT AREA ================= */}
        <div className="flex-1 overflow-y-auto min-h-0 bg-background">
          
          {/* VIEW 1: Main Methods List & Summary */}
          {activeSubModal === 'list' && (
            <div className="grid grid-cols-1 md:grid-cols-12 min-h-[420px] bg-background">
              
              {/* Left Column: Adicionar Pagamento Methods list */}
              <div className="md:col-span-5 bg-muted/20 border-r border-border p-3 flex flex-col gap-2 overflow-y-auto">
                <span className="text-xs font-bold text-foreground px-1 mb-1 block">
                  Adicionar Pagamento
                </span>

                {orderItems.length > 0 && (
                  <button
                    type="button"
                    onClick={openItemsSelector}
                    disabled={!hasUnpaidItems || remaining <= 0}
                    className={`w-full flex items-center gap-3 p-3 rounded-md border transition-all shadow-xs text-left mb-1 ${
                      !hasUnpaidItems || remaining <= 0
                        ? 'border-border/60 bg-muted/40 text-muted-foreground cursor-not-allowed opacity-70'
                        : 'border-primary/50 bg-primary/10 hover:bg-primary/15 text-foreground active:scale-[0.99]'
                    }`}
                  >
                    <div className="p-2 rounded bg-primary text-primary-foreground shrink-0">
                      <ListChecks className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="text-xs font-bold block">
                        <strong className="font-black text-primary mr-1 text-sm">[I]</strong> Pagar por Itens
                      </span>
                      <span className="text-[11px] text-muted-foreground block truncate">
                        {!hasUnpaidItems || remaining <= 0 ? 'Todos os itens pagos' : 'Escolher itens individuais'}
                      </span>
                    </div>
                    <span className="text-[11px] text-primary font-semibold">
                      {!hasUnpaidItems || remaining <= 0 ? '' : 'Abrir >'}
                    </span>
                  </button>
                )}

                <div className="space-y-1.5">
                  {paymentMethodsConfig.map(m => {
                    const Icon = m.icon;
                    return (
                      <button
                        key={m.shortcut + m.label}
                        type="button"
                        onClick={() => openSubModal(m.key as SubModalType, m.cardSubtype)}
                        className="w-full flex items-center gap-3 p-3 rounded-md border border-border/80 bg-card hover:bg-accent/60 text-foreground transition-all shadow-xs group text-left active:scale-[0.99]"
                      >
                        <div className="p-2 rounded bg-muted text-foreground group-hover:bg-primary group-hover:text-primary-foreground transition-colors shrink-0 font-extrabold">
                          <Icon className="h-4 w-4" />
                        </div>
                        <span className="text-xs font-semibold flex-1">
                          <strong className="font-black text-primary mr-1 text-sm">[{m.shortcut}]</strong> {m.label}
                        </span>
                        <span className="text-[11px] text-muted-foreground font-medium group-hover:text-foreground">
                          Abrir &gt;
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Resumo dos Totais & Splits List */}
              <div className="md:col-span-7 p-4 flex flex-col justify-between overflow-y-auto">
                <div className="space-y-4">
                  {renderPendingItemPaymentBanner('list')}
                  
                  {/* Accordion Card: A Pagar / Resumo dos Totais */}
                  <div className="border border-border rounded-md overflow-hidden bg-card shadow-xs">
                    <button
                      type="button"
                      onClick={() => setSummaryAccordionOpen(!summaryAccordionOpen)}
                      className="w-full px-3 py-2 bg-muted/40 flex items-center justify-between border-b border-border text-xs font-bold text-primary hover:bg-muted/60 transition-colors"
                    >
                      <span className="flex items-center gap-1.5">
                        {summaryAccordionOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                        A Pagar / Resumo dos Totais
                      </span>
                    </button>

                    {summaryAccordionOpen && (
                      <div className="p-3 space-y-2 text-xs divide-y divide-border/60">
                        <div className="flex justify-between py-1 text-foreground">
                          <span>Total dos itens</span>
                          <span className="font-semibold">R$ {fmt(subtotal)}</span>
                        </div>

                        {serviceFeeAmount > 0 && (
                          <div className="flex justify-between py-1 text-muted-foreground">
                            <span>(+) Serviço ({serviceFeePercentage}%)</span>
                            <span className="font-semibold text-foreground">R$ {fmt(serviceFeeAmount)}</span>
                          </div>
                        )}

                        {discountAmount > 0 && (
                          <div className="flex justify-between py-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                            <span>(-) Desconto</span>
                            <span>- R$ {fmt(discountAmount)}</span>
                          </div>
                        )}

                        <div className="flex justify-between py-1.5 font-bold text-sm text-foreground pt-2">
                          <span>Total a Pagar</span>
                          <span>R$ {fmt(finalTotal)}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Accordion Card: Itens do Pedido (with paid status) */}
                  {orderItems.length > 0 && (
                    <div className="border border-border rounded-md overflow-hidden bg-card shadow-xs">
                      <button
                        type="button"
                        onClick={() => setItemsAccordionOpen(!itemsAccordionOpen)}
                        className="w-full px-3 py-2 bg-muted/40 flex items-center justify-between border-b border-border text-xs font-bold text-foreground hover:bg-muted/60 transition-colors"
                      >
                        <span className="flex items-center gap-1.5">
                          {itemsAccordionOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                          Itens do Pedido ({orderItems.length})
                        </span>
                        {hasUnpaidItems && remaining > 0 && (
                          <span
                            onClick={e => { e.stopPropagation(); openItemsSelector(); }}
                            className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                          >
                            Selecionar p/ pagar
                          </span>
                        )}
                      </button>

                      {itemsAccordionOpen && (
                        <div className="divide-y divide-border/60 max-h-40 overflow-y-auto text-xs">
                          {orderItems.map(item => {
                            const status = paidItemsMap[item.id];
                            const isPaid = status?.isFullyPaid;
                            const isPartial = status?.isPartiallyPaid;
                            const qtyLabel = item.weight ? formatWeightKg(item.weight) : `${item.quantity}x`;
                            return (
                              <div
                                key={item.id}
                                className={`px-3 py-1.5 flex items-center justify-between gap-2 ${isPaid ? 'bg-muted/30 opacity-70' : ''}`}
                              >
                                <div className="min-w-0 flex items-center gap-1.5">
                                  <span className={`truncate ${isPaid ? 'line-through text-muted-foreground' : 'text-foreground font-medium'}`}>
                                    {qtyLabel} {item.name}
                                  </span>
                                  {isPaid && (
                                    <span className="text-[10px] font-bold px-1.5 py-0 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 shrink-0">
                                      Pago
                                    </span>
                                  )}
                                  {isPartial && (
                                    <span className="text-[10px] font-bold px-1.5 py-0 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 shrink-0">
                                      {status.paidQty}/{status.totalQty} pago
                                    </span>
                                  )}
                                </div>
                                <span className={`font-semibold shrink-0 ${isPaid ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                                  R$ {fmt(status?.itemTotal ?? item.subtotal)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Splits List (Added Payments) */}
                  {splits.length > 0 && (
                    <div className="space-y-2">
                      <span className="text-xs font-bold text-foreground block">Pagamentos Lançados</span>
                      <div className="space-y-1.5">
                        {splits.map((s, i) => {
                          const itemsLabel = formatPaidItemsLabel(s.paidItems);
                          return (
                            <div key={i} className="flex items-center justify-between p-2.5 bg-muted/40 border border-border rounded-md text-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                                <div className="min-w-0">
                                  <span className="font-bold text-foreground uppercase">{s.method}</span>
                                  {itemsLabel && <p className="text-[10px] text-primary font-medium truncate">{itemsLabel}</p>}
                                  {s.notes && s.notes !== `Itens: ${itemsLabel}` && (
                                    <p className="text-[10px] text-muted-foreground truncate">{s.notes}</p>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <span className="font-bold text-foreground text-sm">R$ {fmt(s.amount)}</span>
                                <button
                                  type="button"
                                  onClick={() => removeSplit(i)}
                                  className="text-muted-foreground hover:text-destructive p-1 rounded hover:bg-muted"
                                  title="Remover pagamento"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Dinheiro Change Input */}
                  {cashSplit && (
                    <div className="p-3 bg-muted/30 border border-border rounded-md space-y-2 text-xs">
                      <Label className="text-xs font-semibold">Valor recebido em Dinheiro:</Label>
                      <div>
                        <CurrencyInput
                          value={cashGiven}
                          onValueChange={setCashGiven}
                          className="h-9 text-sm bg-background border-input text-foreground font-bold"
                        />
                      </div>
                      {cashChange > 0 && (
                        <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                          Troco: R$ {fmt(cashChange)}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Bottom Summary Totals Box */}
                <div className="pt-4 border-t border-border flex items-center justify-between mt-4">
                  <div>
                    <span className="text-xs text-muted-foreground font-medium block">Total Pago</span>
                    <span className="text-xl font-bold text-blue-600 dark:text-blue-400">
                      R$ {fmt(totalAssigned)}
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="text-xs text-muted-foreground font-medium block">Falta pagar</span>
                    <span className="text-2xl font-extrabold text-foreground">
                      R$ {fmt(remaining)}
                    </span>
                    {splitsSaveError && <span className="text-xs text-destructive block">{splitsSaveError}</span>}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* VIEW: Pagar por Itens */}
          {activeSubModal === 'items' && renderItemsSelectorView()}

          {/* VIEW 2: Dinheiro Sub-Modal (Matching Anexo Image 1) */}
          {activeSubModal === 'dinheiro' && (
            <div className="p-6 max-w-lg mx-auto space-y-5 bg-card text-card-foreground">
              {renderPendingItemPaymentBanner('sub')}
              <div className="text-center space-y-1">
                <h4 className="text-lg font-extrabold text-foreground">Pagamento em Dinheiro</h4>
                <p className="text-xs text-muted-foreground">
                  {pendingItemPayment ? 'Valor calculado dos itens selecionados' : 'Informe o valor pago ou utilize os atalhos rápidos'}
                </p>
              </div>

              {/* Amount Display Input */}
              <div className="bg-background border border-input rounded-md p-3 text-center shadow-xs">
                <CurrencyInput
                  value={subAmountStr}
                  onValueChange={setSubAmountStr}
                  className="text-center font-extrabold text-2xl h-12 bg-primary/10 border-primary text-primary tracking-wider"
                />
                {!pendingItemPayment && (
                  <>
                    <span className="text-[11px] text-muted-foreground block mt-1">Auto preencher:</span>
                    
                    {/* Auto-fill Button */}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setSubAmountStr(formatBRLInput(remaining))}
                      className="w-full mt-1 bg-card hover:bg-muted font-bold text-xs h-9 border-border"
                    >
                      <strong className="text-primary mr-1">[A]</strong> R$ {fmt(remaining)} (Faltando)
                    </Button>
                  </>
                )}
              </div>

              {/* Quick Bill Buttons Grid */}
              {!pendingItemPayment && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-2">
                    {[2, 5, 10, 20, 50, 100].map(val => (
                      <Button
                        key={val}
                        type="button"
                        variant="outline"
                        onClick={() => handleQuickBillClick(val)}
                        className="h-11 text-base font-extrabold bg-muted/40 hover:bg-muted border-border text-foreground"
                      >
                        {val},00
                      </Button>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground text-center italic">
                    Clique para preencher. Segure <kbd className="font-mono bg-muted px-1 rounded text-foreground">SHIFT</kbd> para somar ao clicar.
                    {shiftPressed && <span className="text-emerald-500 font-bold ml-1">(Modo Soma Ativo)</span>}
                  </p>
                </div>
              )}

              {/* Limpar & Observação */}
              <div className="space-y-3 pt-2">
                {!pendingItemPayment && (
                  <div className="flex items-center justify-between">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setSubAmountStr(formatBRLInput(0))}
                      className="text-xs text-muted-foreground hover:text-foreground gap-1.5"
                    >
                      <Brush className="h-4 w-4" /> Limpar
                    </Button>
                  </div>
                )}

                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Observação (Opcional):</Label>
                  <Input
                    placeholder="Ex: Troco para R$ 50"
                    value={subNotes}
                    onChange={e => setSubNotes(e.target.value)}
                    className="bg-background border-input text-xs h-9"
                  />
                </div>
              </div>

              {/* Sub-modal Action Buttons */}
              <div className="flex justify-between items-center pt-4 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveSubModal('list')}
                  className="bg-secondary hover:bg-secondary/80 text-secondary-foreground font-bold h-10 px-5 text-xs border-border"
                >
                  <ChevronLeft className="h-4 w-4 mr-1" /> Voltar
                </Button>

                <Button
                  type="button"
                  onClick={() => handleSaveSubSplit('dinheiro')}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-10 px-6 text-xs shadow-md"
                >
                  <Check className="h-4 w-4 mr-1" /> Salvar
                </Button>
              </div>
            </div>
          )}

          {/* VIEW 3: Cartão Sub-Modal (Matching Anexo Image 2) */}
          {activeSubModal === 'cartao' && (
            <div className="p-6 max-w-3xl mx-auto bg-card text-card-foreground space-y-4">
              {renderPendingItemPaymentBanner('sub')}
              <div className="text-center space-y-1 mb-5">
                <h4 className="text-lg font-extrabold text-foreground uppercase">
                  Pagamento Cartão ({cardSubtype})
                </h4>
                <p className="text-xs text-muted-foreground">Preencha o valor e os dados da maquininha/bandeira</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                
                {/* Left Side: Value & Quick Bills */}
                <div className="space-y-4">
                  <div className="bg-background border border-input rounded-md p-3 text-center shadow-xs">
                    <CurrencyInput
                      value={subAmountStr}
                      onValueChange={setSubAmountStr}
                      className="text-center font-extrabold text-2xl h-12 bg-primary/10 border-primary text-primary tracking-wider"
                    />
                    {!pendingItemPayment && (
                      <>
                        <span className="text-[11px] text-muted-foreground block mt-1">Auto preencher:</span>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setSubAmountStr(formatBRLInput(remaining))}
                          className="w-full mt-1 bg-card hover:bg-muted font-bold text-xs h-9 border-border"
                        >
                          <strong className="text-primary mr-1">[{cardSubtype[0].toUpperCase()}]</strong> R$ {fmt(remaining)} (Faltando)
                        </Button>
                      </>
                    )}
                  </div>

                  {/* Quick Bill Grid */}
                  {!pendingItemPayment && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        {[2, 5, 10, 20, 50, 100].map(val => (
                          <Button
                            key={val}
                            type="button"
                            variant="outline"
                            onClick={() => handleQuickBillClick(val)}
                            className="h-10 text-sm font-extrabold bg-muted/40 hover:bg-muted border-border text-foreground"
                          >
                            {val},00
                          </Button>
                        ))}
                      </div>

                      <div className="flex items-center justify-between">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setSubAmountStr(formatBRLInput(0))}
                          className="text-xs text-muted-foreground hover:text-foreground gap-1.5"
                        >
                          <Brush className="h-4 w-4" /> Limpar
                        </Button>
                      </div>
                    </>
                  )}

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Observação:</Label>
                    <Input
                      placeholder="Observações do cartão"
                      value={subNotes}
                      onChange={e => setSubNotes(e.target.value)}
                      className="bg-background border-input text-xs h-9"
                    />
                  </div>
                </div>

                {/* Right Side: Bandeira, POS, Aut, NSU */}
                <div className="space-y-4 bg-muted/20 p-4 border border-border rounded-md">
                  <span className="text-xs font-bold text-foreground block">Selecione a Bandeira</span>

                  {/* Card Brand Radio Selector */}
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { key: 'visa', label: '[V] Visa', color: 'text-blue-500' },
                      { key: 'master', label: '[M] Master', color: 'text-red-500' },
                      { key: 'amex', label: '[X] Amex', color: 'text-sky-500' },
                      { key: 'outra', label: '[S] Outra', color: 'text-amber-500' },
                    ].map(b => (
                      <Button
                        key={b.key}
                        type="button"
                        variant={selectedCardBrand === b.key ? 'default' : 'outline'}
                        onClick={() => setSelectedCardBrand(b.key as CardBrand)}
                        className={`h-10 text-xs font-bold justify-start ${selectedCardBrand === b.key ? '' : b.color}`}
                      >
                        <CreditCard className="h-4 w-4 mr-2" /> {b.label}
                      </Button>
                    ))}
                  </div>

                  <div className="space-y-2 pt-2">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">POS (Maquininha):</Label>
                      <select
                        value={posTerminal}
                        onChange={e => setPosTerminal(e.target.value)}
                        className="w-full bg-background border border-input text-foreground text-xs rounded h-9 px-3 focus:outline-none focus:border-primary"
                      >
                        <option value="Maquininha 1">Maquininha 1</option>
                        <option value="Stone">Stone</option>
                        <option value="Rede">Rede</option>
                        <option value="PagSeguro">PagSeguro</option>
                        <option value="Cielo">Cielo</option>
                        <option value="Getnet">Getnet</option>
                        <option value="Outro">Outro</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Nº Aut.:</Label>
                      <Input
                        placeholder="Código de autorização"
                        value={authorizationCode}
                        onChange={e => setAuthorizationCode(e.target.value)}
                        className="bg-background border-input text-xs h-9"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">NSU:</Label>
                      <Input
                        placeholder="Número NSU da transação"
                        value={nsuCode}
                        onChange={e => setNsuCode(e.target.value)}
                        className="bg-background border-input text-xs h-9"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex justify-between items-center pt-6 border-t border-border mt-6">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveSubModal('list')}
                  className="bg-secondary hover:bg-secondary/80 text-secondary-foreground font-bold h-10 px-5 text-xs border-border"
                >
                  <ChevronLeft className="h-4 w-4 mr-1" /> Voltar
                </Button>

                <Button
                  type="button"
                  onClick={() => handleSaveSubSplit('cartao')}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-10 px-6 text-xs shadow-md"
                >
                  <Check className="h-4 w-4 mr-1" /> Salvar
                </Button>
              </div>
            </div>
          )}

          {/* VIEW 4: Fiado Sub-Modal (Matching Anexo Image 3) */}
          {activeSubModal === 'fiado' && renderFiadoView()}

          {/* PIX: same amount entry on desktop and mobile */}
          {activeSubModal === 'pix' && (
            <div className="p-4 sm:p-6 max-w-lg mx-auto space-y-4">
              {renderPendingItemPaymentBanner('sub')}
              <PixPaymentView value={subAmountStr} remaining={remaining} onValueChange={setSubAmountStr}
                onBack={() => setActiveSubModal('list')} onConfirm={handleSavePixSplit}
                hideQuickAmounts={Boolean(pendingItemPayment)} />
            </div>
          )}

        </div>

        {/* ================= FOOTER ACTION BAR (MAIN VIEW) ================= */}
        {activeSubModal === 'list' && (
          <div className="bg-muted/60 p-3 border-t border-border flex justify-between items-center shrink-0 text-xs">
            
            {/* Left Buttons: % Taxas e Descontos & Imprimir Cupom */}
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowTaxDiscountModal(true)}
                className="bg-card hover:bg-muted border-border text-foreground h-9 text-xs gap-1.5 font-semibold"
              >
                <Percent className="h-3.5 w-3.5" /> Taxas e Descontos
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handlePrintBillClick}
                disabled={printingBill}
                className="bg-card hover:bg-muted border-border text-foreground h-9 text-xs gap-1.5 font-semibold"
              >
                <Printer className="h-3.5 w-3.5" /> {printingBill ? 'Imprimindo...' : 'Imprimir Cupom'}
              </Button>
            </div>

            {/* Right Buttons: < Voltar & Aguardando Pagamento / Finalizar */}
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={onClose}
                className="bg-secondary hover:bg-secondary/80 text-secondary-foreground font-bold h-10 px-4 text-xs gap-1 border-border"
              >
                <ChevronLeft className="h-4 w-4" /> Voltar
              </Button>

              <Button
                variant="outline"
                onClick={() => handleFinalize(true)}
                disabled={finalizing || !effectiveCashOpen || (Math.round(finalTotal * 100) > 0 && remaining > 0)}
                className="font-extrabold h-10 px-4 text-xs gap-1 tracking-wide"
              >
                <Printer className="h-4 w-4" /> Finalizar e Imprimir
              </Button>

              <Button
                onClick={() => handleFinalize()}
                disabled={finalizing || !effectiveCashOpen || (Math.round(finalTotal * 100) > 0 && remaining > 0)}
                className={`font-extrabold h-10 px-6 text-xs shadow-md tracking-wide ${
                  remaining <= 0
                    ? 'bg-blue-600 hover:bg-blue-700 text-white'
                    : 'bg-muted text-muted-foreground opacity-70 cursor-not-allowed'
                }`}
              >
                {remaining <= 0 ? '✓ Finalizar Venda' : 'Aguardando Pagamento'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>

      {/* Tax & Discount Custom Dialog */}
      <Dialog open={showTaxDiscountModal} onOpenChange={setShowTaxDiscountModal}>
        <DialogContent className="bg-card text-card-foreground border-border max-w-sm p-4 font-sans">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold">Taxas e Descontos</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Desconto (R$ ou %)</Label>
              <div className="flex gap-2">
                {discountType === 'fixed' ? (
                  <CurrencyInput
                    value={discountValue}
                    onValueChange={setDiscountValue}
                    className="bg-background border-input text-foreground h-9"
                  />
                ) : (
                  <Input
                    inputMode="decimal"
                    placeholder="Ex: 10"
                    value={discountValue}
                    onChange={e => setDiscountValue(e.target.value)}
                    className="bg-background border-input text-foreground h-9"
                  />
                )}
              </div>
            </div>
            <Button
              className="w-full h-9 text-xs font-bold"
              onClick={() => {
                setShowTaxDiscountModal(false);
                toast.success('Desconto aplicado!');
              }}
            >
              Aplicar Alterações
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {newCustomerDialog}
      {removeSplitConfirmDialog}
      {openCashRegisterDialog}
    </Dialog>
  );
}
