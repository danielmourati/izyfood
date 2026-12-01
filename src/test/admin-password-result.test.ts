import { describe, expect, it, vi, beforeEach } from 'vitest';
import { adminPasswordMismatch } from '../../supabase/functions/verify-admin-password/result';
import { verifyTenantAdminPassword } from '@/lib/order-permissions';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke } },
}));

describe('Admin password validation', () => {
  beforeEach(() => invoke.mockReset());

  it('returns an explicit denial without reporting an HTTP authentication failure', async () => {
    const response = adminPasswordMismatch({ 'Access-Control-Allow-Origin': '*' });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data).toEqual({ success: false, error: 'Senha de administrador incorreta' });
    invoke.mockResolvedValue({ data, error: null });
    expect(await verifyTenantAdminPassword('different-master-password')).toEqual({ ok: false });
  });

  it('authorizes only an explicit successful server validation', async () => {
    invoke.mockResolvedValue({ data: { success: true, admin_name: 'Admin' }, error: null });
    expect(await verifyTenantAdminPassword('valid-test-password')).toEqual({ ok: true, adminName: 'Admin' });
  });

  it('does not authorize when the service fails', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('Unavailable') });
    expect(await verifyTenantAdminPassword('test-password')).toEqual({ ok: false });
  });
});