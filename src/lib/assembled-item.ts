import type { OrderItem, Product } from '@/types';

/** Unit price of a launched item: its own base price plus the selected paid options. */
export function itemUnitPrice(item: OrderItem): number {
  const extras = (item.selectedComplements ?? []).reduce((sum, c) => sum + (c.price || 0) * (c.quantity || 1), 0);
  return (item.price || 0) + extras;
}

/**
 * Changes the quantity of one not-yet-sent item, identified by its own id.
 * Reaching zero removes the item; sent items are never touched here.
 */
export function changeUnsentItemQuantity(items: OrderItem[], itemId: string, delta: number): OrderItem[] {
  const target = items.find(i => i.id === itemId);
  if (!target || target.printed || (target.weight && target.weight > 0)) return items;
  const quantity = (target.quantity || 0) + delta;
  if (quantity <= 0) return items.filter(i => i.id !== itemId);
  return items.map(i => (i.id === itemId ? { ...i, quantity, subtotal: itemUnitPrice(i) * quantity } : i));
}

export function removeUnsentItem(items: OrderItem[], itemId: string): OrderItem[] {
  return items.filter(i => i.id !== itemId || i.printed);
}

/**
 * Product used to reopen an assembled pizza/calzone for editing: it keeps the item's own
 * name and size price and the number of flavors already chosen, never the catalog price.
 */
export function productForAssembledItemEdit(item: OrderItem, catalogProduct: Product): Product {
  const flavors = (item.selectedComplements ?? [])
    .filter(c => c.classification === 'flavor')
    .reduce((sum, c) => sum + (c.quantity || 1), 0);
  return {
    ...catalogProduct,
    name: item.name,
    price: item.price,
    ...(flavors > 0 ? { flavorRequired: true, flavorMin: flavors, flavorMax: flavors } : {}),
  };
}
