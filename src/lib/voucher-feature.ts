export const VOUCHER_ENABLED_TENANTS = ['piauai'] as const;

export const PIAUAI_VOUCHER_LOSS_DISCLAIMER =
  'AVISO: A loja não se responsabiliza pela perda ou extravio desta comanda. Sem a apresentação, não será possível retirar ou repor o item.';

/**
 * Habilita o módulo de Fichas de Consumação apenas para os tenants configurados (piloto: piauai).
 */
export function isVouchersEnabled(tenantSlug?: string | null): boolean {
  if (!tenantSlug) return false;
  const normalized = tenantSlug.trim().toLowerCase();
  return (VOUCHER_ENABLED_TENANTS as readonly string[]).includes(normalized);
}

/**
 * Resolve se o módulo de Fichas está habilitado pelo slug da rota ativa ou pelo tenant do usuário
 * (cobre admins/superadmins inspecionando /:slug mesmo quando user.tenantSlug é 'default').
 */
export function isVouchersEnabledForContext(
  routeSlug?: string | null,
  userTenantSlug?: string | null,
): boolean {
  return isVouchersEnabled(routeSlug) || isVouchersEnabled(userTenantSlug);
}

/**
 * Define o layout minimalista da ficha de consumação de piauai:
 * nome da loja + data/hora em fonte normal, nome do produto em fonte dupla e aviso de perda no rodapé.
 */
export function usesMinimalPiauaiVoucherLayout(tenantSlug?: string | null): boolean {
  return tenantSlug?.trim().toLowerCase() === 'piauai';
}
