import { describe, it, expect } from 'vitest';
import { requiresMasterPasswordForDeletion } from '@/lib/order-permissions';

describe('Senha Mestra após envio', () => {
  it('item novo não requer senha', () => {
    expect(requiresMasterPasswordForDeletion([{ printed: false }])).toBe(false);
  });
  it('item enviado requer senha independentemente de permissões', () => {
    expect(requiresMasterPasswordForDeletion([{ printed: true }])).toBe(true);
  });
  it('pedido vazio não requer senha', () => {
    expect(requiresMasterPasswordForDeletion([])).toBe(false);
  });
  it('pedido apenas com itens novos não requer senha', () => {
    expect(requiresMasterPasswordForDeletion([{ printed: false }, {}])).toBe(false);
  });
  it('pedido misto requer senha para exclusão total', () => {
    expect(requiresMasterPasswordForDeletion([{ printed: false }, { printed: true }])).toBe(true);
  });
});