import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PizzaOrderStep } from '@/components/consumer/PizzaOrderStep';
import type { Product, ProductCategory } from '@/types';
vi.mock('@/contexts/StoreContext', () => ({ useStore: () => ({ noteOptions: [] }) }));
afterEach(cleanup);
const category: ProductCategory = { id: 'pizza', name: 'Pizzas', pizzaSizes: [{ id: 'M', name: 'M (6 Fatias)', maxFlavors: 2 }] };
const products: Product[] = ['Portuguesa', 'Calabresa'].map((name, i) => ({ id: `p${i}`, name, categoryId: 'pizza', price: 50 + i * 10, type: 'unit', unit: 'un', stock: 0, loyaltyEligible: false, controlStock: false, pizzaSizes: [{ id: 'M', name: 'M (6 Fatias)', maxFlavors: 2, price: 50 + i * 10, active: true }] }));
function open() {
 const onComplete = vi.fn(), onBack = vi.fn();
 const view = render(<PizzaOrderStep category={category} products={products} initialProduct={products[0]} onComplete={onComplete} onBack={onBack} />);
 return { ...view, onComplete, onBack };
}
describe('pizza stages', () => {
 it('disables PRÓXIMO: SABORES when 1 sabor is selected and allows continuing directly', () => {
  const { onComplete } = open();
  expect(screen.queryByRole('region', { name: 'Lista de sabores' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'PRÓXIMO: SABORES' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '2 sabores' }));
  expect(screen.getByRole('button', { name: 'PRÓXIMO: SABORES' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '1 sabor' }));
  expect(screen.getByRole('button', { name: 'PRÓXIMO: SABORES' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'CONTINUAR · R$ 50,00' }));
  expect(onComplete.mock.calls[0][0].basePrice).toBe(50);
  expect(onComplete.mock.calls[0][0].mode).toBe('customize');
 });
 it('preserves size, count and flavors on return and keeps highest-price completion', () => {
  const { onComplete, onBack } = open();
  fireEvent.click(screen.getByRole('button', { name: '2 sabores' }));
  fireEvent.click(screen.getByRole('button', { name: 'PRÓXIMO: SABORES' }));
  expect(screen.getByRole('button', { name: 'ESCOLHA 1 SABOR(ES)' })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Calabresa' }));
  fireEvent.click(screen.getByRole('button', { name: 'VOLTAR' }));
  expect(screen.getByRole('button', { name: '2 sabores' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('region', { name: 'Lista de sabores' })).not.toBeInTheDocument();
  expect(onBack).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'PRÓXIMO: SABORES' }));
  expect(screen.getByRole('checkbox', { name: 'Calabresa' })).toHaveAttribute('data-state', 'checked');
  fireEvent.click(screen.getByRole('button', { name: 'CONTINUAR · R$ 60,00' }));
  expect(onComplete.mock.calls[0][0].basePrice).toBe(60);
 });
 it('first-stage back returns to products and a new product resets the stage', () => {
  const { onComplete, onBack, rerender } = open();
  fireEvent.click(screen.getByRole('button', { name: 'VOLTAR' }));
  expect(onBack).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '2 sabores' }));
  fireEvent.click(screen.getByRole('button', { name: 'PRÓXIMO: SABORES' }));
  rerender(<PizzaOrderStep category={category} products={products} initialProduct={products[1]} onComplete={onComplete} onBack={onBack} />);
  expect(screen.getByRole('button', { name: 'PRÓXIMO: SABORES' })).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Lista de sabores' })).not.toBeInTheDocument();
 });
 it('preserves exclusive single-flavor customization without a list stage', () => {
  const product = { ...products[0], pizzaSizes: [{ ...products[0].pizzaSizes![0], maxFlavors: 1 }] };
  render(<PizzaOrderStep category={category} products={[product]} initialProduct={product} onComplete={vi.fn()} onBack={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'PRÓXIMO: SABORES' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'OK · R$ 50,00' })).toBeInTheDocument();
 });
});
