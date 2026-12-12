export const OFFLINE_FIRST_ALL_TENANTS = false;
export const OFFLINE_FIRST_PILOT_TENANTS = ['loja-padrao'] as const;

/**
 * Determina se a arquitetura Offline-First completa (Service Worker, IndexedDB
 * isolado por tenant, SyncOutbox e guardas de caixa) está habilitada para o slug.
 */
export function isOfflineFirstEnabled(tenantSlug?: string | null): boolean {
  if (OFFLINE_FIRST_ALL_TENANTS) return true;
  if (!tenantSlug) return false;
  const normalized = tenantSlug.trim().toLowerCase();
  return (OFFLINE_FIRST_PILOT_TENANTS as readonly string[]).includes(normalized);
}

/**
 * Preserva o comportamento existente do tenant 'zezinho' (OrderOutbox)
 * enquanto habilita a fila durável de pedidos para o piloto Offline-First.
 */
export function usesDurableOrderOutbox(tenantSlug?: string | null): boolean {
  if (!tenantSlug) return isOfflineFirstEnabled(tenantSlug);
  const normalized = tenantSlug.trim().toLowerCase();
  return normalized === 'zezinho' || isOfflineFirstEnabled(normalized);
}
