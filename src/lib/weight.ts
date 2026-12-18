import type { Product, SelectedComplement } from '@/types';

export type WeightUnit = 'g' | 'kg';

export function isWeightedProduct(product?: Pick<Product, 'type' | 'unit'> | null): boolean {
  if (!product) return false;
  return product.type === 'weight' || String(product.unit || '').trim().toLowerCase() === 'kg';
}

export function parseWeightToKg(rawValue: string, unit: WeightUnit): number {
  const cleaned = String(rawValue || '').replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  const kg = unit === 'g' ? parsed / 1000 : parsed;
  return Math.round(kg * 1000) / 1000;
}

export function formatWeightInputValue(weightKg: number, unit: WeightUnit): string {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return '';
  if (unit === 'g') {
    return String(Math.round(weightKg * 1000));
  }
  return weightKg.toFixed(3).replace(/\.?0+$/, '');
}

export function calculateWeightedPrice(weightKg: number, pricePerKg: number): number {
  const safeWeight = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 0;
  const safePrice = Number.isFinite(pricePerKg) && pricePerKg > 0 ? pricePerKg : 0;
  return Math.round(safeWeight * safePrice * 100) / 100;
}

export function calculateWeightedItemSubtotal(
  weightKg: number,
  pricePerKg: number,
  complements?: SelectedComplement[],
): number {
  const base = calculateWeightedPrice(weightKg, pricePerKg);
  const extras = (complements ?? []).reduce((sum, c) => sum + (c.price || 0) * (c.quantity || 1), 0);
  return Math.round((base + extras) * 100) / 100;
}

export function formatWeightKg(weightKg: number): string {
  const safe = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 0;
  return `${safe.toFixed(3).replace('.', ',')} kg`;
}

export function formatWeightGrams(weightKg: number): string {
  const safe = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 0;
  return `${Math.round(safe * 1000)} g`;
}

export function formatWeightShort(weightKg: number): string {
  const safe = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 0;
  if (safe < 1) {
    return `${Math.round(safe * 1000)}g`;
  }
  return `${safe.toFixed(3).replace('.', ',')}kg`;
}
