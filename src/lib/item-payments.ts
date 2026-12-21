import type { OrderItem, PaidItemAllocation, PaymentSplit } from '@/types';

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export interface ItemPaymentStatus {
  itemId: string;
  totalQty: number;
  paidQty: number;
  remainingQty: number;
  itemTotal: number;
  paidAmount: number;
  remainingAmount: number;
  isFullyPaid: boolean;
  isPartiallyPaid: boolean;
}

export function getSelectableItemQuantity(item: Pick<OrderItem, 'quantity' | 'weight'>): number {
  if (item.weight != null && Number(item.weight) > 0) return 1;
  return Math.max(1, Math.round(Number(item.quantity) || 1));
}

function getItemTotal(item: Pick<OrderItem, 'subtotal' | 'price' | 'quantity' | 'weight'>): number {
  if (item.subtotal != null && Number.isFinite(Number(item.subtotal))) {
    return round2(Math.max(0, Number(item.subtotal)));
  }
  const factor = item.weight != null && Number(item.weight) > 0 ? Number(item.weight) : Number(item.quantity) || 1;
  return round2(Math.max(0, (Number(item.price) || 0) * factor));
}

/**
 * Aggregates paid item allocations across all payment splits on an order.
 * Safe with legacy splits that do not carry `paidItems`.
 */
export function getPaidItemsMap(
  items: Array<Pick<OrderItem, 'id' | 'quantity' | 'weight' | 'price' | 'subtotal'>>,
  paymentSplits?: Array<Pick<PaymentSplit, 'paidItems'>> | null,
): Record<string, ItemPaymentStatus> {
  const paidQtyById = new Map<string, number>();
  const paidAmtById = new Map<string, number>();

  for (const split of paymentSplits || []) {
    for (const alloc of split?.paidItems || []) {
      if (!alloc?.itemId) continue;
      const qty = Math.max(0, Number(alloc.quantity) || 0);
      const amt = Math.max(0, Number(alloc.amount) || 0);
      if (qty <= 0 && amt <= 0) continue;
      paidQtyById.set(alloc.itemId, (paidQtyById.get(alloc.itemId) || 0) + qty);
      paidAmtById.set(alloc.itemId, round2((paidAmtById.get(alloc.itemId) || 0) + amt));
    }
  }

  const result: Record<string, ItemPaymentStatus> = {};
  for (const item of items || []) {
    if (!item?.id) continue;
    const totalQty = getSelectableItemQuantity(item);
    const itemTotal = getItemTotal(item);
    const rawPaidQty = paidQtyById.get(item.id) || 0;
    const paidQty = Math.min(totalQty, Math.round(rawPaidQty));
    const remainingQty = Math.max(0, totalQty - paidQty);
    const paidAmount = Math.min(itemTotal, round2(paidAmtById.get(item.id) || 0));
    const remainingAmount = round2(Math.max(0, itemTotal - paidAmount));
    const isFullyPaid = paidQty >= totalQty || remainingQty === 0;
    const isPartiallyPaid = paidQty > 0 && remainingQty > 0;

    result[item.id] = {
      itemId: item.id,
      totalQty,
      paidQty,
      remainingQty,
      itemTotal,
      paidAmount,
      remainingAmount,
      isFullyPaid,
      isPartiallyPaid,
    };
  }

  return result;
}

/**
 * Computes the monetary subtotal for `selectedQty` units of an item.
 * When paying all remaining units, returns `status.remainingAmount` directly
 * to avoid 1-cent rounding drift (e.g., R$ 10,00 / 3).
 */
export function computeItemUnitPriceForSelection(
  _item: Pick<OrderItem, 'price' | 'quantity' | 'weight' | 'subtotal'>,
  status: ItemPaymentStatus,
  selectedQty: number,
): number {
  const qty = Math.min(status.remainingQty, Math.max(0, Math.round(Number(selectedQty) || 0)));
  if (qty <= 0) return 0;
  if (qty >= status.remainingQty) return status.remainingAmount;
  return round2((status.itemTotal / status.totalQty) * qty);
}

export interface ComputeSelectedItemsPaymentOptions {
  orderType?: string;
  products?: Array<{ id: string; serviceFeeExempt?: boolean }>;
  serviceFeePercentage?: number | null;
  includeServiceFee: boolean;
  maxRemaining?: number;
}

export interface SelectedItemsPaymentResult {
  allocations: PaidItemAllocation[];
  itemsSubtotal: number;
  serviceFeeTotal: number;
  rawTotal: number;
  payableTotal: number;
  cappedByRemaining: boolean;
  selectedUnitsCount: number;
  summaryText: string;
}

export function computeSelectedItemsPayment(
  items: OrderItem[],
  paymentSplits: PaymentSplit[] | null | undefined,
  selection: Record<string, number>,
  options: ComputeSelectedItemsPaymentOptions,
): SelectedItemsPaymentResult {
  const paidMap = getPaidItemsMap(items, paymentSplits);
  const pct = Number(options.serviceFeePercentage) || 0;
  const applyServiceFee = options.includeServiceFee && options.orderType === 'mesa' && pct > 0;
  const productMap = new Map((options.products || []).map(p => [p.id, p]));

  const allocations: PaidItemAllocation[] = [];
  let itemsSubtotal = 0;
  let serviceFeeTotal = 0;
  let selectedUnitsCount = 0;

  for (const item of items || []) {
    const status = paidMap[item.id];
    if (!status || status.isFullyPaid) continue;
    const requested = Math.round(Number(selection[item.id]) || 0);
    const qty = Math.min(status.remainingQty, Math.max(0, requested));
    if (qty <= 0) continue;

    const amount = computeItemUnitPriceForSelection(item, status, qty);
    const isExempt = productMap.get(item.productId)?.serviceFeeExempt === true;
    const fee = applyServiceFee && !isExempt ? round2((amount * pct) / 100) : 0;

    allocations.push({
      itemId: item.id,
      quantity: qty,
      amount,
      name: item.name,
      ...(fee > 0 ? { serviceFee: fee } : {}),
    });

    itemsSubtotal = round2(itemsSubtotal + amount);
    serviceFeeTotal = round2(serviceFeeTotal + fee);
    selectedUnitsCount += qty;
  }

  const rawTotal = round2(itemsSubtotal + serviceFeeTotal);
  const hasMax = options.maxRemaining != null && Number.isFinite(Number(options.maxRemaining));
  const clampedMax = hasMax ? round2(Math.max(0, Number(options.maxRemaining))) : rawTotal;
  const cappedByRemaining = hasMax && rawTotal > clampedMax + 0.005;
  const payableTotal = hasMax ? Math.min(rawTotal, clampedMax) : rawTotal;
  const summaryText = allocations.length > 0 ? `Itens: ${formatPaidItemsLabel(allocations)}` : '';

  return {
    allocations,
    itemsSubtotal,
    serviceFeeTotal,
    rawTotal,
    payableTotal,
    cappedByRemaining,
    selectedUnitsCount,
    summaryText,
  };
}

export function formatPaidItemsLabel(paidItems?: PaidItemAllocation[] | null): string {
  if (!paidItems || paidItems.length === 0) return '';
  return paidItems
    .map(alloc => `${alloc.quantity}x ${alloc.name || 'Item'}`)
    .join(', ');
}

export function getOrderPaidTotal(paymentSplits?: Array<Pick<PaymentSplit, 'amount'>> | null): number {
  return round2((paymentSplits || []).reduce((sum, split) => sum + (Number(split?.amount) || 0), 0));
}
