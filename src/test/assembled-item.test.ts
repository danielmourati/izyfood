import { describe, expect, it } from 'vitest';
import { changeUnsentItemQuantity, itemUnitPrice, productForAssembledItemEdit, removeUnsentItem } from '@/lib/assembled-item';
import type { OrderItem, Product } from '@/types';

const pizza: OrderItem = {
  id: 'a', productId: 'p0', name: 'Pizza M (6 Fatias) (2 Sabores)', price: 58.9, quantity: 1, subtotal: 60.9, printed: false,
  selectedComplements: [
    { name: '1/2 A BOLONHESA', price: 0, quantity: 1, classification: 'flavor' },
    { name: '1/2 PORTUGUESA', price: 0, quantity: 1, classification: 'flavor' },
    { name: 'Borda', price: 2, quantity: 1, classification: 'border' },
  ],
};
const other: OrderItem = { ...pizza, id: 'b', name: 'Pizza G', price: 70, subtotal: 70, selectedComplements: [] };
const sent: OrderItem = { ...pizza, id: 'c', printed: true };

describe('assembled pizza footer actions', () => {
  it('+1 adds a unit of the same pizza and keeps the other items', () => {
    const next = changeUnsentItemQuantity([pizza, other], 'a', 1);
    expect(next[0]).toMatchObject({ quantity: 2, selectedComplements: pizza.selectedComplements });
    expect(next[0].subtotal).toBeCloseTo(121.8);
    expect(next[1]).toBe(other);
  });
  it('-1 lowers the quantity and removes the item on the last unit', () => {
    const two = changeUnsentItemQuantity([pizza, other], 'a', 1);
    expect(changeUnsentItemQuantity(two, 'a', -1)[0].quantity).toBe(1);
    expect(changeUnsentItemQuantity([pizza, other], 'a', -1)).toEqual([other]);
  });
  it('trash removes only that unsent item and never a sent one', () => {
    expect(removeUnsentItem([pizza, other], 'a')).toEqual([other]);
    expect(removeUnsentItem([sent, other], 'c')).toEqual([sent, other]);
    expect(changeUnsentItemQuantity([sent], 'c', -1)).toEqual([sent]);
  });
  it('editing keeps the chosen size price and the flavors, not the catalog price', () => {
    const catalog = { id: 'p0', name: 'A BOLONHESA', price: 30, categoryId: 'pizza' } as Product;
    const edit = productForAssembledItemEdit(pizza, catalog);
    expect(edit).toMatchObject({ name: pizza.name, price: 58.9, categoryId: 'pizza', flavorRequired: true, flavorMin: 2, flavorMax: 2 });
    expect(itemUnitPrice(pizza)).toBeCloseTo(60.9);
  });
});
