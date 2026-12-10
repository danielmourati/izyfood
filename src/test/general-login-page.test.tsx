import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import Login from '@/pages/Login';
const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ login }) }));
const stores = [{ id: 'a', name: 'Loja A', slug: 'a' }, { id: 'b', name: 'Loja B', slug: 'b' }];
const open = () => render(<HelmetProvider><MemoryRouter><Login /></MemoryRouter></HelmetProvider>);
const credentials = () => {
  fireEvent.change(screen.getByLabelText('E-mail', { exact: true }), { target: { value: 'test@example.com' } });
  fireEvent.change(screen.getByLabelText('Senha', { exact: true }), { target: { value: 'test-password' } });
};
beforeEach(() => { cleanup(); login.mockReset(); });
describe('general login choice lifecycle', () => {
  it('revalidates the chosen store with credentials and clears the password on denial', async () => {
    login.mockResolvedValueOnce({ success: false, stores }).mockResolvedValueOnce({ success: false, error: 'Credenciais inválidas' });
    open(); credentials(); fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Loja B' }));
    await waitFor(() => expect(login).toHaveBeenLastCalledWith('test@example.com', 'test-password', undefined, 'b'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Credenciais inválidas');
    expect(screen.getByLabelText('Senha', { exact: true })).toHaveValue('');
    expect(screen.queryByRole('region', { name: 'Escolher loja' })).not.toBeInTheDocument();
  });
  it('clears the temporary password and choices when canceling', async () => {
    login.mockResolvedValue({ success: false, stores }); open(); credentials();
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Voltar ao login' }));
    expect(screen.getByLabelText('Senha', { exact: true })).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Loja A' })).not.toBeInTheDocument();
  });
  it('invalidates choices and clears the password after changing the email', async () => {
    login.mockResolvedValue({ success: false, stores }); open(); credentials();
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByRole('button', { name: 'Loja A' });
    fireEvent.change(screen.getByLabelText('E-mail', { exact: true }), { target: { value: 'other@example.com' } });
    expect(screen.getByLabelText('Senha', { exact: true })).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Loja A' })).not.toBeInTheDocument();
  });
});
