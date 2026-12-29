import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import Login from '@/pages/Login';
import { PlatformCredit, PLATFORM_CREDIT_NAME } from '@/components/PlatformCredit';

const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ login }) }));

beforeEach(() => {
  cleanup();
  login.mockReset();
});

describe('crédito da plataforma', () => {
  it('assina com o nome Carnaúba Code na versão completa', () => {
    render(<PlatformCredit />);
    expect(screen.getByText(`© ${new Date().getFullYear()} Desenvolvido por Carnaúba Code`)).toBeInTheDocument();
    expect(screen.getByText('Powered by Degust')).toBeInTheDocument();
  });

  it('assina com o nome Carnaúba Code na versão enxuta da barra lateral', () => {
    render(<PlatformCredit compact />);
    expect(screen.getByText(/Desenvolvido por/)).toHaveTextContent('Desenvolvido por Carnaúba Code');
  });

  it('mantém o nome do crédito em um único lugar', () => {
    expect(PLATFORM_CREDIT_NAME).toBe('Carnaúba Code');
  });

  it('mostra o crédito na tela de login', () => {
    render(
      <HelmetProvider>
        <MemoryRouter>
          <Login />
        </MemoryRouter>
      </HelmetProvider>,
    );
    expect(screen.getByText(/Desenvolvido por Carnaúba Code/)).toBeInTheDocument();
    expect(screen.queryByText(/Daniel Moura/)).not.toBeInTheDocument();
  });
});
