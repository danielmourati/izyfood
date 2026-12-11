import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ compress: vi.fn(), upload: vi.fn(), signed: vi.fn(), remove: vi.fn(), update: vi.fn(), eq: vi.fn(), single: vi.fn() }));
vi.mock('@/lib/logo-image', () => ({ compressLogo: m.compress }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
 storage: { from: () => ({ upload: m.upload, createSignedUrl: m.signed, remove: m.remove }) },
 from: () => ({ update: (value: unknown) => { m.update(value); return { eq: (...args: unknown[]) => { m.eq(...args); return { select: () => ({ single: m.single }) }; } }; } }),
} }));
import { uploadTenantLogo } from '@/lib/tenant-logo';
beforeEach(() => {
 vi.clearAllMocks();
 m.compress.mockResolvedValue(new File(['compressed'], 'logo.webp', { type: 'image/webp' }));
 m.upload.mockResolvedValue({ error: null }); m.signed.mockResolvedValue({ data: { signedUrl: 'https://example.invalid/logo' }, error: null });
 m.single.mockResolvedValue({ data: { id: 'tenant-a' }, error: null }); m.remove.mockResolvedValue({ error: null });
});
describe('tenant logo upload', () => {
 it('uploads only compressed data and confirms the tenant-scoped save', async () => {
  const result = await uploadTenantLogo('tenant-a', new File(['source'], 'logo.png', { type: 'image/png' }));
  expect(m.upload).toHaveBeenCalledWith(expect.stringMatching(/^tenant-a\/logo-.*\.webp$/), expect.objectContaining({ name: 'logo.webp' }), expect.objectContaining({ upsert: false, contentType: 'image/webp' }));
  expect(m.eq).toHaveBeenCalledWith('id', 'tenant-a');
  expect(result.url).toBe('https://example.invalid/logo');
  expect(m.remove).not.toHaveBeenCalled();
 });
 it('never changes the current logo if upload fails', async () => {
  m.upload.mockResolvedValue({ error: { message: 'connection failed' } });
  await expect(uploadTenantLogo('tenant-a', new File([], 'logo.png'))).rejects.toThrow('connection failed');
  expect(m.update).not.toHaveBeenCalled();
 });
 it('cleans only the new image if URL generation fails', async () => {
  m.signed.mockResolvedValue({ error: { message: 'denied' } });
  await expect(uploadTenantLogo('tenant-a', new File([], 'logo.png'))).rejects.toThrow('endereço');
  expect(m.remove).toHaveBeenCalledWith([m.upload.mock.calls[0][0]]);
  expect(m.update).not.toHaveBeenCalled();
 });
 it('does not report success for an unconfirmed or denied tenant update', async () => {
  m.single.mockResolvedValue({ data: null, error: null });
  await expect(uploadTenantLogo('tenant-a', new File([], 'logo.png'))).rejects.toThrow('salvar');
  expect(m.remove).toHaveBeenCalledWith([m.upload.mock.calls[0][0]]);
 });
});
