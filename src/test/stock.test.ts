import { describe, expect, it } from 'vitest';
import { isProductOutOfStock } from '@/lib/stock';

describe('isProductOutOfStock', () => {
  it('returns true when controlStock is true and stock is 0', () => {
    expect(isProductOutOfStock({ controlStock: true, stock: 0 })).toBe(true);
  });

  it('returns true when controlStock is true and stock is negative', () => {
    expect(isProductOutOfStock({ controlStock: true, stock: -2 })).toBe(true);
  });

  it('returns true when controlStock is true and stock is null or undefined', () => {
    expect(isProductOutOfStock({ controlStock: true, stock: null })).toBe(true);
    expect(isProductOutOfStock({ controlStock: true, stock: undefined })).toBe(true);
  });

  it('returns false when controlStock is true and stock is positive', () => {
    expect(isProductOutOfStock({ controlStock: true, stock: 1 })).toBe(false);
    expect(isProductOutOfStock({ controlStock: true, stock: 0.5 })).toBe(false);
  });

  it('returns false when controlStock is false even if stock is 0', () => {
    expect(isProductOutOfStock({ controlStock: false, stock: 0 })).toBe(false);
  });

  it('returns false for null or undefined product', () => {
    expect(isProductOutOfStock(null)).toBe(false);
    expect(isProductOutOfStock(undefined)).toBe(false);
  });
});
