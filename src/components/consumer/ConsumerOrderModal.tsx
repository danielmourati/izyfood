import React, { useState, useEffect, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useEscapeLayer } from '@/lib/escape-stack';
import { computeServiceFee } from '@/lib/utils';
import { usesDurableOrderOutbox } from '@/lib/offline-feature';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Search, Plus, Printer, CreditCard, User, Menu, ChevronLeft, Trash2, Edit3, X, Lock, Send, RefreshCw, AlertTriangle, Check, CheckCircle2, ListChecks, LockKeyhole, Clock } from 'lucide-react';
import { Order, OrderItem, OrderType, PaymentSplit, Product, ProductCategory, SelectedComplement, TableInfo } from '@/types';
import { useStore } from '@/contexts/StoreContext';
import { useAuth } from '@/contexts/AuthContext';
import { Checkbox } from '@/components/ui/checkbox';
import { ConsumerProductFinderModal } from './ConsumerProductFinderModal';
import { ConsumerItemCustomizeModal } from './ConsumerItemCustomizeModal';
import { PizzaOrderStep } from './PizzaOrderStep';
import { WeightModal } from '@/components/WeightModal';
import { CheckoutModal } from '@/components/CheckoutModal';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ensureOrderOpener, fmt } from '@/lib/utils';
import { getMinimumProductPrice, isPizzaOrCalzoneCategory } from '@/lib/pizza';
import {
  calculateWeightedItemSubtotal,
  calculateWeightedPrice,
  formatWeightKg,
  formatWeightShort,
  isWeightedProduct,
} from '@/lib/weight';
import { toast } from 'sonner';
import { format } from 'date-fns';

import { useIsMobile } from '@/hooks/use-mobile';
import { usePrinter, PRINT_QUEUED_MESSAGE, NO_PRINT_HOST_MESSAGE } from '@/hooks/use-printer';
import { supabase } from '@/integrations/supabase/client';
import { useAttendantPermissions, PERMISSION_KEYS } from '@/hooks/use-attendant-permissions';
import BluetoothPrinterSection from '@/components/BluetoothPrinterSection';
import { OrderItemDetails } from '@/components/OrderItemDetails';
import { needsAuthToRemoveItem, showsRemoveItemControl, verifyTenantAdminPassword, requiresMasterPasswordForDeletion, UNSENT_DELETION_REASON } from '@/lib/order-permissions';
import { logAudit } from '@/lib/audit';
import { allowOrderDelete, allowItemRemoval } from '@/lib/order-merge';
import { changeUnsentItemQuantity, itemUnitPrice, productForAssembledItemEdit, removeUnsentItem } from '@/lib/assembled-item';
import { MasterPasswordConfirmModal } from '@/components/MasterPasswordConfirmModal';
import { TransferItemsModal } from '@/components/TransferItemsModal';
import { isTableOccupiedError, tableMoveErrorMessage } from '@/lib/transfer-items';
import { getFlavorLimitState } from '@/lib/flavor-limits';
import { getOrderPaidTotal, getPaidItemsMap } from '@/lib/item-payments';
import { isProductOutOfStock, OUT_OF_STOCK_MESSAGE } from '@/lib/stock';
import {
  isNetworkLikeError,
  OFFLINE_ITEMS_PRESERVED_MESSAGE,
  OFFLINE_PRINT_QUEUED_MESSAGE,
} from '@/lib/sync-outbox';

interface ConsumerOrderModalProps {
  open: boolean;
  onClose: () => void;
  tableNumber?: number;
  order: Order | null;
  onSaveOrder: (updatedOrder: Order) => void;
  onPrintOrder?: (order: Order, intent?: 'new' | 'reprint') => void | Promise<void | { ok: boolean; reason?: string }>;
  onPrintBill?: (order: Order) => void;
  onDiscardEmptyOrder?: (orderId: string, tableNumber?: number) => void;
  onDeleteOrder?: (orderId: string, tableNumber?: number) => void;
}

interface OrderResponsibleOption {
  id: string;
  name: string;
  role: 'admin' | 'atendente';
}

