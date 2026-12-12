export const VOUCHER_ENABLED_TENANTS = ['piauai'] as const;

/**
 * Habilita o módulo de Fichas de Consumação apenas para os tenants configurados (piloto: piauai).
 */
export function isVouchersEnabled(tenantSlug?: string | null): boolean {
  if (!tenantSlug) return false;
  const normalized = tenantSlug.trim().toLowerCase();
  return (VOUCHER_ENABLED_TENANTS as readonly string[]).includes(normalized);
}
