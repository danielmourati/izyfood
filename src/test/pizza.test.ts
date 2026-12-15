import { describe, expect, it } from 'vitest';
import {
  getActiveProductPizzaSizes,
  getAllowedFlavorCountsForItem,
  getCategoryPizzaSizes,
  isPizzaSizeP,
  resolveEffectivePizzaSizeMaxFlavors,
} from '@/lib/pizza';
import type { Product, ProductCategory } from '@/types';

const makeProduct = (overrides: Partial<Product> = {}): Product => ({
  id: 'p-big-calabresa',
  name: 'BIG CALABRESA',
  categoryId: 'cat-pizzas',
  price: 39.9,
  type: 'unit',
  unit: 'un',
  stock: 0,
  loyaltyEligible: false,
  controlStock: false,
  ...overrides,
});

describe('Pizza size P tenant override (pizzaria-oasis)', () => {
  it('identifies size P variants accurately without matching B, M, G, or GG', () => {
    expect(isPizzaSizeP({ id: 'P', name: 'Pequena (P)' })).toBe(true);
    expect(isPizzaSizeP({ id: 'P', name: 'P (4 Fatias)' })).toBe(true);
    expect(isPizzaSizeP({ id: 'custom-1', name: 'P (4 Fatias)' })).toBe(true);
    expect(isPizzaSizeP({ id: 'custom-2', name: 'Pequena (P)' })).toBe(true);

    expect(isPizzaSizeP({ id: 'B', name: 'B (4 Fatias)' })).toBe(false);
    expect(isPizzaSizeP({ id: 'M', name: 'M (6 Fatias)' })).toBe(false);
    expect(isPizzaSizeP({ id: 'G', name: 'G (8 Fatias)' })).toBe(false);
    expect(isPizzaSizeP({ id: 'GG', name: 'GG (10 Fatias)' })).toBe(false);
  });

  it('allows 2 flavors for size P in pizzaria-oasis while keeping other sizes and tenants intact', () => {
    expect(resolveEffectivePizzaSizeMaxFlavors({ id: 'P', name: 'P (4 Fatias)', maxFlavors: 1 }, 'pizzaria-oasis')).toBe(2);
    expect(resolveEffectivePizzaSizeMaxFlavors({ id: 'P', name: 'P (4 Fatias)', maxFlavors: 1 }, 'PIZZARIA-OASIS')).toBe(2);
    expect(resolveEffectivePizzaSizeMaxFlavors({ id: 'B', name: 'B (4 Fatias)', maxFlavors: 1 }, 'pizzaria-oasis')).toBe(1);
    expect(resolveEffectivePizzaSizeMaxFlavors({ id: 'P', name: 'P (4 Fatias)', maxFlavors: 1 }, 'loja-padrao')).toBe(1);

    const cat: ProductCategory = {
      id: 'cat-pizzas',
      name: 'Pizzas',
      isPizzaCategory: true,
      pizzaSizes: [
        { id: 'B', name: 'B (4 Fatias)', maxFlavors: 1 },
        { id: 'P', name: 'P (4 Fatias)', maxFlavors: 1 },
        { id: 'M', name: 'M (6 Fatias)', maxFlavors: 2 },
        { id: 'G', name: 'G (8 Fatias)', maxFlavors: 3 },
        { id: 'GG', name: 'GG (10 Fatias)', maxFlavors: 4 },
      ],
    };

    const product = makeProduct({
      pizzaSizes: [
        { id: 'B', name: 'B (4 Fatias)', maxFlavors: 1, price: 39.9, active: true },
        { id: 'P', name: 'P (4 Fatias)', maxFlavors: 1, price: 48.9, active: true },
        { id: 'M', name: 'M (6 Fatias)', maxFlavors: 2, price: 58.9, active: true },
      ],
    });

    const oasisCatSizes = getCategoryPizzaSizes(cat, 'pizzaria-oasis');
    expect(oasisCatSizes.find(s => s.id === 'B')?.maxFlavors).toBe(1);
    expect(oasisCatSizes.find(s => s.id === 'P')?.maxFlavors).toBe(2);

    const oasisProductSizes = getActiveProductPizzaSizes(product, cat, 'pizzaria-oasis');
    const sizeB = oasisProductSizes.find(s => s.id === 'B');
    const sizeP = oasisProductSizes.find(s => s.id === 'P');
    expect(sizeB?.maxFlavors).toBe(1);
    expect(sizeP?.maxFlavors).toBe(2);
    expect(getAllowedFlavorCountsForItem(product, sizeB)).toEqual([1]);
    expect(getAllowedFlavorCountsForItem(product, sizeP)).toEqual([1, 2]);

    const otherTenantSizes = getActiveProductPizzaSizes(product, cat, 'outro-tenant');
    expect(otherTenantSizes.find(s => s.id === 'P')?.maxFlavors).toBe(1);
  });
});
