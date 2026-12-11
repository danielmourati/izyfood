import { supabase } from '@/integrations/supabase/client';
import { compressLogo } from '@/lib/logo-image';
import { withTimeout } from '@/lib/with-timeout';

/** Upload first, keep the existing logo until a tenant-scoped update is confirmed. */
export async function uploadTenantLogo(tenantId: string, file: File) {
  const image = await compressLogo(file);
  const path = `${tenantId}/logo-${crypto.randomUUID()}.${image.type === 'image/webp' ? 'webp' : 'png'}`;
  const storage = supabase.storage.from('tenant-assets');
  const uploaded = await withTimeout(storage.upload(path, image, { upsert: false, contentType: image.type, cacheControl: '3600' }), 30000);
  if (uploaded.error) throw new Error(`Não foi possível enviar o logo: ${uploaded.error.message}`);
  const cleanup = async () => {
    try { await withTimeout(storage.remove([path]), 5000); } catch { /* Only this new file is eligible for cleanup. */ }
  };
  const signed = await withTimeout(storage.createSignedUrl(path, 60 * 60 * 24 * 365 * 10), 15000);
  if (signed.error || !signed.data?.signedUrl) {
    await cleanup();
    throw new Error('Não foi possível obter o endereço do logo. Tente novamente.');
  }
  // A timeout can follow a committed write: never delete an ambiguously saved logo.
  const update = await withTimeout(supabase.from('tenants').update({ logo: signed.data.signedUrl }).eq('id', tenantId).select('id').single(), 15000);
  if (update.error || !update.data) {
    await cleanup();
    throw new Error('Não foi possível salvar o logo. Verifique seu acesso de administrador e tente novamente.');
  }
  return { url: signed.data.signedUrl, bytes: image.size };
}
