import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MasterPasswordConfirmModal } from '@/components/MasterPasswordConfirmModal';
import { MASTER_PASSWORD_NOT_CONFIGURED_REASON, hashMasterPassword } from '@/lib/master-password';
import { requiresMasterPasswordForDeletion, UNSENT_DELETION_REASON } from '@/lib/order-permissions';

const TENANT_ID = 'tenant-modal-1';
const PASSWORD_PLACEHOLDER = 'Digite a Senha Mestra (não é a senha de login)...';

/** store_settings.print_settings.master_password_hash da loja sob teste. */
const db = vi.hoisted(() => ({ masterHash: null as string | null }));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      name: 'Ana',
      email: 'ana@loja.com',
      tenantId: TENANT_ID,
      role: 'admin',
      slug: 'loja-teste',
    },
    isAdmin: true,
  }),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'store_settings') {
        return {
          select: () => ({
            eq: () => ({
              limit: () => ({
                maybeSingle: async () => ({
                  data: db.masterHash
                    ? { id: 'st-1', tenant_id: TENANT_ID, print_settings: { master_password_hash: db.masterHash } }
                    : null,
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return {};
    },
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

function renderModal(onAuthorized: ReturnType<typeof vi.fn>, onClose: ReturnType<typeof vi.fn>, items = [{ printed: true }]) {
  return render(
    <MasterPasswordConfirmModal
      open
      authorizationRequired={requiresMasterPasswordForDeletion(items)}
      onClose={onClose}
      title="Confirmar Exclusão de Item"
      description="Informe a Senha Mestra do estabelecimento para autorizar a exclusão deste item."
      summaryText="1x Pizza Pequena (P) - Calabresa — R$ 25,00"
      target="item"
      entityId="order-1"
      confirmButtonLabel="Confirmar Exclusão do Item"
      onAuthorized={onAuthorized}
    />,
  );
}

describe('Modal de Senha Mestra só aparece quando configurada', () => {
  beforeEach(() => {
    localStorage.clear();
    db.masterHash = null;
    vi.clearAllMocks();
  });

  it('autoriza direto, sem mostrar o modal, quando a Senha Mestra não está configurada', async () => {
    const onAuthorized = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    renderModal(onAuthorized, onClose);

    await waitFor(() =>
      expect(onAuthorized).toHaveBeenCalledWith({ reason: MASTER_PASSWORD_NOT_CONFIGURED_REASON, authorizedByPassword: false }),
    );
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByPlaceholderText(PASSWORD_PLACEHOLDER)).toBeNull();
    expect(screen.queryByText('Senha Mestra de Exclusão *')).toBeNull();
  });

  it('mostra o modal pedindo a Senha Mestra quando ela já está configurada', async () => {
    db.masterHash = 'hash-configurada';
    const onAuthorized = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    renderModal(onAuthorized, onClose);

    await screen.findByPlaceholderText(PASSWORD_PLACEHOLDER);
    expect(onAuthorized).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('exclui item novo sem autorização por senha mesmo com Senha Mestra configurada', async () => {
    db.masterHash = 'hash-configurada';
    const onAuthorized = vi.fn();
    const onClose = vi.fn();
    renderModal(onAuthorized, onClose, [{ printed: false }]);
    await waitFor(() => expect(onAuthorized).toHaveBeenCalledWith({
      reason: UNSENT_DELETION_REASON, authorizedByPassword: false,
    }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('exclui pedido com todos os itens novos sem autorização por senha', async () => {
    db.masterHash = 'hash-configurada';
    const onAuthorized = vi.fn();
    renderModal(onAuthorized, vi.fn(), [{ printed: false }, { printed: false }]);
    await waitFor(() => expect(onAuthorized).toHaveBeenCalledWith({
      reason: UNSENT_DELETION_REASON, authorizedByPassword: false,
    }));
  });

  it('pedido misto não é excluído sem autorização quando a Senha Mestra está configurada', async () => {
    db.masterHash = 'hash-configurada';
    const onAuthorized = vi.fn();
    renderModal(onAuthorized, vi.fn(), [{ printed: false }, { printed: true }]);
    await screen.findByPlaceholderText(PASSWORD_PLACEHOLDER);
    expect(onAuthorized).not.toHaveBeenCalled();
  });

  it('senha incorreta não autoriza exclusão de item enviado', async () => {
    db.masterHash = await hashMasterPassword(TENANT_ID, 'Mestra@2026');
    const onAuthorized = vi.fn();
    renderModal(onAuthorized, vi.fn());
    fireEvent.change(await screen.findByPlaceholderText(PASSWORD_PLACEHOLDER), { target: { value: 'Errada@2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Exclusão do Item' }));
    await screen.findByRole('alert');
    expect(onAuthorized).not.toHaveBeenCalled();
  });

  it('senha correta autoriza exclusão de item enviado e identifica autorização real', async () => {
    db.masterHash = await hashMasterPassword(TENANT_ID, 'Mestra@2026');
    const onAuthorized = vi.fn();
    renderModal(onAuthorized, vi.fn());
    fireEvent.change(await screen.findByPlaceholderText(PASSWORD_PLACEHOLDER), { target: { value: 'Mestra@2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Exclusão do Item' }));
    await waitFor(() => expect(onAuthorized).toHaveBeenCalledWith({ reason: '', authorizedByPassword: true }));
  });
});
