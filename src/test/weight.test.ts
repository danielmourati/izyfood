import { describe, expect, it } from 'vitest';
import {
  calculateWeightedItemSubtotal,
  calculateWeightedPrice,
  formatWeightGrams,
  formatWeightInputValue,
  formatWeightKg,
  formatWeightShort,
  isWeightedProduct,
  parseWeightToKg,
} from '@/lib/weight';
import { changeUnsentItemQuantity } from '@/lib/assembled-item';
import type { OrderItem } from '@/types';

describe('weight helpers', () => {
  it('detects weighted products by type or kg unit', () => {
    expect(isWeightedProduct({ type: 'weight', unit: 'un' })).toBe(true);
    expect(isWeightedProduct({ type: 'unit', unit: 'kg' })).toBe(true);
    expect(isWeightedProduct({ type: 'unit', unit: 'KG' })).toBe(true);
    expect(isWeightedProduct({ type: 'unit', unit: 'un' })).toBe(false);
    expect(isWeightedProduct(null)).toBe(false);
  });

  it('parses grams and kilograms to kg rounded to 3 decimals', () => {
    expect(parseWeightToKg('500', 'g')).toBe(0.5);
    expect(parseWeightToKg('350', 'g')).toBe(0.35);
    expect(parseWeightToKg('1250', 'g')).toBe(1.25);
    expect(parseWeightToKg('0,450', 'kg')).toBe(0.45);
    expect(parseWeightToKg('1.2345', 'kg')).toBe(1.235);
    expect(parseWeightToKg('', 'g')).toBe(0);
    expect(parseWeightToKg('0', 'kg')).toBe(0);
    expect(parseWeightToKg('-100', 'g')).toBe(0);
    expect(parseWeightToKg('abc', 'kg')).toBe(0);
  });

  it('formats input values cleanly per unit', () => {
    expect(formatWeightInputValue(0, 'g')).toBe('');
    expect(formatWeightInputValue(0.35, 'g')).toBe('350');
    expect(formatWeightInputValue(1.25, 'g')).toBe('1250');
    expect(formatWeightInputValue(0.5, 'kg')).toBe('0.5');
    expect(formatWeightInputValue(1.234, 'kg')).toBe('1.234');
    expect(formatWeightInputValue(1, 'kg')).toBe('1');
  });

  it('calculates weighted price and subtotal with exact cent rounding', () => {
    expect(calculateWeightedPrice(0.5, 79.9)).toBe(39.95);
    expect(calculateWeightedPrice(0.35, 65)).toBe(22.75);
    expect(calculateWeightedPrice(0.333, 100)).toBe(33.3);
    expect(calculateWeightedPrice(-1, 50)).toBe(0);
    expect(
      calculateWeightedItemSubtotal(0.5, 80, [
        { name: 'Bacon', price: 5, quantity: 2, classification: 'additional' },
      ]),
    ).toBe(50);
  });

  it('formats weight strings for receipts and UI', () => {
    expect(formatWeightKg(0.5)).toBe('0,500 kg');
    expect(formatWeightKg(1.25)).toBe('1,250 kg');
    expect(formatWeightGrams(0.35)).toBe('350 g');
    expect(formatWeightShort(0.35)).toBe('350g');
    expect(formatWeightShort(1)).toBe('1,000kg');
    expect(formatWeightShort(1.25)).toBe('1,250kg');
  });

  it('prevents integer +/- quantity helpers from mutating weighted items', () => {
    const weightedItem: OrderItem = {
      id: 'w1',
      productId: 'p1',
      name: 'Picanha (kg)',
      price: 120,
      quantity: 1,
      weight: 0.45,
      subtotal: 54,
      printed: false,
    };
    const next = changeUnsentItemQuantity([weightedItem], 'w1', 1);
    expect(next).toEqual([weightedItem]);
    expect(next[0].quantity).toBe(1);
    expect(next[0].weight).toBe(0.45);
    expect(next[0].subtotal).toBe(54);
  });
});
