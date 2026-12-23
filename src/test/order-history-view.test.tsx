import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Pedidos from '@/pages/Pedidos';

const mocks = vi.hoisted(() => ({ setOrders: vi.fn(), freeTable: vi.fn(), from: vi.fn() }));
vi.mock('@/contexts/StoreContext', () => ({ useStore: () => mocks }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { name: 'Atendente' } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from } }));
vi.mock('@/components/MasterPasswordConfirmModal', () => ({ MasterPasswordConfirmModal: () => null }));
vi.mock('@/hooks/use-order-history', () => ({
  ORDER_HISTORY_PAGE_SIZE: 50,
  useOrderHistory: () => ({ data: { count: 1, orders: [{
    id: 'abcdef-1', orderType: 'mesa', status: 'finalizado', tableNumber: 4,
    createdAt: '2026-12-23T01:00:00Z', openedByName: 'Ana', total: 53.9,
    items: [{ id: 'item-1', productId: 'removed-product', name: 'Pizza Frango', quantity: 1,
      price: 53.9, subtotal: 53.9, otherNotes: 'Sem cebola',
      selectedComplements: [{ name: 'Queijo extra', price: 0, quantity: 1, classification: 'additional' }] }],
  }] }, isFetching: false, refetch: vi.fn() }),
}));

describe('consulta de pedido finalizado', () => {
  it('exibe os itens e observações históricos sem editar, cancelar ou gravar dados', () => {
    render(<Pedidos />);
    fireEvent.click(screen.getByRole('button', { name: 'Visualizar pedido #abcdef' }));
    const dialog = screen.getByRole('dialog', { name: 'Pedido #abcdef' });
    expect(within(dialog).getByText('Pizza Frango')).toBeInTheDocument();
    expect(within(dialog).getByText('Sem cebola')).toBeInTheDocument();
    expect(within(dialog).getByText(/Queijo extra/)).toBeInTheDocument();
    expect(within(dialog).getByText('finalizado')).toBeInTheDocument();
    expect(within(dialog).getByText('Total: R$ 53,90')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cancelar$/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /^Fechar$/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.setOrders).not.toHaveBeenCalled();
    expect(mocks.freeTable).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });
});