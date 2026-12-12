import { isOfflineFirstEnabled } from '@/lib/offline-feature';

export const OFFLINE_USER_KEY = 'izyfood_offline_user_v1';
export const CACHED_USER_KEY = 'izyfood_cached_user';

type StorageReadLike = Pick<Storage, 'getItem'>;

function parseValidOfflineUser<T extends { id?: string; tenantId?: string; tenantSlug?: string }>(
  raw: string | null,
  userId?: string,
): T | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as T;
    if (!parsed?.id) return null;
    if (userId && parsed.id !== userId) return null;
    if (!parsed.tenantId || parsed.tenantId === 'default') return null;
    if (!isOfflineFirstEnabled(parsed.tenantSlug)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Lê o snapshot offline do usuário autenticado (prioriza chave dedicada Offline-First,
 * com fallback para izyfood_cached_user para sessões já logadas antes da atualização).
 */
export function readOfflineUserSnapshot<T extends { id?: string; tenantId?: string; tenantSlug?: string }>(
  storage: StorageReadLike,
  userId?: string,
): T | null {
  return (
    parseValidOfflineUser<T>(storage.getItem(OFFLINE_USER_KEY), userId) ||
    parseValidOfflineUser<T>(storage.getItem(CACHED_USER_KEY), userId)
  );
}

/**
 * Indica se a consulta inicial de perfil/vínculo de tenant no Supabase trouxe
 * resposta utilizável (em vez de falha silenciosa de rede `{ data: null, error }`).
 */
export function hasUsableSupabaseMemberResponse(res: {
  profileErr?: unknown;
  rolesErr?: unknown;
  memberErr?: unknown;
  hasMember: boolean;
}): boolean {
  if (res.memberErr) return false;
  if (!res.hasMember && (res.profileErr || res.rolesErr)) return false;
  return true;
}
