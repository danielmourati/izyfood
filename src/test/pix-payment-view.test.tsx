import { useState } from 'react';
import { fireEvent, render, screen, cleanup, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PixPaymentView } from '@/components/PixPaymentView';
import { formatBRLInput } from '@/lib/utils';

afterEach(cleanup);

function Form() {
  const [value, setValue] = useState(formatBRLInput(28));
  return <PixPaymentView value={value} remaining={28} onValueChange={setValue} onBack={vi.fn()} onConfirm={vi.fn()} />;
}

describe('Entrada de pagamento PIX', () => {
  it('foca e seleciona o saldo preenchido ao abrir', async () => {
    render(<Form />);
    const input = screen.getByLabelText('Valor no PIX') as HTMLInputElement;
    await waitFor(() => expect(input).toHaveFocus());
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(input).toHaveValue(formatBRLInput(28));
  });

  it.each([2, 5, 10, 20, 50, 100])('preenche R$ %s com o atalho', amount => {
    render(<Form />);
    fireEvent.click(screen.getByRole('button', { name: `${amount},00` }));
    expect(screen.getByLabelText('Valor no PIX')).toHaveValue(formatBRLInput(amount));
  });

  it('soma com Shift e permite limpar e restaurar o saldo', () => {
    render(<Form />);
    fireEvent.click(screen.getByRole('button', { name: '2,00' }), { shiftKey: true });
    expect(screen.getByLabelText('Valor no PIX')).toHaveValue(formatBRLInput(30));
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(screen.getByLabelText('Valor no PIX')).toHaveValue(formatBRLInput(0));
    fireEvent.click(screen.getByRole('button', { name: /Faltando/ }));
    expect(screen.getByLabelText('Valor no PIX')).toHaveValue(formatBRLInput(28));
  });
});