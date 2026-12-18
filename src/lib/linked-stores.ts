export interface LinkedStoreInfo {
  slug: string;
  label: string;
  shortLabel: string;
}

export const LINKED_STORE_GROUPS = [
  ['pizzaria-oasis', 'churrascaria-oasis'],
] as const;

export const LINKED_STORE_META: Record<string, LinkedStoreInfo> = {
  'pizzaria-oasis': {
    slug: 'pizzaria-oasis',
    label: 'Pizzaria Oásis',
    shortLabel: 'Pizzaria',
  },
  'churrascaria-oasis': {
    slug: 'churrascaria-oasis',
    label: 'Churrascaria Oásis',
    shortLabel: 'Churrascaria',
  },
};

export const LEGACY_TENANT_CACHE_KEYS = [
  'izy_categories',
  'izy_products',
  'izy_orders',
  'izy_tables',
  'izy_customers',
  'izy_suppliers',
  'izy_sales',
  'izy_stock_entries',
  'izy_coupons',
  'izy_note_options',
  'izy_categories_order',
  'izy_category_pizza_configs',
  'izy_products_order',
  'izy_product_flavor_limits',
  'izy_inactive_products',
  'izyfood_cached_user',
] as const;

const SAFE_SWITCH_SUBROUTES = ['/mesas', '/balcao', '/pedidos', '/caixa'] as const;

function normalizeSlug(slug?: string | null): string {
  return String(slug || '').trim().toLowerCase();
}

export function getLinkedStoreInfo(slug?: string | null): LinkedStoreInfo | null {
  const key = normalizeSlug(slug);
  return key ? LINKED_STORE_META[key] || null : null;
}

export function getLinkedPartnerSlug(slug?: string | null): string | null {
  const key = normalizeSlug(slug);
  if (!key) return null;
  for (const group of LINKED_STORE_GROUPS) {
    if (group[0] === key) return group[1];
    if (group[1] === key) return group[0];
  }
  return null;
}

export function getLinkedStoreGroup(slug?: string | null): LinkedStoreInfo[] {
  const key = normalizeSlug(slug);
  if (!key) return [];
  for (const group of LINKED_STORE_GROUPS) {
    if (group.includes(key as (typeof group)[number])) {
      return group.map(s => LINKED_STORE_META[s] || { slug: s, label: s, shortLabel: s });
    }
  }
  return [];
}

export function areStoresLinked(slugA?: string | null, slugB?: string | null): boolean {
  const a = normalizeSlug(slugA);
  const b = normalizeSlug(slugB);
  if (!a || !b || a === b) return false;
  return getLinkedPartnerSlug(a) === b;
}

export function resolveSwitchDestinationPath(
  currentPathname: string,
  currentSlug: string,
  targetSlug: string,
): string {
  const target = normalizeSlug(targetSlug);
  const current = normalizeSlug(currentSlug);
  const path = String(currentPathname || '').trim();
  const escaped = current.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = current
    ? path.replace(new RegExp(`^/${escaped}(?=/|$)`, 'i'), '') || '/'
    : path || '/';
  const normalizedSub = stripped.toLowerCase();

  for (const route of SAFE_SWITCH_SUBROUTES) {
    if (normalizedSub === route || normalizedSub.startsWith(`${route}/`)) {
      return `/${target}${route}`;
    }
  }
  return `/${target}`;
}

export function clearLegacyTenantCaches(storage?: Pick<Storage, 'removeItem'>): void {
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!target) return;
  for (const key of LEGACY_TENANT_CACHE_KEYS) {
    try {
      target.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
  }
}