export function ConsumerOrderModal({
  open,
  onClose,
  tableNumber,
  order,
  onSaveOrder,
  onPrintOrder,
  onPrintBill,
  onDiscardEmptyOrder,
  onDeleteOrder,
}: ConsumerOrderModalProps) {
  const { products, categories, customers, tables, setTables, occupyTable, freeTable, moveOrderTable, confirmOrderSaved, orders: storeOrders, lastSyncError, settings: storeSettings, noteOptions: storeNoteOptions, offlineFirstEnabled, isOnline, pendingPrintItemIds, enqueueOfflinePrintOrder, markPrintItemsDispatched } = useStore();
  const { user, isAdmin } = useAuth();
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const effectiveTenantSlug = routeSlug || user?.tenantSlug;
  const { permissions } = useAttendantPermissions();
  const hasAllPermissions = PERMISSION_KEYS.every(k => permissions[k]);
  const effectiveAdmin = isAdmin || hasAllPermissions;
  const canManageMesa = effectiveAdmin || permissions.manage_tables || permissions.cancel_orders;
  const canCancelOrDeleteMesa = effectiveAdmin || permissions.cancel_orders;
  const canReceivePayment = effectiveAdmin || permissions.manage_cash;
  const canRemovePrinted = effectiveAdmin || permissions.remove_order_items;

  const {
    printOrder,
    printBill,
    btConnected,
    btDeviceName,
    lastPairedName,
    btPriorityDefault,
    toggleBluetoothPriorityDefault,
    pairBluetooth,
    reconnectPrinter,
    forgetPrinter,
    printTest,
  } = usePrinter();
  const isMobile = useIsMobile();

  const [currentOrder, setCurrentOrder] = useState<Order | null>(order);
  const isBalcao = (currentOrder?.orderType ?? order?.orderType) === 'balcao';
  const [mobileStep, setMobileStep] = useState<'review' | 'categories' | 'products'>('review');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [mobileSearchQuery, setMobileSearchQuery] = useState('');
  const [finderOpen, setFinderOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [editingItem, setEditingItem] = useState<OrderItem | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [unsentAlertOpen, setUnsentAlertOpen] = useState(false);
  const [itemSearchQuery, setItemSearchQuery] = useState('');
  const [generalNotes, setGeneralNotes] = useState('');
  const [isLocked, setIsLocked] = useState(false);
  const [orderResponsibles, setOrderResponsibles] = useState<OrderResponsibleOption[]>([]);
  const [responsiblesLoading, setResponsiblesLoading] = useState(false);
  const [responsiblesError, setResponsiblesError] = useState<string | null>(null);

  // Modals for Print Options, Mais Opções and Sub-menus
  const [printMenuOpen, setPrintMenuOpen] = useState(false);
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);
  const [changeTypeOpen, setChangeTypeOpen] = useState(false);
  const [transferItemsOpen, setTransferItemsOpen] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [reprintModalOpen, setReprintModalOpen] = useState(false);
  const [reprintSelectedIds, setReprintSelectedIds] = useState<string[]>([]);

  const [selectedMobileProduct, setSelectedMobileProduct] = useState<Product | null>(null);
  // Assembled items (pizza/calzone) are tracked by their own id: the catalog product does not identify them.
  const [selectedMobileItemId, setSelectedMobileItemId] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);
  const [preselectedCustomizeComplements, setPreselectedCustomizeComplements] = useState<SelectedComplement[] | undefined>(undefined);
  const [pizzaModalCategory, setPizzaModalCategory] = useState<ProductCategory | null>(null);
  const [pizzaInitialProduct, setPizzaInitialProduct] = useState<Product | null>(null);
  const [weightModalState, setWeightModalState] = useState<{
    product: Product;
    editingItem?: OrderItem | null;
    openCustomizeAfter?: boolean;
  } | null>(null);
  const [pendingCustomizeWeightKg, setPendingCustomizeWeightKg] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (open && order) {
      const attributedOrder = ensureOrderOpener(order, user);
      setCurrentOrder(attributedOrder);
      setGeneralNotes(order.pickupNotes || '');
      setIsLocked(order.isLocked ?? false);

      const hasExistingItems = order.items && order.items.length > 0;

      if (hasExistingItems) {
        setMobileStep('review');
      } else {
        setMobileStep('categories');
      }
      setSelectedMobileProduct(null);
    }
  }, [open, order, user]);

  useEffect(() => {
    if (!open || !user?.tenantId) return;
    let active = true;

    const loadOrderResponsibles = async () => {
      setResponsiblesLoading(true);
      setResponsiblesError(null);
      try {
        const { data: members, error: membersError } = await supabase
          .from('tenant_members')
          .select('user_id, role')
          .eq('tenant_id', user.tenantId)
          .in('role', ['admin', 'atendente']);
        if (membersError) throw membersError;

        const memberIds = [...new Set((members || []).map(member => member.user_id))];
        if (memberIds.length === 0) {
          if (active) setOrderResponsibles([]);
          return;
        }

        const { data: profiles, error: profilesError } = await supabase
          .from('profiles')
          .select('id, name')
          .in('id', memberIds);
        if (profilesError) throw profilesError;

        const profileNames = new Map((profiles || []).map(profile => [profile.id, profile.name]));
        const options = (members || [])
          .map(member => ({
            id: member.user_id,
            name: profileNames.get(member.user_id)?.trim() || '',
            role: member.role as 'admin' | 'atendente',
          }))
          .filter(option => option.name)
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        if (active) setOrderResponsibles(options);
      } catch (error) {
        console.error('[ConsumerOrderModal] Falha ao carregar responsáveis:', error);
        if (active) setResponsiblesError('Não foi possível carregar os atendentes cadastrados.');
      } finally {
        if (active) setResponsiblesLoading(false);
      }
    };

    loadOrderResponsibles();
    return () => { active = false; };
  }, [open, user?.tenantId]);

  const handleResponsibleChange = (responsibleId: string) => {
    if (!isAdmin || !currentOrder) return;
    const responsible = orderResponsibles.find(option => option.id === responsibleId);
    if (!responsible) return;
    const updated: Order = {
      ...currentOrder,
      openedBy: responsible.id,
      openedByName: responsible.name,
    };
    setCurrentOrder(updated);
    onSaveOrder(updated);
  };

  // Reflete em tempo real o bloqueio/desbloqueio feito em outro dispositivo
  useEffect(() => {
    if (!open || !currentOrder) return;
    const remote = storeOrders.find(o => o.id === currentOrder.id);
    if (!remote) return;
    const remoteLocked = remote.isLocked === true || remote.status === 'segurado';
    const responsibleChanged = remote.openedBy !== currentOrder.openedBy
      || remote.openedByName !== currentOrder.openedByName;
    const splitsChanged = JSON.stringify(remote.paymentSplits ?? null) !== JSON.stringify(currentOrder.paymentSplits ?? null);
    if (remoteLocked !== isLocked) setIsLocked(remoteLocked);
    if (remoteLocked !== isLocked || responsibleChanged || splitsChanged) {
      setCurrentOrder(prev => (prev ? {
        ...prev,
        isLocked: remoteLocked,
        status: remote.status,
        openedBy: remote.openedBy || prev.openedBy,
        openedByName: remote.openedByName || prev.openedByName,
        ...(splitsChanged ? { paymentSplits: remote.paymentSplits } : {}),
      } : prev));
    }
    if (usesDurableOrderOutbox(user?.tenantSlug) && JSON.stringify(remote.items) !== JSON.stringify(currentOrder.items)) {
      setCurrentOrder(prev => prev ? { ...prev, items: remote.items, total: remote.total } : prev);
    }
  }, [open, storeOrders, currentOrder?.id, currentOrder?.openedBy, currentOrder?.openedByName, currentOrder?.paymentSplits, isLocked, user?.tenantSlug]);



  const items = currentOrder?.items || [];
  const totalAmount = items.reduce((sum, item) => sum + item.subtotal, 0);
  const serviceFeePct = storeSettings?.serviceFeePercentage ?? 0;
  const serviceFeeAmount = computeServiceFee({ orderType: currentOrder?.orderType, items }, products, serviceFeePct);
  const totalWithFee = totalAmount + serviceFeeAmount;
  const paidItemsMap = useMemo(
    () => getPaidItemsMap(items, currentOrder?.paymentSplits),
    [items, currentOrder?.paymentSplits],
  );
  const totalPaid = useMemo(
    () => getOrderPaidTotal(currentOrder?.paymentSplits),
    [currentOrder?.paymentSplits],
  );
  const remainingToPay = Math.max(0, Math.round((totalWithFee - totalPaid) * 100) / 100);

  // Unsent items tracking: hasNewUnsentItems is true ONLY when there is at least 1 unprinted item launched
  const hasNewUnsentItems = items.length > 0 && items.some(i => !i.printed);
  const hasUnsentItems = items.length === 0 || hasNewUnsentItems;

  // Centralized close handler: Saves the order and keeps table occupied whenever there are items
  const handleCloseAndSaveOrDiscard = (force?: unknown) => {
    if (!currentOrder) {
      onClose();
      return;
    }
    if (force !== true && items.some(i => !i.printed)) {
      setUnsentAlertOpen(true);
      return;
    }

    const mesaNum = currentOrder.tableNumber || tableNumber;
    const hasItems = items.length > 0 || totalAmount > 0;

    if (hasItems) {
      const updatedOrder: Order = {
        ...currentOrder,
        items,
        total: totalAmount,
      };
      setCurrentOrder(updatedOrder);
      onSaveOrder(updatedOrder);
      toast.success(isBalcao ? 'Pedido do balcão salvo em aberto.' : `Mesa ${mesaNum || ''} salva com sucesso!`);
    } else {
      // Se não possui itens nem valor (R$0,00), libera obrigatoriamente a mesa
      const numMesa = currentOrder.tableNumber || tableNumber;
      if (onDiscardEmptyOrder) {
        onDiscardEmptyOrder(currentOrder.id, numMesa);
      } else if (onDeleteOrder) {
        onDeleteOrder(currentOrder.id, numMesa);
      } else if (numMesa) {
        freeTable(Number(numMesa), currentOrder.id);
      }
      toast.info('Comanda sem itens foi liberada.');
    }
    onClose();
  };

  const [sendingOrder, setSendingOrder] = useState(false);

  // Helper to save order when clicking REVISAR
  const handleRevisar = () => {
    if (currentOrder && items.length > 0) {
      onSaveOrder(currentOrder);
      toast.success('Pedido da mesa salvo!');
    }
    setSelectedMobileProduct(null);
    setMobileStep('review');
  };

  // Helper to lock order and table status when FECHAR is clicked (Prints account coupon & redirects to Mesas)
  const handleFecharOrder = async (opts?: { stayOpen?: boolean }) => {
    if (!canManageMesa) {
      toast.error('Permissão negada. Somente administradores ou atendentes autorizados podem fechar a mesa.');
      return;
    }

    if (!currentOrder) {
      onClose();
      return;
    }

    const mesaNum = currentOrder.tableNumber || tableNumber;
    const isTableOccupiedInStore = mesaNum ? tables.some(t => t.number === Number(mesaNum) && t.status === 'occupied') : false;
    const isOrderOccupied = currentOrder.status === 'segurado';
    const isOccupied = isTableOccupiedInStore || isOrderOccupied;

    // If order has no items
    if (!items || items.length === 0) {
      if (!isOccupied) {
        if (onDiscardEmptyOrder) {
          onDiscardEmptyOrder(currentOrder.id, mesaNum);
        } else if (onDeleteOrder) {
          onDeleteOrder(currentOrder.id, mesaNum);
        }
        toast.info('Mesa sem itens foi descartada e liberada.');
      } else {
        toast.info('Mesa permanece ocupada.');
      }
      onClose();
      return;
    }

    setPrintNotice(null);
    let blockedReason: string | null = null;
    const unprintedItems = items.filter(i => !i.printed);

    const completeOfflineClose = () => {
      if (unprintedItems.length > 0) {
        enqueueOfflinePrintOrder({
          ...currentOrder,
          pickupNotes: generalNotes || currentOrder.pickupNotes,
          items: unprintedItems,
        });
      }
      const updatedOrder: Order = {
        ...currentOrder,
        isLocked: true,
        status: 'segurado',
        heldAt: currentOrder.heldAt || new Date().toISOString(),
        items: items.map(i => ({ ...i, printed: true })),
      };
      setIsLocked(true);
      setCurrentOrder(updatedOrder);
      onSaveOrder(updatedOrder);
      toast.info(unprintedItems.length > 0 ? OFFLINE_PRINT_QUEUED_MESSAGE : OFFLINE_ITEMS_PRESERVED_MESSAGE);
      if (!opts?.stayOpen) onClose();
    };

    if (offlineFirstEnabled && !isOnline) {
      completeOfflineClose();
      return;
    }

    try {
      await confirmOrderSaved(currentOrder);
    } catch (error) {
      if (offlineFirstEnabled && isNetworkLikeError(error)) {
        completeOfflineClose();
        return;
      }
      setPrintNotice(error instanceof Error ? error.message : 'Aguardando confirmação dos itens da mesa.');
      return;
    }

    // 1. Imprimir comanda de novos itens na cozinha se houverem
    if (unprintedItems.length > 0) {
      try {
        const orderToPrintKitchen = { ...currentOrder, pickupNotes: generalNotes || currentOrder.pickupNotes, items: unprintedItems };
        const res: any = onPrintOrder
          ? await onPrintOrder(orderToPrintKitchen, 'new')
          : await printOrder(orderToPrintKitchen, { intent: 'new' });
        if (res && res.ok === false) blockedReason = res.reason || 'Falha ao imprimir.';
      } catch (err: any) {
        if (offlineFirstEnabled && isNetworkLikeError(err)) {
          completeOfflineClose();
          return;
        }
        console.warn('[handleFecharOrder] Impressão da cozinha falhou:', err);
        blockedReason = err?.message || 'Falha ao imprimir.';
      }
    }
    if (!blockedReason && unprintedItems.length > 0 && offlineFirstEnabled) {
      markPrintItemsDispatched(currentOrder.id, unprintedItems.map(i => i.id));
    }

    // 2. Marcar itens como impressos e bloquear a mesa
    const updatedOrder: Order = {
      ...currentOrder,
      isLocked: true,
      status: 'segurado',
      heldAt: currentOrder.heldAt || new Date().toISOString(),
      items: items.map(i => ({ ...i, printed: blockedReason ? !!i.printed : true })),
    };

    setIsLocked(true);
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);

    // 3. Imprimir cupom da conta automaticamente ao fechar a mesa
    try {
      if (onPrintBill) {
        await onPrintBill(updatedOrder);
      } else {
        const res = await printBill(updatedOrder);
        if (res && res.ok === false) blockedReason = res.reason || null;
      }
      if (!blockedReason) {
        toast.success(`Mesa ${mesaNum || ''} / Conta impressa e mesa bloqueada!`);
      }
    } catch (err: any) {
      toast.error('Erro ao imprimir conta: ' + (err?.message || 'Verifique a impressora'));
    }

    // Impressão bloqueada por configuração do aparelho: mantém a comanda aberta com o aviso
    if (blockedReason) {
      setPrintNotice(blockedReason);
      return;
    }

    // Redireciona o usuário para a tela de Mesas
    if (!opts?.stayOpen) onClose();
  };

  // Reabre a mesa bloqueada (reflete em todos os dispositivos)
  const handleReabrirOrder = () => {
    if (!canManageMesa) {
      toast.error('Permissão negada. Somente administradores ou atendentes autorizados podem reabrir a mesa.');
      return;
    }
    if (!currentOrder) return;

    const updatedOrder: Order = {
      ...currentOrder,
      isLocked: false,
      status: 'aberto',
      heldAt: undefined,
    };

    setIsLocked(false);
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    toast.success(`Mesa ${currentOrder.tableNumber || tableNumber || ''} reaberta!`);
  };



  // Helper to send and print order automatically via local Bluetooth printer & redirect to Mesas
  const handleEnviarOrder = async () => {
    if (sendingOrder) return;
    if (!currentOrder || items.length === 0) {
      toast.error('Adicione itens antes de enviar o pedido.');
      return;
    }

    const unprintedItems = items.filter(i => !i.printed);
    if (unprintedItems.length === 0) {
      toast.info('Não há novos itens para enviar.');
      return;
    }

    setSendingOrder(true);
    const mesaNum = currentOrder.tableNumber || tableNumber;

    // 1. Imprimir SOMENTE os novos itens lançados na cozinha
    let blockedReason: string | null = null;
    let queuedAtHost = false;
    let noHostOnline = false;
    setPrintNotice(null);

    const completeOfflineSend = () => {
      enqueueOfflinePrintOrder({
        ...currentOrder,
        pickupNotes: generalNotes || currentOrder.pickupNotes,
        items: unprintedItems,
      });
      const updatedOrder: Order = {
        ...currentOrder,
        pickupNotes: generalNotes || currentOrder.pickupNotes,
        items: items.map(i => ({ ...i, printed: true })),
      };
      setCurrentOrder(updatedOrder);
      onSaveOrder(updatedOrder);
      setPrintNotice(null);
      setSendingOrder(false);
      toast.info(OFFLINE_PRINT_QUEUED_MESSAGE);
      onClose();
    };

    if (offlineFirstEnabled && !isOnline) {
      completeOfflineSend();
      return;
    }

    try {
      await confirmOrderSaved(currentOrder);
    } catch (error) {
      if (offlineFirstEnabled && isNetworkLikeError(error)) {
        completeOfflineSend();
        return;
      }
      setPrintNotice(error instanceof Error ? error.message : 'Aguardando confirmação dos itens da mesa.');
      setSendingOrder(false);
      return;
    }
    try {
      const orderToPrint = { ...currentOrder, pickupNotes: generalNotes || currentOrder.pickupNotes, items: unprintedItems };
      const res: any = onPrintOrder
        ? await onPrintOrder(orderToPrint, 'new')
        : await printOrder(orderToPrint, { intent: 'new' });
      if (res && res.ok === false) blockedReason = res.reason || 'Falha ao imprimir.';
      if (res?.queued) queuedAtHost = true;
      if (res?.queued && res.hostOnline === false) noHostOnline = true;
    } catch (printErr: any) {
      if (offlineFirstEnabled && isNetworkLikeError(printErr)) {
        completeOfflineSend();
        return;
      }
      console.warn('[handleEnviarOrder] Falha na impressão:', printErr);
      blockedReason = printErr?.message || 'Falha ao imprimir.';
    }

    if (!blockedReason && offlineFirstEnabled) {
      markPrintItemsDispatched(currentOrder.id, unprintedItems.map(i => i.id));
    }

    // 2. Salvar pedido; itens só ficam "Impresso" se o cupom saiu (ou foi para o caixa)
    const updatedItems = items.map(i => ({ ...i, printed: blockedReason ? !!i.printed : true }));
    const updatedOrder: Order = { ...currentOrder, items: updatedItems };
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    setSendingOrder(false);

    if (noHostOnline) {
      setPrintNotice(NO_PRINT_HOST_MESSAGE);
    } else if (blockedReason) {
      setPrintNotice(`Pedido salvo, mas a comanda NÃO foi impressa: ${blockedReason}`);
    } else {
      if (queuedAtHost) toast.success(PRINT_QUEUED_MESSAGE);
      // Balcão: a janela só fecha após o pagamento (ou descarte), nunca no envio.
      onClose();
    }
  };

  // ESC (camada mais antiga): salva, imprime lançamentos novos e sai.
  useEscapeLayer(open, () => handleCloseAndSaveOrDiscard());
  // Montar pizzas é uma camada própria (não é janela padrão).
  useEscapeLayer(!!pizzaModalCategory, () => { setPizzaModalCategory(null); setPizzaInitialProduct(null); });

  // A busca serve para lançar produtos; a lista do pedido permanece completa.
  const filteredItems = items;

  // Busca dinâmica: enquanto digita, sugere produtos do catálogo para lançar
  const normQ = (s: string) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const activeProducts = useMemo(() => products.filter(p => p.active !== false), [products]);
  const productSearchResults = itemSearchQuery.trim()
    ? activeProducts
        .filter(p => {
          const q = normQ(itemSearchQuery);
          return normQ(p.name).includes(q) || normQ(p.searchCode || '').includes(q);
        })
        .slice(0, 8)
    : [];

  const unprintedCount = items.filter(i => !i.printed).length;

  // Helper to add item directly without customization
  const handleAddDirect = (prod: Product) => {
    if (isLocked) {
      toast.error('Mesa fechada. Clique em REABRIR para lançar novos produtos.');
      return;
    }
    if (isProductOutOfStock(prod)) {
      toast.error(OUT_OF_STOCK_MESSAGE);
      return;
    }
    const cat = categories.find(c => c.id === prod.categoryId);
    if (isPizzaOrCalzoneCategory(cat)) {
      setPizzaModalCategory(cat!);
      setPizzaInitialProduct(prod);
      return;
    }
    if (isWeightedProduct(prod)) {
      setWeightModalState({ product: prod, editingItem: null, openCustomizeAfter: false });
      return;
    }
    const flavorCheck = getFlavorLimitState(cat, [], prod, 0, (storeNoteOptions ?? []).filter(o =>
      o.active !== false && o.type === 'complement' && (o.classification === 'flavor' || o.classification === 'both') &&
      (!prod.categoryId || (o.categoryIds ?? []).includes(prod.categoryId))).length);
    if (!flavorCheck.canConfirm) {
      handlePersonalizeProduct(prod);
      return;
    }
    setSelectedMobileProduct(prod);
    setSelectedMobileItemId(null);
    // Search specifically for an UNPRINTED item to increment, so printed items remain separate
    const unprintedIndex = items.findIndex(i => i.productId === prod.id && !i.printed && !i.selectedNotes?.length && !i.selectedComplements?.length);
    let updatedItems: OrderItem[];

    if (unprintedIndex >= 0) {
      updatedItems = items.map((item, idx) => {
        if (idx === unprintedIndex) {
          const newQty = item.quantity + 1;
          return { ...item, quantity: newQty, subtotal: newQty * item.price, printed: false };
        }
        return item;
      });
    } else {
      const newId = crypto.randomUUID();
      const newItem: OrderItem = {
        id: newId,
        productId: prod.id,
        name: prod.name,
        price: prod.price,
        quantity: 1,
        subtotal: prod.price,
        addedBy: user?.id,
        addedByName: user?.name || user?.email?.split('@')[0] || undefined,
        printed: false,
      };
      updatedItems = [...items, newItem];
    }

    const updatedTotal = updatedItems.reduce((s, i) => s + i.subtotal, 0);
    const updatedOrder: Order = {
      ...currentOrder,
      items: updatedItems,
      total: updatedTotal,
      isLocked: false,
    };

    setIsLocked(false);
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    toast.success(`Adicionado: ${prod.name}`);
  };

  const handleDecrementDirect = (prod: Product) => {
    const existingIndex = items.findIndex(i =>
      i.productId === prod.id
        && !i.selectedNotes?.length
        && !i.selectedComplements?.length
        && showsRemoveItemControl(i, canRemovePrinted)
    );
    if (existingIndex < 0) return;

    const existing = items[existingIndex];
    let updatedItems: OrderItem[];

    if (existing.quantity > 1) {
      updatedItems = items.map((item, idx) => {
        if (idx === existingIndex) {
          const newQty = item.quantity - 1;
          return { ...item, quantity: newQty, subtotal: newQty * item.price };
        }
        return item;
      });
    } else {
      if (currentOrder?.id && existing.id) allowItemRemoval(String(currentOrder.id), existing.id);
      updatedItems = items.filter((_, idx) => idx !== existingIndex);
      setSelectedMobileProduct(null);
    }

    const updatedTotal = updatedItems.reduce((s, i) => s + i.subtotal, 0);
    const updatedOrder: Order = {
      ...currentOrder,
      items: updatedItems,
      total: updatedTotal,
    };

    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
  };

  const handleRemoveDirect = (prod: Product) => {
    // Só remove unidades novas; as impressas seguem a regra de autorização (lixeira do item).
    const removedUnprinted = items.filter(i => i.productId === prod.id && !i.printed);
    if (currentOrder?.id) {
      removedUnprinted.forEach(item => {
        if (item.id) allowItemRemoval(String(currentOrder.id), item.id);
      });
    }
    const updatedItems = items.filter(i => i.productId !== prod.id || i.printed);
    const updatedTotal = updatedItems.reduce((s, i) => s + i.subtotal, 0);
    const updatedOrder: Order = {
      ...currentOrder,
      items: updatedItems,
      total: updatedTotal,
    };

    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    setSelectedMobileProduct(null);
  };

  const footerItem = selectedMobileItemId
    ? items.find(i => i.id === selectedMobileItemId && !i.printed) ?? null
    : null;

  const applyFooterItemChange = (updatedItems: OrderItem[]) => {
    if (!footerItem || updatedItems === items) return;
    if (!updatedItems.some(i => i.id === footerItem.id)) {
      if (currentOrder?.id) allowItemRemoval(String(currentOrder.id), footerItem.id);
      setSelectedMobileItemId(null);
    }
    const updatedOrder: Order = {
      ...currentOrder,
      items: updatedItems,
      total: updatedItems.reduce((s, i) => s + i.subtotal, 0),
    };
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
  };

  const handleFooterItemQuantity = (delta: number) => {
    if (!footerItem) return;
    if (isLocked && delta > 0) {
      toast.error('Mesa fechada. Clique em REABRIR para lançar novos produtos.');
      return;
    }
    if (delta > 0) {
      const catalogProd = products.find(p => p.id === footerItem.productId);
      if (isProductOutOfStock(catalogProd)) {
        toast.error(OUT_OF_STOCK_MESSAGE);
        return;
      }
    }
    applyFooterItemChange(changeUnsentItemQuantity(items, footerItem.id, delta));
  };

  const handleFooterItemRemove = () => {
    if (footerItem) applyFooterItemChange(removeUnsentItem(items, footerItem.id));
  };

  // Open customization modal
  const handlePersonalizeProduct = (prod: Product) => {
    if (isLocked) {
      toast.error('Mesa fechada. Clique em REABRIR para lançar novos produtos.');
      return;
    }
    if (isProductOutOfStock(prod)) {
      toast.error(OUT_OF_STOCK_MESSAGE);
      return;
    }
    const cat = categories.find(c => c.id === prod.categoryId);
    if (isPizzaOrCalzoneCategory(cat)) {
      setPizzaModalCategory(cat!);
      setPizzaInitialProduct(prod);
      return;
    }
    if (isWeightedProduct(prod)) {
      setWeightModalState({ product: prod, editingItem: null, openCustomizeAfter: true });
      return;
    }
    setPreselectedCustomizeComplements(undefined);
    setPendingCustomizeWeightKg(undefined);
    setSelectedProduct(prod);
    setEditingItem(null);
    setCustomizeOpen(true);
  };

  const handleConfirmWeight = (weightKg: number, options?: { openCustomize?: boolean }) => {
    if (!weightModalState || !currentOrder || !(weightKg > 0)) return;
    const { product: prod, editingItem: targetEdit, openCustomizeAfter } = weightModalState;
    setWeightModalState(null);

    if (options?.openCustomize || openCustomizeAfter) {
      setPreselectedCustomizeComplements(undefined);
      setSelectedProduct(prod);
      setEditingItem(targetEdit ?? null);
      setPendingCustomizeWeightKg(weightKg);
      setCustomizeOpen(true);
      return;
    }

    let updatedItems: OrderItem[];
    if (targetEdit) {
      updatedItems = items.map(i =>
        i.id === targetEdit.id
          ? {
              ...i,
              weight: weightKg,
              quantity: 1,
              subtotal: calculateWeightedItemSubtotal(weightKg, targetEdit.price, targetEdit.selectedComplements),
              printed: Boolean(i.printed),
            }
          : i,
      );
    } else {
      const newItem: OrderItem = {
        id: crypto.randomUUID(),
        productId: prod.id,
        name: prod.name,
        price: prod.price,
        quantity: 1,
        weight: weightKg,
        subtotal: calculateWeightedPrice(weightKg, prod.price),
        addedBy: user?.id,
        addedByName: user?.name || user?.email?.split('@')[0] || undefined,
        printed: false,
      };
      updatedItems = [...items, newItem];
      setSelectedMobileProduct(null);
      setSelectedMobileItemId(newItem.id);
    }

    const updatedTotal = updatedItems.reduce((s, i) => s + i.subtotal, 0);
    const updatedOrder: Order = {
      ...currentOrder,
      items: updatedItems,
      total: updatedTotal,
      isLocked: false,
    };
    setIsLocked(false);
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    toast.success(targetEdit ? 'Peso atualizado!' : `Adicionado: ${prod.name} (${formatWeightShort(weightKg)})`);
  };

  const handleCustomizeSelectedMobileProduct = () => {
    if (!selectedMobileProduct) return;

    const selectedItem = [...items].reverse().find(item =>
      item.productId === selectedMobileProduct.id
      && !item.printed
      && !item.selectedNotes?.length
      && !item.selectedComplements?.length
      && !item.otherNotes
    ) || [...items].reverse().find(item =>
      item.productId === selectedMobileProduct.id && !item.printed
    );

    if (!selectedItem) return;
    setSelectedProduct(selectedMobileProduct);
    setEditingItem(selectedItem);
    setCustomizeOpen(true);
  };

  // Edit existing item customization
  const handleEditItemCustomization = (item: OrderItem) => {
    if (paidItemsMap[item.id]?.isFullyPaid) {
      toast.error('Este item já foi pago. Estorne o pagamento parcial em PAGAMENTO para editá-lo.');
      return;
    }
    const catalogProd = products.find(p => p.id === item.productId) || {
      id: item.productId,
      name: item.name,
      price: item.price,
      categoryId: '',
      type: 'unit' as const,
      unit: 'un',
      stock: 999,
      loyaltyEligible: false,
      controlStock: false,
    };
    const itemCat = categories.find(c => c.id === catalogProd.categoryId);
    const prod = isPizzaOrCalzoneCategory(itemCat)
      ? productForAssembledItemEdit(item, catalogProd as Product)
      : catalogProd;
    setPreselectedCustomizeComplements(undefined);
    setSelectedProduct(prod as Product);
    setEditingItem(item);
    setCustomizeOpen(true);
  };

  // Confirm item customization
  const handleConfirmCustomization = (payload: {
    quantity: number;
    weight?: number;
    selectedNotes: string[];
    otherNotes: string;
    selectedComplements: NonNullable<OrderItem['selectedComplements']>;
  }) => {
    if (!selectedProduct) return;

    const isWeightedPayload = Boolean(payload.weight && payload.weight > 0);
    const compsTotal = payload.selectedComplements.reduce((acc, c) => acc + c.price * c.quantity, 0);
    const unitPrice = selectedProduct.price + compsTotal;
    const itemSubtotal = isWeightedPayload
      ? calculateWeightedItemSubtotal(payload.weight!, selectedProduct.price, payload.selectedComplements)
      : unitPrice * payload.quantity;

    const notesParts = [...payload.selectedNotes];
    if (payload.otherNotes) notesParts.push(payload.otherNotes);
    const formattedNotes = notesParts.join(' | ');

    let updatedItems: OrderItem[];

    if (editingItem) {
      const paidStatus = paidItemsMap[editingItem.id];
      const nextQty = isWeightedPayload ? 1 : payload.quantity;
      if (paidStatus && paidStatus.paidQty > 0 && nextQty < paidStatus.paidQty) {
        toast.error(`Não é possível reduzir a quantidade abaixo das ${paidStatus.paidQty} unidade(s) já paga(s). Estorne o pagamento parcial primeiro.`);
        return;
      }
      updatedItems = items.map(i => {
        if (i.id === editingItem.id) {
          return {
            ...i,
            quantity: isWeightedPayload ? 1 : payload.quantity,
            ...(isWeightedPayload ? { weight: payload.weight } : {}),
            selectedNotes: payload.selectedNotes,
            otherNotes: payload.otherNotes,
            selectedComplements: payload.selectedComplements,
            notes: formattedNotes,
            subtotal: itemSubtotal,
            printed: Boolean(i.printed),
          };
        }
        return i;
      });
    } else {
      const newItem: OrderItem = {
        id: crypto.randomUUID(),
        productId: selectedProduct.id,
        name: selectedProduct.name,
        price: selectedProduct.price,
        quantity: isWeightedPayload ? 1 : payload.quantity,
        ...(isWeightedPayload ? { weight: payload.weight } : {}),
        selectedNotes: payload.selectedNotes,
        otherNotes: payload.otherNotes,
        selectedComplements: payload.selectedComplements,
        notes: formattedNotes,
        subtotal: itemSubtotal,
        addedBy: user?.id,
        addedByName: user?.name || user?.email?.split('@')[0] || undefined,
        printed: false,
      };
      updatedItems = [...items, newItem];
      if (isPizzaOrCalzoneCategory(categories.find(c => c.id === selectedProduct.categoryId))) {
        setSelectedMobileProduct(null);
        setSelectedMobileItemId(newItem.id);
      }
    }

    const updatedTotal = updatedItems.reduce((s, i) => s + i.subtotal, 0);
    const updatedOrder: Order = {
      ...currentOrder,
      items: updatedItems,
      total: updatedTotal,
      isLocked: false,
    };

    setIsLocked(false);
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    setCustomizeOpen(false);
    setPreselectedCustomizeComplements(undefined);
    setPendingCustomizeWeightKg(undefined);
    setPizzaInitialProduct(null);
    setPizzaModalCategory(null);
    toast.success(editingItem ? 'Item atualizado!' : `Adicionado: ${selectedProduct.name}`);
  };

  const handlePizzaStepComplete = (payload: {
    assembledProduct: Product;
    selectedFlavorComplements: SelectedComplement[];
    basePrice: number;
    mode: 'customize' | 'direct';
    quantity?: number;
    selectedNotes?: string[];
    otherNotes?: string;
    selectedComplements?: SelectedComplement[];
  }) => {
    setPizzaModalCategory(null);
    setPizzaInitialProduct(null);

    if (payload.mode === 'direct' && currentOrder) {
      const qty = payload.quantity ?? 1;
      const comps = payload.selectedComplements ?? payload.selectedFlavorComplements;
      const notes = payload.selectedNotes ?? [];
      const extraNotes = payload.otherNotes ?? '';
      const compsTotal = comps.reduce((acc, c) => acc + c.price * c.quantity, 0);
      const unitPrice = payload.assembledProduct.price + compsTotal;
      const itemSubtotal = unitPrice * qty;
      const notesParts = [...notes];
      if (extraNotes) notesParts.push(extraNotes);

      const newItem: OrderItem = {
        id: crypto.randomUUID(),
        productId: payload.assembledProduct.id,
        name: payload.assembledProduct.name,
        price: payload.assembledProduct.price,
        quantity: qty,
        selectedNotes: notes,
        otherNotes: extraNotes,
        selectedComplements: comps,
        notes: notesParts.join(' | '),
        subtotal: itemSubtotal,
        addedBy: user?.id,
        addedByName: user?.name || user?.email?.split('@')[0] || undefined,
        printed: false,
      };
      const updatedItems = [...items, newItem];
      const updatedTotal = updatedItems.reduce((s, i) => s + i.subtotal, 0);
      const updatedOrder: Order = {
        ...currentOrder,
        items: updatedItems,
        total: updatedTotal,
        isLocked: false,
      };
      setIsLocked(false);
      setCurrentOrder(updatedOrder);
      onSaveOrder(updatedOrder);
      setSelectedMobileProduct(null);
      setSelectedMobileItemId(newItem.id);
      toast.success(`Adicionado: ${payload.assembledProduct.name}`);
      return;
    }

    setSelectedProduct(payload.assembledProduct);
    setEditingItem(null);
    setPreselectedCustomizeComplements(payload.selectedFlavorComplements);
    setCustomizeOpen(true);
  };

  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);

  const doRemoveItem = (id: string, reason?: string, authorizedByPassword = false) => {
    const removed = items.find(i => i.id === id);
    if (currentOrder?.id) allowItemRemoval(String(currentOrder.id), id);
    const updatedItems = items.filter(i => i.id !== id);
    const updatedTotal = updatedItems.reduce((s, i) => s + i.subtotal, 0);
    const updatedOrder: Order = { ...currentOrder, items: updatedItems, total: updatedTotal };
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    if (removed) {
      logAudit({
        action: removed.printed ? 'remove_printed_item' : 'item_deleted',
        entityType: 'order',
        entityId: currentOrder?.id,
        details: {
          order_id: currentOrder?.id,
          mesa: currentOrder?.tableNumber ?? tableNumber ?? null,
          tipo_pedido: currentOrder?.orderType,
          item_id: removed.id,
          item: removed.name,
          quantity: removed.quantity,
          valor_unitario: removed.price,
          subtotal: removed.subtotal,
          impresso: Boolean(removed.printed),
          motivo: reason || 'Não informado',
          autorizado_por_senha_mestra: authorizedByPassword,
          executado_por: user?.name || user?.email,
        },
      });
    }
    toast.success(removed ? `Item "${removed.name}" removido do pedido.` : 'Item removido.');
  };

  const handleRemoveItem = (id: string) => {
    const item = items.find(i => i.id === id);
    if (!item) return;
    const paidStatus = paidItemsMap[id];
    if (paidStatus && paidStatus.paidQty > 0) {
      toast.error('Este item já possui pagamento registrado. Estorne o pagamento parcial em PAGAMENTO antes de removê-lo.');
      return;
    }
    if (!requiresMasterPasswordForDeletion([item])) {
      doRemoveItem(id, UNSENT_DELETION_REASON);
      return;
    }
    setPendingRemoveId(id);
  };

  const handleSelectCustomer = (cust: any) => {
    const updatedOrder: Order = {
      ...currentOrder,
      customerId: cust.id,
      customerName: cust.name,
      customerPhone: cust.phone,
      customerAddress: cust.address,
    };
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    setCustomerModalOpen(false);
    toast.success(`Cliente ${cust.name} vinculado!`);
  };

  // Handlers for Print Menu (Anexo 1)
  const handlePrintAccount = () => {
    if (onPrintBill) {
      onPrintBill(currentOrder);
    } else if (onPrintOrder) {
      onPrintBill ? onPrintBill(currentOrder) : onPrintOrder(currentOrder, 'reprint');
    }
    toast.success('Imprimindo Conta do Cliente...');
    setPrintMenuOpen(false);
  };

  const handlePrintAccountAndLock = () => {
    setIsLocked(true);
    if (currentOrder) {
      const updatedOrder: Order = { ...currentOrder, isLocked: true };
      setCurrentOrder(updatedOrder);
      onSaveOrder(updatedOrder);
      if (onPrintBill) {
        onPrintBill(updatedOrder);
      } else if (onPrintOrder) {
        onPrintOrder(updatedOrder, 'reprint');
      }
    }
    toast.success('Conta impressa e pedido bloqueado!');
    setPrintMenuOpen(false);
  };

  const handlePrintKitchenNew = async () => {
    if (usesDurableOrderOutbox(user?.tenantSlug)) {
      setPrintMenuOpen(false);
      await handleEnviarOrder();
      return;
    }
    const unprintedItems = items.filter(i => !i.printed);
    if (unprintedItems.length === 0) {
      toast.info('Não há itens novos para imprimir na Cozinha.');
      setPrintMenuOpen(false);
      return;
    }
    const updatedItems = items.map(i => ({ ...i, printed: true }));
    const updatedOrder: Order = { ...currentOrder, items: updatedItems };
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    if (onPrintOrder) onPrintOrder({ ...updatedOrder, items: unprintedItems }, 'new');
    toast.success(`${unprintedItems.length} item(ns) novo(s) impresso(s) na cozinha!`);
    setPrintMenuOpen(false);
  };

  const handleReprintKitchen = () => {
    setPrintMenuOpen(false);
    setReprintSelectedIds(items.map(i => i.id));
    setReprintModalOpen(true);
  };

  const handleChangeOrderType = (newType: OrderType) => {
    const updatedOrder: Order = { ...currentOrder, orderType: newType };
    setCurrentOrder(updatedOrder);
    onSaveOrder(updatedOrder);
    setChangeTypeOpen(false);
    setMoreOptionsOpen(false);
    toast.success(`Tipo de pedido alterado para: ${newType.toUpperCase()}`);
  };

  // Mesas livres para mover o pedido (mesma regra da tela de Mesas), excluindo a mesa atual.
  const freeTablesForMove = useMemo(() => {
    const activeMesaTableNumbers = new Set(
      storeOrders
        .filter(o => o.orderType === 'mesa' && o.status !== 'finalizado' && o.status !== 'cancelado')
        .map(o => Number(o.tableNumber))
    );
    return tables
      .filter(t => t.number !== Number(currentOrder?.tableNumber))
      .filter(t => {
        if (activeMesaTableNumbers.has(t.number)) return false;
        if (t.status !== 'occupied') return true;
        const linked = t.orderId ? storeOrders.find(o => o.id === t.orderId) : undefined;
        return !linked || linked.status === 'finalizado' || linked.status === 'cancelado';
      })
      .sort((a, b) => a.number - b.number);
  }, [tables, storeOrders, currentOrder?.tableNumber]);

  const handleMoveToTable = async (toTableNum: number) => {
    if (!currentOrder) return;
    const fromNum = currentOrder.tableNumber ? Number(currentOrder.tableNumber) : null;
    const updatedOrder: Order = { ...currentOrder, orderType: 'mesa', tableNumber: toTableNum };
    setCurrentOrder(updatedOrder);
    try {
      // Troca de mesa numa única operação no banco: nenhum outro aparelho vê a mesa "solta" no meio.
      await moveOrderTable(updatedOrder.id, toTableNum);
      setCurrentOrder(updatedOrder);
      onSaveOrder(updatedOrder);
    } catch (err) {
      if (isTableOccupiedError(err)) {
        // Mesa de destino já tem pedido: nunca sobrescrever.
        setMoveError(tableMoveErrorMessage(err));
        return;
      }
      // Pedido ainda não gravado: grava com a nova mesa e ocupa.
      console.warn('[ConsumerOrderModal] Mudança direta de mesa falhou, gravando pedido:', err);
      setCurrentOrder(updatedOrder);
      onSaveOrder(updatedOrder);
      try {
        if (fromNum && fromNum !== toTableNum) await freeTable(fromNum, updatedOrder.id);
        await occupyTable(toTableNum, updatedOrder.id);
      } catch (e2) {
        console.error('[ConsumerOrderModal] Falha ao mover mesa:', e2);
      }
    }
    setMoveError(null);
    setTablePickerOpen(false);
    setChangeTypeOpen(false);
    setMoreOptionsOpen(false);
  };

  const executeDeleteOrder = async (reason?: string, authorizedByPassword = false) => {
    const mesaNum = currentOrder?.tableNumber || tableNumber;
    const orderId = currentOrder?.id;

    if (orderId) {
      allowOrderDelete(orderId);
      await logAudit({
        action: 'order_deleted',
        entityType: 'order',
        entityId: orderId,
        details: {
          order_id: orderId,
          mesa: mesaNum ?? null,
          tipo_pedido: currentOrder?.orderType,
          total: totalAmount,
          quantidade_itens: items.length,
          itens: items.map(i => ({
            nome: i.name,
            qtd: i.quantity,
            valor: i.subtotal,
            impresso: Boolean(i.printed),
          })),
          pagamentos_parciais: currentOrder?.paymentSplits?.length || 0,
          motivo: reason || 'Não informado',
          autorizado_por_senha_mestra: authorizedByPassword,
          executado_por: user?.name || user?.email,
        },
      });
      if (onDeleteOrder) {
        await onDeleteOrder(orderId, mesaNum);
      } else if (onDiscardEmptyOrder) {
        await onDiscardEmptyOrder(orderId, mesaNum);
      }
      try {
        await supabase.from('orders').delete().eq('id', orderId);
      } catch (dbErr) {
        console.error('[deleteOrder] DB delete error:', dbErr);
      }
    }

    if (mesaNum) {
      const numMesa = Number(mesaNum);
      if (freeTable) {
        await freeTable(numMesa, orderId);
      }
    }

    toast.success(`Pedido ${mesaNum ? `da Mesa ${mesaNum}` : ''} excluído com sucesso!`);
    setDeleteConfirmOpen(false);
    setMoreOptionsOpen(false);
    onClose();
  };

  const formattedDate = useMemo(() => {
    if (!currentOrder?.createdAt) return format(new Date(), "dd-MM 'às' HH:mm");
    try {
      const d = new Date(currentOrder.createdAt);
      if (isNaN(d.getTime())) return format(new Date(), "dd-MM 'às' HH:mm");
      return format(d, "dd-MM 'às' HH:mm");
    } catch {
      return format(new Date(), "dd-MM 'às' HH:mm");
    }
  }, [currentOrder?.createdAt]);

  const displayMesaNum = currentOrder?.tableNumber || tableNumber || 1;
  const shortOrderId = currentOrder?.id ? currentOrder.id.slice(0, 4) : '0000';

  if (!open || !currentOrder) return null;

  if (isMobile) {
    const customerObj = currentOrder.customerId ? customers.find(c => c.id === currentOrder.customerId) : null;
    const custName = customerObj?.name || currentOrder.customerName || '';
    const custPhone = customerObj?.phone || currentOrder.customerPhone || '';
    const activeCatObj = categories.find(c => c.id === selectedCategory);
    const activeCatName = activeCatObj?.name || 'Todas Categorias';
    const isPizzaCatSelected = Boolean(activeCatObj && isPizzaOrCalzoneCategory(activeCatObj));

    const normalizeSearch = (s: string) =>
      (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const mobileQ = normalizeSearch(mobileSearchQuery);

    // Com busca ativa, procura em todas as categorias (nome, código e descrição)
    const categoryProducts = selectedCategory && !mobileQ
      ? activeProducts.filter(p => p.categoryId === selectedCategory)
      : activeProducts;

    const filteredCategoryProducts = mobileQ
      ? categoryProducts.filter(p =>
          normalizeSearch(p.name).includes(mobileQ) ||
          normalizeSearch(p.searchCode || '').includes(mobileQ) ||
          normalizeSearch(p.description || '').includes(mobileQ)
        )
      : categoryProducts;

    return (
      <>
        <div className="fixed inset-0 z-[80] bg-[#faf8f5] flex flex-col h-full overflow-hidden font-sans">
          
          {/* Mobile Step 1: Categories Selector (Attachment 3) */}
          {mobileStep === 'categories' && (
            <div className="flex-1 flex flex-col h-full bg-[#faf8f5] overflow-hidden">
              {/* Blue Header */}
              <div className="bg-[#0099ff] text-white px-4 py-3 flex justify-between items-center shadow-sm shrink-0">
                <span className="text-lg font-black tracking-tight">{currentOrder?.orderType === 'balcao' ? 'Novo Pedido - Balcão' : `Novo Pedido - Mesa ${displayMesaNum}`}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setMobileMenuOpen(true)}
                  className="text-white hover:bg-white/10"
                >
                  <Menu className="h-6 w-6" />
                </Button>
              </div>
              {currentOrder?.orderType === 'balcao' && (
                <div className="px-4 pt-3 shrink-0">
                  <Input
                    value={generalNotes}
                    placeholder="Nome do cliente ou observação"
                    onChange={e => {
                      setGeneralNotes(e.target.value);
                      if (currentOrder) {
                        const updated = { ...currentOrder, pickupNotes: e.target.value };
                        setCurrentOrder(updated);
                        onSaveOrder(updated);
                      }
                    }}
                    className="bg-background"
                  />
                </div>
              )}

              {/* Search Bar */}
              <div className="p-3 bg-[#faf8f5] border-b border-[#e8e4dc] flex items-center gap-2 shrink-0">
                <Input
                  placeholder="Buscar em todas categorias por código..."
                  value={mobileSearchQuery}
                  onChange={e => {
                    setMobileSearchQuery(e.target.value);
                    if (e.target.value.trim()) {
                      setSelectedCategory(null);
                      setMobileStep('products');
                    }
                  }}
                  className="bg-white border-[#d8d3c8] text-xs h-9 text-[#3e2b20] placeholder:text-[#8e857b] focus-visible:ring-1 focus-visible:ring-[#0099ff]"
                />
                <Button size="icon" className="bg-[#f4efdf] text-[#4a3b32] hover:bg-[#eae4d2] border border-[#d8d3c8] h-9 w-9 shrink-0">
                  <Search className="h-4 w-4" />
                </Button>
              </div>

              {/* Category Cards Grid */}
              <div className="flex-1 overflow-y-auto p-3">
                <div className="grid grid-cols-2 gap-3">
                  {categories.filter(c => products.some(p => p.categoryId === c.id)).map(cat => (
                    <button
                      key={cat.id}
                      onClick={() => {
                        setSelectedCategory(cat.id);
                        setMobileStep('products');
                      }}
                      className="bg-[#ff9400] hover:bg-[#e08300] active:scale-95 text-white font-black text-sm uppercase py-7 px-3 rounded-lg shadow-md text-center flex items-center justify-center transition-transform tracking-wide"
                    >
                      {cat.name}
                    </button>
                  ))}
                  <button
                    onClick={() => {
                      setSelectedCategory(null);
                      setMobileStep('products');
                    }}
                    className="bg-[#f4efdf] hover:bg-[#eae4d2] active:scale-95 text-[#4a3b32] font-black text-sm uppercase py-7 px-3 rounded-lg shadow-md text-center flex items-center justify-center border border-[#d8d3c8] tracking-wide"
                  >
                    TODOS PRODUTOS
                  </button>
                </div>
              </div>

              {/* Bottom Footer Action Bar - VOLTAR returns to Mesas */}
              <div className="p-3 bg-white border-t border-[#e8e4dc] flex gap-3 shrink-0">
                <Button
                  variant="outline"
                  onClick={() => handleCloseAndSaveOrDiscard(true)}
                  className="flex-1 h-12 text-xs font-black bg-white hover:bg-[#f9f8f5] text-[#4a3b32] border-[#d8d3c8] flex items-center justify-center gap-2 rounded-lg shadow-sm"
                >
                  <ChevronLeft className="h-4 w-4" /> VOLTAR
                </Button>
                <Button
                  onClick={handleRevisar}
                  disabled={items.length === 0}
                  className="flex-1 h-12 text-xs font-black bg-[#0052cc] hover:bg-[#003d99] text-white flex items-center justify-center gap-2 rounded-lg shadow-md active:scale-95 transition-all"
                >
                  <Check className="h-4 w-4" /> REVISAR
                </Button>
              </div>
            </div>
          )}

          {/* Mobile Step 2: Products in Category Selector (Attachment 2 & 3) */}
          {mobileStep === 'products' && (
            <div className="flex-1 flex flex-col h-full bg-[#faf8f5] overflow-hidden">
              {/* Blue Header */}
              <div className="bg-[#0099ff] text-white px-4 py-3 flex justify-between items-center shadow-sm shrink-0">
                <span className="text-lg font-black tracking-tight">{currentOrder?.orderType === 'balcao' ? 'Novo Pedido - Balcão' : `Novo Pedido - Mesa ${displayMesaNum}`}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setMobileMenuOpen(true)}
                  className="text-white hover:bg-white/10"
                >
                  <Menu className="h-6 w-6" />
                </Button>
              </div>

              {/* Search Bar */}
              <div className="p-3 bg-[#faf8f5] border-b border-[#e8e4dc] flex items-center gap-2 shrink-0">
                <Input
                  placeholder="Buscar em todas categorias por código..."
                  value={mobileSearchQuery}
                  autoFocus={!!mobileQ}
                  onChange={e => setMobileSearchQuery(e.target.value)}
                  className="bg-white border-[#d8d3c8] text-xs h-9 text-[#3e2b20] placeholder:text-[#8e857b] focus-visible:ring-1 focus-visible:ring-[#0099ff]"
                />
                <Button size="icon" className="bg-[#f4efdf] text-[#4a3b32] hover:bg-[#eae4d2] border border-[#d8d3c8] h-9 w-9 shrink-0">
                  <Search className="h-4 w-4" />
                </Button>
              </div>

              {pizzaModalCategory && pizzaInitialProduct ? (
                <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                  <PizzaOrderStep
                    category={pizzaModalCategory}
                    products={activeProducts}
                    initialProduct={pizzaInitialProduct}
                    tenantSlug={effectiveTenantSlug}
                    onBack={() => {
                      setPizzaModalCategory(null);
                      setPizzaInitialProduct(null);
                    }}
                    onReview={handleRevisar}
                    reviewItemCount={items.length}
                    onComplete={handlePizzaStepComplete}
                  />
                </div>
              ) : (
                <>
                  {/* Category Title */}
                  <div className="px-4 pt-3 pb-1 text-xs font-black text-[#554a42] uppercase tracking-wider">
                    {mobileQ ? `Resultados para "${mobileSearchQuery.trim()}" (${filteredCategoryProducts.length})` : activeCatName}
                  </div>

                  {/* Product Cards Grid */}
                  <div className="flex-1 overflow-y-auto p-3">
                    <div className="grid grid-cols-2 gap-3">
                      {filteredCategoryProducts.map(prod => {
                        const catObj = categories.find(c => c.id === prod.categoryId);
                        const catName = catObj?.name || 'GERAL';
                        const isSelected = selectedMobileProduct?.id === prod.id;
                        const outOfStock = isProductOutOfStock(prod);
                        const displayPrice = isPizzaOrCalzoneCategory(catObj)
                          ? `a partir de R$ ${fmt(getMinimumProductPrice(prod, catObj))}`
                          : `R$ ${fmt(prod.price)}${isWeightedProduct(prod) ? '/kg' : ''}`;

                        return (
                          <button
                            key={prod.id}
                            type="button"
                            disabled={outOfStock}
                            onClick={() => handleAddDirect(prod)}
                            className={`font-bold p-3 rounded-lg shadow-md text-left flex flex-col justify-between h-28 relative transition-transform ${
                              outOfStock
                                ? 'bg-muted text-muted-foreground border border-border opacity-65 cursor-not-allowed'
                                : `bg-[#d926b5] hover:bg-[#c01da0] active:scale-95 text-white ${
                                    isSelected ? 'border-2 border-black ring-2 ring-black/20' : 'border border-transparent'
                                  }`
                            }`}
                          >
                            <span className={`text-sm sm:text-base font-extrabold leading-tight line-clamp-3 ${outOfStock ? 'text-muted-foreground' : 'drop-shadow-xs text-white'}`}>
                              {prod.name}
                            </span>
                            <div className="flex justify-between items-end w-full pt-1 gap-1">
                              <span className={`text-xs sm:text-sm font-black ${outOfStock ? 'text-muted-foreground' : 'drop-shadow-xs text-white'}`}>{displayPrice}</span>
                              {outOfStock ? (
                                <span className="bg-destructive text-destructive-foreground text-[10px] font-black px-2 py-0.5 rounded-md uppercase shrink-0 shadow-xs tracking-wider">
                                  Sem estoque
                                </span>
                              ) : (
                                <span className="bg-[#00b050] text-white text-[10px] font-black px-2 py-0.5 rounded-md uppercase max-w-[55%] truncate shadow-xs tracking-wider">
                                  {catName}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Bottom Quantity Control Panel matching Image 3 */}
                  {footerItem || selectedMobileProduct ? (
                    <div className="bg-[#00b050] text-white p-3 rounded-t-xl shadow-2xl border-t border-[#00c85b] font-sans space-y-3 shrink-0 animate-in slide-in-from-bottom duration-200">
                      {/* Green Header Strip */}
                      <div className="flex justify-between items-center text-sm font-extrabold px-1">
                        <div className="flex items-center gap-1.5 truncate">
                          <Check className="h-4 w-4 shrink-0 text-white" />
                          <span className="truncate">
                            {footerItem
                              ? footerItem.weight
                                ? `${footerItem.name} · R$ ${fmt(footerItem.subtotal)}`
                                : `${footerItem.name} R$ ${fmt(itemUnitPrice(footerItem))}`
                              : `${selectedMobileProduct.name} R$ ${fmt(selectedMobileProduct.price)}`}
                          </span>
                        </div>
                        <span className="bg-[#0099ff] text-white text-xs font-black px-2.5 py-1 rounded-md shadow-xs shrink-0">
                          {footerItem?.weight
                            ? formatWeightShort(footerItem.weight)
                            : `x${footerItem ? footerItem.quantity : items.find(i => i.productId === selectedMobileProduct.id)?.quantity || 1}`}
                        </span>
                      </div>

                      {/* Quantity Controls Row */}
                      <div className="grid grid-cols-4 gap-2">
                        {footerItem?.weight ? (
                          <button
                            type="button"
                            onClick={() => {
                              const catalogProd = products.find(p => p.id === footerItem.productId) || {
                                id: footerItem.productId,
                                name: footerItem.name,
                                price: footerItem.price,
                                categoryId: '',
                                type: 'weight' as const,
                                unit: 'kg',
                                stock: 999,
                                loyaltyEligible: false,
                                controlStock: false,
                              };
                              setWeightModalState({ product: catalogProd, editingItem: footerItem, openCustomizeAfter: false });
                            }}
                            className="col-span-2 bg-white hover:bg-slate-100 text-[#3e2b20] font-black h-11 rounded-lg shadow flex items-center justify-center text-sm active:scale-95 border border-[#e0dcd3]"
                          >
                            Alterar peso
                          </button>
                        ) : (
                          <>
                            <button
                              onClick={() => footerItem ? handleFooterItemQuantity(1) : handleAddDirect(selectedMobileProduct)}
                              aria-label="Adicionar uma unidade"
                              className="bg-white hover:bg-slate-100 text-[#3e2b20] font-black h-11 rounded-lg shadow flex items-center justify-center text-base active:scale-95 border border-[#e0dcd3]"
                            >
                              + 1
                            </button>
                            <button
                              onClick={() => footerItem ? handleFooterItemQuantity(-1) : handleDecrementDirect(selectedMobileProduct)}
                              aria-label="Remover uma unidade"
                              className="bg-white hover:bg-slate-100 text-[#3e2b20] font-black h-11 rounded-lg shadow flex items-center justify-center text-base active:scale-95 border border-[#e0dcd3]"
                            >
                              - 1
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => footerItem ? handleFooterItemRemove() : handleRemoveDirect(selectedMobileProduct)}
                          aria-label="Excluir item"
                          className="bg-white hover:bg-slate-100 text-red-600 font-black h-11 rounded-lg shadow flex items-center justify-center text-base active:scale-95 border border-[#e0dcd3]"
                        >
                          <Trash2 className="h-5 w-5" />
                        </button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => footerItem ? handleEditItemCustomization(footerItem) : handleCustomizeSelectedMobileProduct()}
                          aria-label="Selecionar observações e adicionais"
                          title="Selecionar observações e adicionais"
                          className="w-full bg-white hover:bg-slate-100 text-[#3e2b20] font-black h-11 rounded-lg shadow flex items-center justify-center text-base active:scale-95 border border-[#e0dcd3]"
                        >
                          <ListChecks className="h-6 w-6" strokeWidth={3} />
                        </Button>
                      </div>

                      {/* Control Action Buttons */}
                      <div className="flex gap-2 pt-1">
                        <Button
                          variant="outline"
                          onClick={() => {
                            setSelectedMobileProduct(null);
                            setSelectedMobileItemId(null);
                            setMobileStep('categories');
                          }}
                          className="flex-1 h-11 text-xs font-black bg-white hover:bg-slate-100 text-[#4a3b32] border border-[#e0dcd3] flex items-center justify-center gap-2 rounded-lg shadow-sm"
                        >
                          <ChevronLeft className="h-4 w-4" /> VOLTAR
                        </Button>
                        <Button
                          onClick={handleRevisar}
                          disabled={items.length === 0}
                          className="flex-1 h-11 text-xs font-black bg-[#ffc107] hover:bg-[#e0a800] text-[#1a1a1a] border border-[#e0a800] flex items-center justify-center gap-2 rounded-lg shadow-md active:scale-95 transition-all"
                        >
                          <Check className="h-4 w-4 text-[#1a1a1a]" /> REVISAR
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-white border-t border-[#e8e4dc] flex gap-3 shrink-0">
                      <Button
                        variant="outline"
                        onClick={() => setMobileStep('categories')}
                        className="flex-1 h-12 text-xs font-black bg-white hover:bg-[#f9f8f5] text-[#4a3b32] border-[#d8d3c8] flex items-center justify-center gap-2 rounded-lg shadow-sm"
                      >
                        <ChevronLeft className="h-4 w-4" /> VOLTAR
                      </Button>
                      <Button
                        onClick={handleRevisar}
                        disabled={items.length === 0}
                        className="flex-1 h-12 text-xs font-black bg-[#0052cc] hover:bg-[#003d99] text-white flex items-center justify-center gap-2 rounded-lg shadow-md active:scale-95 transition-all"
                      >
                        <Check className="h-4 w-4" /> REVISAR
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Mobile Step 3: Order Review (Attachment 4) */}
          {mobileStep === 'review' && (
            <div className="flex-1 flex flex-col h-full bg-[#faf8f5] overflow-hidden">
              {/* Blue Header */}
              <div className="bg-[#0099ff] text-white px-4 py-3 flex justify-between items-center shadow-sm shrink-0">
                <span className="text-lg font-black tracking-tight">{currentOrder?.orderType === 'balcao' ? 'Balcão' : `Mesa ${displayMesaNum}`}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setMobileMenuOpen(true)}
                  className="text-white hover:bg-white/10"
                >
                  <Menu className="h-6 w-6" />
                </Button>
              </div>

              {/* Info Block */}
              <div className="p-3 bg-white border-b border-[#e8e4dc] space-y-1 text-xs text-[#4a3b32] shrink-0">
                <div>Cliente: <span className="font-bold">{custName ? `${custName} (${custPhone})` : 'Não informado'}</span></div>
                <div className="space-y-1">
                  <label htmlFor="mobile-order-notes" className="block">Observações do pedido:</label>
                  <Textarea
                    id="mobile-order-notes"
                    rows={2}
                    placeholder="Ex: sem cebola, servir junto..."
                    value={generalNotes}
                    onChange={e => {
                      setGeneralNotes(e.target.value);
                      if (currentOrder) {
                        const updated = { ...currentOrder, pickupNotes: e.target.value };
                        setCurrentOrder(updated);
                        onSaveOrder(updated);
                      }
                    }}
                    className="min-h-[56px] text-xs bg-background border-input text-foreground"
                  />
                </div>
                <div>Qtd. Pessoas: <span className="font-bold">1</span></div>
              </div>

              {/* Items Section Header */}
              <div className="px-4 py-2 text-xs font-bold text-[#554a42] uppercase tracking-wider border-b border-[#e8e4dc] shrink-0">
                Itens ({items.length})
              </div>

              {/* Items List */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {items.length === 0 ? (
                  <div className="py-12 text-center text-xs text-muted-foreground italic">
                    Nenhum item adicionado ao pedido.
                  </div>
                ) : (
                  items.map(item => {
                    const paidStatus = paidItemsMap[item.id];
                    const isPaid = Boolean(paidStatus?.isFullyPaid);
                    const isPartialPaid = Boolean(paidStatus?.isPartiallyPaid);
                    return (
                    <div key={item.id} className={`${isPaid ? 'bg-muted/40 opacity-75' : 'bg-white'} border border-[#e8e4dc] p-2.5 rounded-lg shadow-xs flex justify-between items-start gap-2 text-xs`}>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[#3e2b20] flex flex-wrap items-center gap-1.5">
                          <span className={isPaid ? 'line-through text-muted-foreground' : ''}>{item.name}</span>
                          {isPaid && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] bg-emerald-500/15 text-emerald-700 border border-emerald-500/30 px-1 py-0.2 rounded font-bold">
                              <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600" /> Pago
                            </span>
                          )}
                          {isPartialPaid && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] bg-amber-500/15 text-amber-700 border border-amber-500/30 px-1 py-0.2 rounded font-bold">
                              {paidStatus.paidQty}/{paidStatus.totalQty} pago
                            </span>
                          )}
                          {offlineFirstEnabled && pendingPrintItemIds.includes(item.id) ? (
                            <span
                              title="Na fila de espera para impressão — será enviado automaticamente ao reconectar"
                              className="inline-flex items-center gap-0.5 text-[9px] bg-sky-500/15 text-sky-700 border border-sky-500/30 px-1 py-0.2 rounded font-bold"
                            >
                              <Clock className="h-2.5 w-2.5 text-sky-600" /> Na fila
                            </span>
                          ) : item.printed ? (
                            <span className="inline-flex items-center gap-0.5 text-[9px] bg-emerald-500/15 text-emerald-700 border border-emerald-500/30 px-1 py-0.2 rounded font-bold">
                              <Printer className="h-2.5 w-2.5 text-emerald-600" /> Impresso
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-[9px] bg-amber-500/15 text-amber-700 border border-amber-500/30 px-1 py-0.2 rounded font-bold">
                              Novo
                            </span>
                          )}
                        </div>
                        <div className={`text-[11px] text-muted-foreground ${isPaid ? 'line-through' : ''}`}>
                          {item.weight
                            ? `${formatWeightKg(item.weight)} × R$ ${fmt(item.price)}/kg`
                            : `${item.quantity}x R$ ${fmt(item.price)}`}
                        </div>
                        <OrderItemDetails item={item} compact />
                        {item.addedByName?.trim() && (
                          <div className="mt-0.5 text-[10px] text-muted-foreground/80">
                            Por {item.addedByName.trim()}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`font-extrabold ${isPaid ? 'line-through text-muted-foreground' : 'text-[#3e2b20]'}`}>R$ {fmt(item.subtotal)}</span>
                        <button onClick={() => handleRemoveItem(item.id)} className="text-destructive p-1" title="Excluir item (Senha Mestra)">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    );
                  })
                )}

                {/* Yellow Summary Box matching Anexo 4 */}
                <div className="bg-[#fff3d6] border border-[#ffe099] p-3 rounded-lg text-xs font-mono font-bold text-[#553a00] space-y-1 mt-4 shadow-sm">
                  <div className="flex justify-between">
                    <span>(+) Subtotal</span>
                    <span>R$ {fmt(totalAmount)}</span>
                  </div>
                  {serviceFeeAmount > 0 && (
                    <div className="flex justify-between">
                      <span>(+) Serviço ({serviceFeePct}%)</span>
                      <span>R$ {fmt(serviceFeeAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm border-t border-[#ffe099] pt-1 mt-1">
                    <span>(=) Total</span>
                    <span>R$ {fmt(totalWithFee)}</span>
                  </div>
                  {totalPaid > 0 && (
                    <>
                      <div className="flex justify-between text-emerald-700">
                        <span>(-) Já Pago</span>
                        <span>- R$ {fmt(totalPaid)}</span>
                      </div>
                      <div className="flex justify-between text-sm border-t border-[#ffe099] pt-1 mt-1 text-[#3a2500]">
                        <span>(=) Falta Pagar</span>
                        <span>R$ {fmt(remainingToPay)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {(printNotice || lastSyncError) && (
                <div role="status" className="mx-2 mb-1 rounded-md border border-border bg-muted p-2 text-[11px] font-semibold leading-snug text-foreground shrink-0">
                  {printNotice || lastSyncError}
                </div>
              )}

              {/* Bottom Footer Action Bar matching Anexo 2 */}
              <div className={`p-2 bg-white border-t border-[#e8e4dc] grid ${canReceivePayment && !isBalcao ? 'grid-cols-5' : 'grid-cols-4'} gap-1.5 shrink-0`}>
                {/* White Voltar Button -> Returns to categories */}
                <Button
                  variant="outline"
                  onClick={() => setMobileStep('categories')}
                  className="h-12 text-[10px] font-black bg-white hover:bg-[#f9f8f5] text-[#4a3b32] border-[#d8d3c8] flex flex-col items-center justify-center p-1 rounded-lg shadow-sm"
                >
                  <ChevronLeft className="h-4 w-4 mb-0.5" /> VOLTAR
                </Button>
                {/* Green Fechar Button -> becomes REABRIR when the table is locked */}
                {isBalcao ? (
                  <Button
                    onClick={() => setCheckoutOpen(true)}
                    disabled={items.length === 0 || totalAmount <= 0}
                    className="h-12 text-[10px] font-black bg-[#800080] hover:bg-[#6a006a] text-white flex flex-col items-center justify-center p-1 rounded-lg shadow-sm"
                  >
                    <CreditCard className="h-4 w-4 mb-0.5" /> COBRAR
                  </Button>
                ) : isLocked ? (
                  <Button
                    onClick={handleReabrirOrder}
                    className="h-12 text-[10px] font-black text-white flex flex-col items-center justify-center p-1 rounded-lg shadow-sm transition-all bg-[#00b050] hover:bg-[#009544] cursor-pointer"
                    title="Reabrir mesa para novos lançamentos"
                  >
                    <RefreshCw className="h-4 w-4 mb-0.5" /> REABRIR
                  </Button>
                ) : (
                  <Button
                    onClick={() => {
                      if (hasUnsentItems) {
                        toast.warning('Envie o pedido para a cozinha antes de fechar a mesa!');
                        return;
                      }
                      handleFecharOrder();
                    }}
                    disabled={hasUnsentItems}
                    className={`h-12 text-[10px] font-black text-white flex flex-col items-center justify-center p-1 rounded-lg shadow-sm transition-all ${
                      hasUnsentItems
                        ? 'bg-slate-300 dark:bg-slate-700 text-slate-500 opacity-60 cursor-not-allowed border border-slate-300'
                        : 'bg-[#00b050] hover:bg-[#009544] cursor-pointer'
                    }`}
                    title={hasUnsentItems ? 'Envie o pedido para habilitar o fechamento' : 'Fechar e bloquear mesa'}
                  >
                    <Lock className="h-4 w-4 mb-0.5" /> FECHAR
                  </Button>
                )}
                {/* Orange Enviar Button -> stays ENVIAR regardless of lock state */}
                <Button
                  onClick={handleEnviarOrder}
                  disabled={sendingOrder || !hasNewUnsentItems}
                  className={`h-12 text-[10px] font-black text-white flex flex-col items-center justify-center p-1 rounded-lg shadow-sm transition-all ${
                    sendingOrder || !hasNewUnsentItems
                      ? 'bg-slate-300 dark:bg-slate-700 text-slate-500 opacity-60 cursor-not-allowed border border-slate-300'
                      : 'bg-[#ff9400] hover:bg-[#e08300] cursor-pointer'
                  }`}
                  title={!hasNewUnsentItems ? 'Lance um novo item para habilitar o envio' : 'Enviar pedido'}
                >
                  <Send className="h-4 w-4 mb-0.5" /> ENVIAR
                </Button>

                {/* Purple Pagar Button -> Shown ONLY to Admin users */}
                {canReceivePayment && !isBalcao && (
                  <Button
                    onClick={() => {
                      if (items.length === 0 || totalAmount <= 0) {
                        toast.error('Adicione produtos ao pedido antes de efetuar o pagamento.');
                        return;
                      }
                      setCheckoutOpen(true);
                    }}
                    className="h-12 text-[10px] font-black bg-[#800080] hover:bg-[#6a006a] text-white flex flex-col items-center justify-center p-1 rounded-lg shadow-sm"
                  >
                    <CreditCard className="h-4 w-4 mb-0.5" /> PAGAR
                  </Button>
                )}
                {/* Blue Novo Button -> Returns to categories (disabled when table is locked) */}
                <Button
                  onClick={() => {
                    if (isLocked) {
                      toast.error('Mesa fechada. Clique em REABRIR para lançar novos itens.');
                      return;
                    }
                    setMobileStep('categories');
                  }}
                  disabled={isLocked}
                  className={`h-12 text-[10px] font-black text-white flex flex-col items-center justify-center p-1 rounded-lg shadow-sm transition-all ${
                    isLocked
                      ? 'bg-slate-300 dark:bg-slate-700 text-slate-500 opacity-60 cursor-not-allowed border border-slate-300'
                      : 'bg-[#0099ff] hover:bg-[#0080df] cursor-pointer'
                  }`}
                  title={isLocked ? 'Reabra a mesa para lançar novos itens' : 'Adicionar novos produtos'}
                >
                  <Plus className="h-4 w-4 mb-0.5" /> NOVO
                </Button>
              </div>
            </div>
          )}

          {/* Embedded Modals / Submenus */}
          {checkoutOpen && (
            <CheckoutModal
              open={checkoutOpen}
              onClose={() => setCheckoutOpen(false)}
              order={currentOrder}
              onSplitsChange={(nextSplits: PaymentSplit[]) => {
                setCurrentOrder(prev => prev ? { ...prev, paymentSplits: nextSplits.length > 0 ? nextSplits : undefined } : prev);
              }}
              onComplete={() => {
                setCheckoutOpen(false);
                onClose();
              }}
            />
          )}

          {/* Hamburger Menu Dialog (Requirement 3: Funções Básicas + Módulo Bluetooth) */}
          <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <DialogContent className="bg-card text-card-foreground border-border max-w-md p-4 font-sans shadow-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader className="border-b border-border pb-2">
                <DialogTitle className="text-base font-bold flex items-center gap-2 text-foreground">
                  <Menu className="h-5 w-5 text-primary" /> Menu do Pedido - {currentOrder?.orderType === 'balcao' ? 'Balcão' : `Mesa ${displayMesaNum}`}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Comanda #{shortOrderId} ({currentOrder.orderType.toUpperCase()})
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2 text-xs">
                {/* SEÇÃO 1: OPÇÕES E FUNÇÕES BÁSICAS */}
                <div className="space-y-2">
                  <span className="font-extrabold uppercase tracking-wider text-[11px] text-muted-foreground block border-b border-border pb-1">
                    Opções & Funções Básicas
                  </span>

                  {/* Vincular Cliente */}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setCustomerModalOpen(true);
                    }}
                    className="w-full flex items-center justify-between p-2.5 rounded-md bg-muted/40 hover:bg-muted text-foreground transition-colors font-semibold"
                  >
                    <div className="flex items-center gap-2">
                      <User className="h-4 w-4 text-primary" />
                      <span>{custName ? `Cliente: ${custName}` : 'Vincular Cliente'}</span>
                    </div>
                    <span className="text-[10px] text-muted-foreground font-bold">Alterar</span>
                  </button>

                  {/* Observações do Pedido */}
                  <div className="space-y-1 pt-1">
                    <label className="text-[11px] font-semibold text-muted-foreground">Observações Gerais do Pedido</label>
                    <Textarea rows={3}
                      placeholder="Ex: Sem gelo, mesa externa..."
                      value={generalNotes}
                      onChange={e => {
                        setGeneralNotes(e.target.value);
                        if (currentOrder) {
                          const updated = { ...currentOrder, pickupNotes: e.target.value };
                          setCurrentOrder(updated);
                          onSaveOrder(updated);
                        }
                      }}
                      className="bg-background border-input text-xs text-foreground min-h-[64px]"
                    />
                  </div>

                  {/* Bloquear / Desbloquear Pedido */}
                  {!isBalcao && <div className="flex items-center justify-between p-2.5 rounded-md bg-muted/40 text-foreground pt-2">
                    <div className="flex items-center gap-2 font-semibold">
                      <Lock className="h-4 w-4 text-amber-500" />
                      <span>Bloquear Pedido</span>
                    </div>
                    <Switch
                      checked={isLocked}
                      onCheckedChange={(checked) => {
                        if (checked) { handleFecharOrder({ stayOpen: true }); return; }
                        setIsLocked(checked);
                        if (currentOrder) {
                          const updated: Order = { ...currentOrder, isLocked: checked, status: checked ? 'segurado' : 'aberto', heldAt: checked ? (currentOrder.heldAt || new Date().toISOString()) : undefined };
                          setCurrentOrder(updated);
                          onSaveOrder(updated);
                          toast.info(checked ? 'Pedido bloqueado' : 'Pedido desbloqueado');
                        }
                      }}
                    />
                  </div>}

                  {/* Trocar Tipo de Pedido / Mesa */}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setChangeTypeOpen(true);
                    }}
                    className="w-full flex items-center gap-2 p-2.5 rounded-md bg-muted/40 hover:bg-muted text-foreground transition-colors font-semibold"
                  >
                    <RefreshCw className="h-4 w-4 text-primary" />
                    <span>Trocar Tipo de Pedido / Mesa</span>
                  </button>

                  {currentOrder?.orderType === 'mesa' && (currentOrder?.items.length || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => { setMobileMenuOpen(false); setTransferItemsOpen(true); }}
                      className="w-full flex items-center gap-2 p-2.5 rounded-md bg-muted/40 hover:bg-muted text-foreground transition-colors font-semibold"
                    >
                      <RefreshCw className="h-4 w-4 text-primary" />
                      <span>Transferir itens para outra mesa</span>
                    </button>
                  )}

                  {/* Excluir Pedido (Sempre protegido por Senha Mestra) */}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setDeleteConfirmOpen(true);
                    }}
                    className="w-full flex items-center gap-2 p-2.5 rounded-md bg-destructive/10 hover:bg-destructive/20 text-destructive transition-colors font-bold"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Descartar / Excluir Pedido</span>
                  </button>
                </div>

                {/* SEÇÃO 2: IMPRESSORA BLUETOOTH (LOCAL) */}
                <BluetoothPrinterSection />
              </div>

              <DialogFooter className="pt-2 border-t border-border">
                <Button
                  variant="outline"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full text-xs font-bold h-9"
                >
                  Fechar Menu
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <WeightModal
          open={Boolean(weightModalState)}
          onClose={() => setWeightModalState(null)}
          productName={weightModalState?.product.name || ''}
          pricePerKg={weightModalState?.editingItem?.price ?? weightModalState?.product.price ?? 0}
          initialWeightKg={weightModalState?.editingItem?.weight}
          allowCustomize={!weightModalState?.openCustomizeAfter}
          onConfirm={handleConfirmWeight}
        />

        <ConsumerItemCustomizeModal
          open={customizeOpen}
          onClose={() => {
            setCustomizeOpen(false);
            setPreselectedCustomizeComplements(undefined);
            setPendingCustomizeWeightKg(undefined);
          }}
          product={selectedProduct}
          itemToEdit={editingItem}
          initialComplements={preselectedCustomizeComplements}
          initialWeightKg={pendingCustomizeWeightKg}
          onConfirm={handleConfirmCustomization}
        />

        <MasterPasswordConfirmModal
          open={!!pendingRemoveId}
          onClose={() => setPendingRemoveId(null)}
          title="Confirmar Exclusão de Item"
          description="Informe a Senha Mestra do estabelecimento para autorizar a exclusão deste item. A ação será registrada nos logs de auditoria."
          summaryText={(() => {
            const it = items.find(i => i.id === pendingRemoveId);
            return it ? `${it.weight ? formatWeightShort(it.weight) : `${it.quantity}x`} ${it.name} — R$ ${fmt(it.subtotal)}${it.printed ? ' (Impresso na cozinha)' : ''}` : undefined;
          })()}
          target="item"
          entityId={currentOrder?.id}
          auditContext={{
            mesa: currentOrder?.tableNumber ?? tableNumber ?? null,
            item_id: pendingRemoveId,
            item_nome: items.find(i => i.id === pendingRemoveId)?.name,
          }}
          confirmButtonLabel="Confirmar Exclusão do Item"
          onAuthorized={({ reason, authorizedByPassword }) => {
            if (pendingRemoveId) doRemoveItem(pendingRemoveId, reason, authorizedByPassword);
            setPendingRemoveId(null);
          }}
        />

        <MasterPasswordConfirmModal
          open={deleteConfirmOpen}
          authorizationRequired={requiresMasterPasswordForDeletion(items)}
          onClose={() => setDeleteConfirmOpen(false)}
          title={`Excluir Pedido #${shortOrderId}`}
          description="Tem certeza que deseja excluir este pedido? Informe a Senha Mestra para liberar a comanda/mesa e registrar a operação nos logs de auditoria."
          summaryText={`${currentOrder?.orderType === 'balcao' ? 'Balcão' : `Mesa ${displayMesaNum}`} · ${items.length} item(ns) · Total: R$ ${fmt(totalAmount)}`}
          target="order"
          entityId={currentOrder?.id}
          auditContext={{
            mesa: currentOrder?.tableNumber ?? tableNumber ?? null,
            total: totalAmount,
            quantidade_itens: items.length,
          }}
          confirmButtonLabel="Sim, Excluir Pedido"
          onAuthorized={async ({ reason, authorizedByPassword }) => {
            await executeDeleteOrder(reason, authorizedByPassword);
          }}
        />
      </>
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 font-sans">
        <div className="bg-card text-card-foreground w-full max-w-6xl rounded-md shadow-2xl overflow-hidden border border-border flex flex-col h-[92vh] max-h-[800px] animate-in zoom-in-95 duration-150">
          
          {/* Consumer Window Titlebar */}
          <div className="bg-muted/70 px-4 py-2 flex justify-between items-center border-b border-border shrink-0">
            <span className="text-sm font-semibold text-foreground">
              {currentOrder.orderType === 'mesa'
                ? `Comanda: ${displayMesaNum} (Pedido #${shortOrderId})`
                : `Pedido #${shortOrderId} (${currentOrder.orderType.toUpperCase()})`}
            </span>
            <button
              onClick={handleCloseAndSaveOrDiscard}
              className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted transition-colors"
              title="Fechar (ESC)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Top Inside Control Bar */}
          <div className="bg-muted/30 px-4 py-2.5 border-b border-border flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3">
              {/* Table Number Icon */}
              <div className={`text-2xl font-black px-1 ${isLocked ? 'text-[#d9a036]' : 'text-emerald-600 dark:text-emerald-400'}`}>
                {isBalcao ? 'BALCÃO' : String(displayMesaNum).padStart(2, '0')}
              </div>

              {/* Status Badge */}
              <span className={`text-white text-xs font-bold px-3 py-1 rounded transition-colors ${isLocked ? 'bg-[#d9a036]' : 'bg-emerald-600'}`}>
                {isLocked ? 'Bloqueado' : 'Em Aberto'}
              </span>

              <span className="text-sm font-bold text-foreground opacity-90">
                Pedido #{shortOrderId}
              </span>
            </div>

            <div className="flex items-center gap-3 flex-1 max-w-md justify-end">
              {/* Search Bar */}
              <div className="relative w-48">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Buscar item..."
                  value={itemSearchQuery}
                  onChange={e => setItemSearchQuery(e.target.value)}
                  className="pl-8 h-8 text-xs bg-background border-input text-foreground placeholder:text-muted-foreground focus-visible:ring-primary"
                />
                {itemSearchQuery.trim() && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-card border border-border rounded-md shadow-lg z-50 max-h-64 overflow-y-auto">
                    {productSearchResults.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-muted-foreground italic">Nenhum produto encontrado.</div>
                    ) : (
                      productSearchResults.map(prod => {
                        const prodCat = categories.find(c => c.id === prod.categoryId);
                        const outOfStock = isProductOutOfStock(prod);
                        return (
                          <button
                            key={prod.id}
                            type="button"
                            disabled={isLocked || outOfStock}
                            onClick={() => {
                              handleAddDirect(prod);
                              setItemSearchQuery('');
                            }}
                            className="w-full text-left px-3 py-2 text-xs hover:bg-muted/60 flex items-center justify-between gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <span className="font-bold text-foreground truncate flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{prod.name}</span>
                              {outOfStock && (
                                <span className="bg-destructive text-destructive-foreground text-[9px] font-bold px-1.5 py-0.5 rounded uppercase shrink-0">
                                  Sem estoque
                                </span>
                              )}
                            </span>
                            <span className={`font-bold shrink-0 ${outOfStock ? 'text-muted-foreground' : 'text-primary'}`}>
                              {isPizzaOrCalzoneCategory(prodCat)
                                ? `a partir de R$ ${fmt(getMinimumProductPrice(prod, prodCat))}`
                                : `R$ ${fmt(prod.price)}${isWeightedProduct(prod) ? '/kg' : ''}`}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* + Produtos Button (disabled when table is locked) */}
              <Button
                onClick={() => {
                  if (isLocked) {
                    toast.error('Mesa fechada. Clique em REABRIR para lançar novos produtos.');
                    return;
                  }
                  setFinderOpen(true);
                }}
                disabled={isLocked}
                variant="outline"
                className={`text-xs h-8 px-3 font-bold flex items-center gap-1.5 shadow-xs transition-all ${
                  isLocked
                    ? 'bg-muted text-muted-foreground opacity-50 cursor-not-allowed border border-border'
                    : 'bg-card hover:bg-muted text-foreground border-border active:scale-95 cursor-pointer'
                }`}
                title={isLocked ? 'Reabra a mesa para lançar novos produtos' : 'Adicionar produtos ao pedido'}
              >
                <Plus className="h-4 w-4 text-primary" /> Produtos
              </Button>
            </div>
          </div>

          {/* Body Split (Left Info Panel vs Right Order Items Panel) */}
          <div className="flex-1 flex overflow-hidden bg-background">
            
            {/* Left Info Panel */}
            <div className="w-72 bg-muted/20 border-r border-border p-4 flex flex-col justify-between overflow-y-auto shrink-0 text-xs gap-4">
              <div className="space-y-4">
                
                {/* Time & Creator */}
                <div className="space-y-1.5 text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <span>🕒</span>
                    <span>Iniciado em {formattedDate}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span>👤</span>
                    <span>Criado por: <strong className="text-foreground">{currentOrder.openedByName || 'Não informado'}</strong></span>
                  </div>
                </div>

                {/* Order responsible: admins can change; attendants only see the saved opener. */}
                <div className="space-y-1.5">
                  <span className="font-semibold text-foreground">Responsável pelo pedido</span>
                  {isAdmin ? (
                    <select
                      value={currentOrder.openedBy || '__legacy'}
                      onChange={e => handleResponsibleChange(e.target.value)}
                      disabled={responsiblesLoading || orderResponsibles.length === 0}
                      className="w-full bg-background border border-input text-foreground text-xs rounded p-2 focus:outline-none focus:border-primary disabled:opacity-60"
                    >
                      {currentOrder.openedBy && !orderResponsibles.some(option => option.id === currentOrder.openedBy) && (
                        <option value={currentOrder.openedBy}>{currentOrder.openedByName || 'Responsável atual'}</option>
                      )}
                      {!currentOrder.openedBy && (
                        <option value="__legacy" disabled>{currentOrder.openedByName || 'Selecione um responsável'}</option>
                      )}
                      {orderResponsibles.map(option => (
                        <option key={option.id} value={option.id}>{option.name}</option>
                      ))}
                    </select>
                  ) : (
                    <div className="w-full bg-muted/40 border border-border text-foreground text-xs rounded p-2">
                      {currentOrder.openedByName || 'Não informado'}
                    </div>
                  )}
                  {responsiblesLoading && <p className="text-[11px] text-muted-foreground">Carregando equipe...</p>}
                  {responsiblesError && <p role="alert" className="text-[11px] text-destructive">{responsiblesError}</p>}
                  {lastSyncError && <p role="alert" className="text-[11px] text-destructive">{lastSyncError}</p>}
                </div>

                {/* General Observation Input */}
                <div>
                  <Textarea rows={3}
                    placeholder="Anotar observação..."
                    value={generalNotes}
                    onChange={e => {
                      setGeneralNotes(e.target.value);
                      if (currentOrder) {
                        const updated = { ...currentOrder, pickupNotes: e.target.value };
                        setCurrentOrder(updated);
                        onSaveOrder(updated);
                      }
                    }}
                    className="bg-background border-input text-xs text-foreground placeholder:text-muted-foreground min-h-[64px]"
                  />
                </div>

                {/* Lock Order Toggle */}
                <div className="flex items-center gap-3 pt-2">
                  <Switch
                    checked={isLocked}
                    onCheckedChange={(checked) => {
                      if (checked) { handleFecharOrder({ stayOpen: true }); return; }
                      setIsLocked(checked);
                      if (currentOrder) {
                        const updated: Order = { ...currentOrder, isLocked: checked, status: checked ? 'segurado' : 'aberto', heldAt: checked ? (currentOrder.heldAt || new Date().toISOString()) : undefined };
                        setCurrentOrder(updated);
                        onSaveOrder(updated);
                        toast.info(checked ? 'Pedido bloqueado' : 'Pedido desbloqueado');
                      }
                    }}
                    className="data-[state=checked]:bg-primary"
                  />
                  <span className="font-semibold text-foreground">Bloquear Pedido</span>
                </div>
              </div>

              {/* Bottom Action Links in Left Panel */}
              <div className="space-y-2 pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={() => setCustomerModalOpen(true)}
                  className="w-full flex items-center gap-2 py-2 px-3 rounded hover:bg-muted text-foreground transition-colors text-left font-medium"
                >
                  <User className="h-4 w-4 text-muted-foreground" />
                  <span>{currentOrder.customerName ? `Cliente: ${currentOrder.customerName}` : 'Vincular Cliente'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMoreOptionsOpen(true)}
                  className="w-full flex items-center gap-2 py-2 px-3 rounded hover:bg-muted text-foreground transition-colors text-left font-medium"
                >
                  <Menu className="h-4 w-4 text-muted-foreground" />
                  <span>Mais Opções</span>
                </button>

                <button
                  type="button"
                  onClick={handleCloseAndSaveOrDiscard}
                  className="w-full flex items-center gap-2 py-2 px-3 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors text-left font-medium"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>Voltar</span>
                </button>
              </div>
            </div>

            {/* Right Panel: Launched Order Items */}
            <div className="flex-1 flex flex-col justify-between overflow-hidden bg-background">
              
              {/* Items List Table / Empty state */}
              <div className="flex-1 overflow-y-auto p-4">
                {filteredItems.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-muted-foreground text-sm italic">
                    Nenhum item lançado.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 bg-muted/60 text-foreground border-b border-border shadow-xs">
                      <tr>
                        <th className="py-2 px-3 font-bold w-12 text-center">Qtd</th>
                        <th className="py-2 px-3 font-bold">Item / Descrição</th>
                        <th className="py-2 px-3 font-bold text-right w-24">Unitário</th>
                        <th className="py-2 px-3 font-bold text-right w-24">Subtotal</th>
                        <th className="py-2 px-3 font-bold text-center w-20">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60 text-foreground">
                      {filteredItems.map(item => {
                        const paidStatus = paidItemsMap[item.id];
                        const isPaid = Boolean(paidStatus?.isFullyPaid);
                        const isPartialPaid = Boolean(paidStatus?.isPartiallyPaid);
                        return (
                        <tr key={item.id} className={`transition-colors ${isPaid ? 'bg-muted/30 opacity-75' : 'hover:bg-muted/30'}`}>
                          <td className={`py-3 px-3 text-center font-bold whitespace-nowrap ${isPaid ? 'line-through text-muted-foreground' : 'text-primary'}`}>
                            {item.weight ? formatWeightKg(item.weight) : `${item.quantity}x`}
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-foreground text-sm flex flex-wrap items-center gap-1.5">
                              <span className={isPaid ? 'line-through text-muted-foreground' : ''}>{item.name}</span>
                              {isPaid && (
                                <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded font-bold shadow-2xs">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> Pago
                                </span>
                              )}
                              {isPartialPaid && (
                                <span className="inline-flex items-center gap-1 text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-bold shadow-2xs">
                                  {paidStatus.paidQty}/{paidStatus.totalQty} pago
                                </span>
                              )}
                              {offlineFirstEnabled && pendingPrintItemIds.includes(item.id) ? (
                                <span
                                  title="Na fila de espera para impressão — será enviado automaticamente ao reconectar"
                                  className="inline-flex items-center gap-1 text-[10px] bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 px-1.5 py-0.5 rounded font-bold shadow-2xs"
                                >
                                  <Clock className="h-3 w-3 text-sky-600 dark:text-sky-400" /> Na fila
                                </span>
                              ) : item.printed ? (
                                <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded font-bold shadow-2xs">
                                  <Printer className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> Impresso
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-bold shadow-2xs">
                                  Novo
                                </span>
                              )}
                            </div>

                            <OrderItemDetails item={item} compact />
                            {item.addedByName?.trim() && (
                              <div className="mt-0.5 text-[10px] text-muted-foreground/80">
                                Por {item.addedByName.trim()}
                              </div>
                            )}
                          </td>
                          <td className={`py-3 px-3 text-right font-medium text-muted-foreground whitespace-nowrap ${isPaid ? 'line-through' : ''}`}>
                            R$ {fmt(item.price)}{item.weight ? '/kg' : ''}
                          </td>
                          <td className={`py-3 px-3 text-right font-bold ${isPaid ? 'line-through text-muted-foreground' : 'text-emerald-600 dark:text-emerald-400'}`}>
                            R$ {fmt(item.subtotal)}
                          </td>

                          {/* Item Actions */}
                          <td className="py-3 px-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleEditItemCustomization(item)}
                                className="p-1 rounded text-muted-foreground hover:text-primary hover:bg-muted"
                                title="Editar item"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(item.id)}
                                className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-muted"
                                title="Remover item (Senha Mestra)"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {(printNotice || lastSyncError) && (
                <div role="status" className="mx-4 mb-2 rounded-md border border-border bg-muted p-2.5 text-xs font-semibold leading-snug text-foreground shrink-0">
                  {printNotice || lastSyncError}
                </div>
              )}

              {/* Bottom Right Actions (Imprimir & PAGAMENTO) */}
              <div className="bg-muted/40 p-4 border-t border-border flex justify-between items-center shrink-0 gap-4">
                
                {/* Total Summary */}
                <div>
                  <span className="text-xs text-muted-foreground block font-medium">TOTAL DO PEDIDO</span>
                  <span className="text-2xl font-extrabold text-foreground">R$ {fmt(totalWithFee)}</span>
                  {serviceFeeAmount > 0 && <span className="text-xs text-muted-foreground block">inclui serviço {serviceFeePct}% (R$ {fmt(serviceFeeAmount)})</span>}
                  {totalPaid > 0 && (
                    <span className="text-xs font-bold block mt-0.5">
                      <span className="text-emerald-600 dark:text-emerald-400">Já pago: R$ {fmt(totalPaid)}</span>
                      <span className="text-muted-foreground"> · </span>
                      <span className="text-foreground">Falta pagar: R$ {fmt(remainingToPay)}</span>
                    </span>
                  )}
                </div>

                {/* Main Action Buttons */}
                <div className="flex items-center gap-2.5">
                  {/* FECHAR / REABRIR Button */}
                  {isBalcao ? null : isLocked ? (
                    <Button
                      onClick={handleReabrirOrder}
                      className="bg-[#00b050] hover:bg-[#009544] text-white h-11 px-4 text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                      title="Reabrir mesa para novos lançamentos"
                    >
                      <RefreshCw className="h-4 w-4" /> REABRIR
                    </Button>
                  ) : (
                    <Button
                      onClick={() => {
                        if (hasUnsentItems) {
                          toast.warning('Envie o pedido para a cozinha antes de fechar a mesa!');
                          return;
                        }
                        handleFecharOrder();
                      }}
                      disabled={hasUnsentItems}
                      className={`h-11 px-4 text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all ${
                        hasUnsentItems
                          ? 'bg-muted text-muted-foreground opacity-50 cursor-not-allowed border border-border'
                          : 'bg-[#00b050] hover:bg-[#009544] text-white cursor-pointer'
                      }`}
                      title={hasUnsentItems ? 'Envie o pedido para habilitar o fechamento' : 'Fechar e bloquear comanda'}
                    >
                      <Lock className="h-4 w-4" /> FECHAR
                    </Button>
                  )}

                  {/* ENVIAR Button */}
                  <Button
                    onClick={handleEnviarOrder}
                    disabled={sendingOrder || !hasNewUnsentItems}
                    className={`h-11 px-4 text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all ${
                      sendingOrder || !hasNewUnsentItems
                        ? 'bg-muted text-muted-foreground opacity-50 cursor-not-allowed border border-border'
                        : 'bg-[#ff9400] hover:bg-[#e08300] text-white cursor-pointer'
                    }`}
                    title={!hasNewUnsentItems ? 'Lance um novo item para habilitar o envio' : 'Enviar pedido'}
                  >
                    <Send className="h-4 w-4" /> ENVIAR
                  </Button>

                  {/* Imprimir Button -> Opens Print Menu (Anexo 1) */}
                  <Button
                    variant="outline"
                    onClick={() => setPrintMenuOpen(true)}
                    className="bg-card border-border text-foreground hover:bg-muted h-11 px-4 text-xs font-bold flex items-center gap-1.5 shadow-xs"
                  >
                    <Printer className="h-4 w-4" /> Imprimir
                  </Button>

                  {/* PAGAMENTO Button */}
                  <Button
                    onClick={() => {
                      if (items.length === 0 || totalAmount <= 0) {
                        toast.error('Adicione produtos ao pedido antes de efetuar o pagamento.');
                        return;
                      }
                      setCheckoutOpen(true);
                    }}
                    disabled={items.length === 0 || totalAmount <= 0}
                    className={`h-11 px-5 text-sm font-extrabold flex items-center gap-2 shadow-lg tracking-wider transition-all ${
                      items.length > 0 && totalAmount > 0
                        ? 'bg-blue-600 hover:bg-blue-700 text-white active:scale-95 cursor-pointer'
                        : 'bg-muted text-muted-foreground opacity-50 cursor-not-allowed border border-border'
                    }`}
                  >
                    <CreditCard className="h-5 w-5" /> PAGAMENTO
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal 2: Product Finder */}
      <ConsumerProductFinderModal
        open={finderOpen}
        onClose={() => setFinderOpen(false)}
        onAddDirect={handleAddDirect}
        onPersonalize={handlePersonalizeProduct}
      />

      {/* Modal 2.5: Desktop Pizza / Calzone Builder */}
      {pizzaModalCategory && (
        <div data-finder-overlay-above className="fixed inset-0 z-[95] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 font-sans">
          <div className="bg-card text-card-foreground w-full max-w-3xl rounded-md shadow-2xl overflow-hidden border border-border flex flex-col h-[88vh] max-h-[720px] animate-in zoom-in-95 duration-150">
            <div className="bg-primary px-4 py-2.5 flex justify-between items-center border-b border-border shrink-0">
              <span className="text-sm font-bold text-primary-foreground">
                Montar {pizzaModalCategory.name}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPizzaModalCategory(null);
                  setPizzaInitialProduct(null);
                }}
                className="text-primary-foreground/80 hover:text-primary-foreground p-1 rounded hover:bg-primary-foreground/15 transition-colors"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
              <PizzaOrderStep
                category={pizzaModalCategory}
                products={activeProducts}
                initialProduct={pizzaInitialProduct}
                tenantSlug={effectiveTenantSlug}
                onBack={() => {
                  setPizzaModalCategory(null);
                  setPizzaInitialProduct(null);
                }}
                onComplete={handlePizzaStepComplete}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal 2.75: Weight Input (g / kg) */}
      <WeightModal
        open={Boolean(weightModalState)}
        onClose={() => setWeightModalState(null)}
        productName={weightModalState?.product.name || ''}
        pricePerKg={weightModalState?.editingItem?.price ?? weightModalState?.product.price ?? 0}
        initialWeightKg={weightModalState?.editingItem?.weight}
        allowCustomize={!weightModalState?.openCustomizeAfter}
        onConfirm={handleConfirmWeight}
      />

      {/* Modal 3: Item Customization */}
      <ConsumerItemCustomizeModal
        open={customizeOpen}
        onClose={() => {
          setCustomizeOpen(false);
          setPreselectedCustomizeComplements(undefined);
          setPendingCustomizeWeightKg(undefined);
        }}
        product={selectedProduct}
        itemToEdit={editingItem}
        initialComplements={preselectedCustomizeComplements}
        initialWeightKg={pendingCustomizeWeightKg}
        onConfirm={handleConfirmCustomization}
      />

      {/* Print Options Dialog (Matching Anexo 1) */}
      <Dialog open={printMenuOpen} onOpenChange={setPrintMenuOpen}>
        <DialogContent className="bg-card text-card-foreground border-border max-w-sm p-4 font-sans shadow-xl">
          <div className="space-y-1 py-2">
            {/* Imprimir Conta */}
            <button
              type="button"
              onClick={handlePrintAccount}
              className="w-full text-center py-3 px-3 rounded bg-muted/60 hover:bg-muted text-sm font-bold text-foreground transition-colors"
            >
              Imprimir Conta
            </button>

            {/* Imprimir Conta e Bloquear */}
            <button
              type="button"
              onClick={handlePrintAccountAndLock}
              className="w-full text-center py-2.5 px-3 rounded hover:bg-muted text-sm text-foreground transition-colors"
            >
              Imprimir Conta e Bloquear
            </button>

            <hr className="border-border my-2" />

            {/* Imprimir na Cozinha */}
            <button
              type="button"
              onClick={handlePrintKitchenNew}
              disabled={unprintedCount === 0}
              className={`w-full text-center py-2.5 px-3 rounded text-sm transition-colors ${
                unprintedCount > 0
                  ? 'hover:bg-muted text-foreground font-medium'
                  : 'text-muted-foreground/60 cursor-not-allowed'
              }`}
            >
              {unprintedCount > 0 ? `Imprimir na Cozinha (${unprintedCount} novos)` : 'Não há itens novos para imprimir na Cozinha'}
            </button>

            {/* Reimprimir na Cozinha (somente admin) */}
            {isAdmin && (
              <button
                type="button"
                onClick={handleReprintKitchen}
                className="w-full text-center py-2.5 px-3 rounded hover:bg-muted text-sm text-foreground transition-colors"
              >
                Reimprimir na Cozinha
              </button>
            )}

            <hr className="border-border my-2" />

            {/* Cancelar */}
            <button
              type="button"
              onClick={() => setPrintMenuOpen(false)}
              className="w-full text-center py-2 px-3 rounded hover:bg-muted text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              Cancelar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Customer Selector Dialog */}
      <Dialog open={customerModalOpen} onOpenChange={setCustomerModalOpen}>
        <DialogContent className="bg-card text-card-foreground border-border max-w-md">
          <DialogHeader>
            <DialogTitle>Vincular Cliente</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {customers.length === 0 ? (
              <p className="text-xs text-muted-foreground italic text-center py-4">Nenhum cliente cadastrado.</p>
            ) : (
              customers.map(c => (
                <div
                  key={c.id}
                  onClick={() => handleSelectCustomer(c)}
                  className="p-3 bg-muted/30 hover:bg-muted border border-border rounded cursor-pointer transition-colors flex justify-between items-center"
                >
                  <div>
                    <h5 className="font-bold text-sm text-foreground">{c.name}</h5>
                    <p className="text-xs text-muted-foreground">{c.phone || 'Sem telefone'}</p>
                  </div>
                  <Button size="sm" variant="ghost" className="text-xs text-primary">
                    Selecionar
                  </Button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Mais Opções Dialog (Matching Anexo 3) */}
      <Dialog open={moreOptionsOpen} onOpenChange={setMoreOptionsOpen}>
        <DialogContent className="bg-card text-card-foreground border-border max-w-sm p-4 font-sans shadow-xl">
          <div className="space-y-1 py-2">
            <button
              type="button"
              onClick={() => setChangeTypeOpen(true)}
              className="w-full text-center py-2.5 px-3 rounded hover:bg-muted text-sm text-foreground transition-colors font-normal"
            >
              Trocar para...
            </button>

            {currentOrder?.orderType === 'mesa' && (currentOrder?.items.length || 0) > 0 && (
              <button
                type="button"
                onClick={() => { setMoreOptionsOpen(false); setTransferItemsOpen(true); }}
                className="w-full text-center py-2.5 px-3 rounded hover:bg-muted text-sm text-foreground transition-colors font-normal"
              >
                Transferir itens para outra mesa
              </button>
            )}

            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(true)}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded hover:bg-muted text-sm text-foreground transition-colors font-normal"
            >
              <Trash2 className="h-4 w-4 text-destructive" /> Excluir Pedido
            </button>

            <div className="pt-2">
              <hr className="border-border mb-2" />
              <button
                type="button"
                onClick={() => setMoreOptionsOpen(false)}
                className="w-full text-center py-2 px-3 rounded hover:bg-muted text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Cancelar
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Trocar Para... Sub-Menu Dialog (Matching Anexo 4) */}
      <Dialog open={changeTypeOpen} onOpenChange={setChangeTypeOpen}>
        <DialogContent className="bg-card text-card-foreground border-border max-w-sm p-4 font-sans shadow-xl">
          <div className="space-y-1 py-2">
            <button
              type="button"
              onClick={() => setTablePickerOpen(true)}
              className="w-full text-center py-2.5 px-3 rounded hover:bg-muted text-sm transition-colors text-foreground"
            >
              Mesa/Comanda
            </button>

            <button
              type="button"
              onClick={() => handleChangeOrderType('balcao')}
              className={`w-full text-center py-2.5 px-3 rounded hover:bg-muted text-sm transition-colors ${currentOrder.orderType === 'balcao' ? 'text-muted-foreground cursor-default font-semibold' : 'text-foreground'}`}
            >
              Balcão {currentOrder.orderType === 'balcao' ? '(Atual)' : ''}
            </button>

            <div className="pt-2">
              <hr className="border-border mb-2" />
              <button
                type="button"
                onClick={() => setChangeTypeOpen(false)}
                className="w-full text-center py-2 px-3 rounded hover:bg-muted text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Cancelar (ESC)
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Table Picker Dialog (mover pedido para mesa livre) */}
      <Dialog open={tablePickerOpen} onOpenChange={setTablePickerOpen}>
        <DialogContent className="bg-card text-card-foreground border-border max-w-sm p-4 font-sans shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold text-center">Mover para mesa livre</DialogTitle>
          </DialogHeader>
          {moveError && <p className="text-xs text-destructive text-center">{moveError}</p>}
          <div className="py-2 max-h-80 overflow-y-auto">
            {freeTablesForMove.length === 0 ? (
              <p className="text-xs text-muted-foreground italic text-center py-4">Nenhuma mesa livre no momento.</p>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {freeTablesForMove.map(t => (
                  <button
                    key={t.number}
                    type="button"
                    onClick={() => handleMoveToTable(t.number)}
                    className="py-3 rounded border border-border bg-muted/30 hover:bg-muted text-sm font-bold text-foreground transition-colors"
                  >
                    {String(t.number).padStart(2, '0')}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="pt-2">
            <hr className="border-border mb-2" />
            <button
              type="button"
              onClick={() => setTablePickerOpen(false)}
              className="w-full text-center py-2 px-3 rounded hover:bg-muted text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              Cancelar (ESC)
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Master Password Confirmation Dialogs for Item & Order Deletion */}
      <MasterPasswordConfirmModal
        open={!!pendingRemoveId}
        onClose={() => setPendingRemoveId(null)}
        title="Confirmar Exclusão de Item"
        description="Informe a Senha Mestra do estabelecimento para autorizar a exclusão deste item. A ação será registrada nos logs de auditoria."
        summaryText={(() => {
          const it = items.find(i => i.id === pendingRemoveId);
          return it ? `${it.quantity}x ${it.name} — R$ ${fmt(it.subtotal)}${it.printed ? ' (Impresso na cozinha)' : ''}` : undefined;
        })()}
        target="item"
        entityId={currentOrder?.id}
        auditContext={{
          mesa: currentOrder?.tableNumber ?? tableNumber ?? null,
          item_id: pendingRemoveId,
          item_nome: items.find(i => i.id === pendingRemoveId)?.name,
        }}
        confirmButtonLabel="Confirmar Exclusão do Item"
        onAuthorized={({ reason, authorizedByPassword }) => {
          if (pendingRemoveId) doRemoveItem(pendingRemoveId, reason, authorizedByPassword);
          setPendingRemoveId(null);
        }}
      />

      <MasterPasswordConfirmModal
        open={deleteConfirmOpen}
        authorizationRequired={requiresMasterPasswordForDeletion(items)}
        onClose={() => setDeleteConfirmOpen(false)}
        title={`Excluir Pedido #${shortOrderId}`}
        description="Tem certeza que deseja excluir este pedido? Informe a Senha Mestra para liberar a comanda/mesa e registrar a operação nos logs de auditoria."
        summaryText={`${currentOrder?.orderType === 'balcao' ? 'Balcão' : `Mesa ${displayMesaNum}`} · ${items.length} item(ns) · Total: R$ ${fmt(totalAmount)}`}
        target="order"
        entityId={currentOrder?.id}
        auditContext={{
          mesa: currentOrder?.tableNumber ?? tableNumber ?? null,
          total: totalAmount,
          quantidade_itens: items.length,
        }}
        confirmButtonLabel="Sim, Excluir Pedido"
        onAuthorized={async ({ reason, authorizedByPassword }) => {
          await executeDeleteOrder(reason, authorizedByPassword);
        }}
      />

      {/* Reimprimir na Cozinha - Item Selection Dialog */}
      <Dialog open={reprintModalOpen} onOpenChange={setReprintModalOpen}>
        <DialogContent className="bg-card text-card-foreground border-border max-w-md p-4 font-sans shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Printer className="h-4 w-4 text-primary" />
              Reimprimir na Cozinha — Selecionar Itens
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            {/* Select All Toggle Bar */}
            <div className="flex items-center justify-between p-2.5 bg-muted/50 rounded border border-border font-bold">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <Checkbox
                  checked={items.length > 0 && reprintSelectedIds.length === items.length}
                  onCheckedChange={(checked) => {
                    if (checked) {
                      setReprintSelectedIds(items.map(i => i.id));
                    } else {
                      setReprintSelectedIds([]);
                    }
                  }}
                />
                <span>Selecionar Todos ({reprintSelectedIds.length}/{items.length})</span>
              </label>
              <span className="text-[11px] text-muted-foreground font-normal">
                {reprintSelectedIds.length} selecionado(s)
              </span>
            </div>

            {/* Items List with Individual Checkboxes */}
            <div className="max-h-60 overflow-y-auto space-y-1.5 border border-border rounded p-2 bg-background">
              {items.map(item => {
                const isChecked = reprintSelectedIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      setReprintSelectedIds(prev =>
                        prev.includes(item.id) ? prev.filter(id => id !== item.id) : [...prev, item.id]
                      );
                    }}
                    className={`p-2.5 rounded border transition-colors cursor-pointer flex items-center justify-between ${
                      isChecked ? 'bg-primary/10 border-primary/40 font-semibold' : 'bg-card border-border/70 hover:bg-muted'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => {}}
                      />
                      <div>
                        <div className="font-bold text-foreground">
                          {item.weight ? formatWeightKg(item.weight) : `${item.quantity}x`} {item.name}
                        </div>
                        <OrderItemDetails item={item} compact />
                      </div>
                    </div>

                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                      item.printed ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20' : 'bg-muted text-muted-foreground border-border'
                    }`}>
                      {item.printed ? 'Impresso' : 'Novo'}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                className="flex-1 h-9 text-xs font-bold"
                onClick={() => setReprintModalOpen(false)}
              >
                Cancelar
              </Button>

              <Button
                type="button"
                disabled={reprintSelectedIds.length === 0}
                onClick={() => {
                  const itemsToReprint = items.filter(i => reprintSelectedIds.includes(i.id));
                  if (onPrintOrder) {
                    onPrintOrder({ ...currentOrder, items: itemsToReprint }, 'reprint');
                  }
                  toast.success(`${itemsToReprint.length} item(ns) enviado(s) para reimpressão na cozinha!`);
                  setReprintModalOpen(false);
                }}
                className="flex-1 h-9 text-xs font-bold bg-primary text-primary-foreground gap-1.5 shadow-xs"
              >
                <Printer className="h-3.5 w-3.5" /> Reimprimir ({reprintSelectedIds.length})
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Warning Dialog for Unsent Items when user tries to exit */}
      <Dialog open={unsentAlertOpen} onOpenChange={setUnsentAlertOpen}>
        <DialogContent className="bg-card text-card-foreground border-border max-w-sm p-4 font-sans shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-amber-600 dark:text-amber-400 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" /> Há itens que não foram impressos
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground pt-1 leading-relaxed">
              Os itens abaixo ainda não foram impressos. Deseja imprimir todos ou ignorar a impressão?
            </DialogDescription>
          </DialogHeader>
          <ul className="text-sm space-y-1 max-h-40 overflow-y-auto">
            {items.filter(i => !i.printed).map(i => (
              <li key={i.id} className="flex gap-2"><span className="font-bold">{i.quantity}x</span><span>{i.name}</span></li>
            ))}
          </ul>

          <div className="space-y-2 py-3">
            <Button
              onClick={async () => {
                setUnsentAlertOpen(false);
                await handleEnviarOrder();
              }}
              className="w-full font-bold text-xs h-11 flex items-center justify-center gap-2 shadow-md"
            >
              <Printer className="h-4 w-4" /> Imprimir todos
            </Button>

            <Button
              variant="outline"
              onClick={() => {
                setUnsentAlertOpen(false);
                handleCloseAndSaveOrDiscard(true);
              }}
              className="w-full font-bold text-xs h-11"
            >
              Ignorar impressão
            </Button>

            <Button
              variant="ghost"
              onClick={() => setUnsentAlertOpen(false)}
              className="w-full text-xs font-bold h-10 text-muted-foreground hover:bg-muted"
            >
              Permanecer no Pedido
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Existing Checkout Modal */}
      <CheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        order={currentOrder}
        onSplitsChange={(nextSplits: PaymentSplit[]) => {
          setCurrentOrder(prev => prev ? { ...prev, paymentSplits: nextSplits.length > 0 ? nextSplits : undefined } : prev);
        }}
        onComplete={() => {
          setCheckoutOpen(false);
          onClose();
          toast.success('Pedido finalizado com sucesso!');
        }}
      />
      <TransferItemsModal
        open={transferItemsOpen}
        order={currentOrder}
        onClose={() => setTransferItemsOpen(false)}
        onDone={() => onClose()}
      />
    </>
  );
}
