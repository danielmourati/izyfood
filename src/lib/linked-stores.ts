export interface LinkedStoreInfo {
  slug: string;
  label: string;
  shortLabel: string;
}

export const LINKED_SESSIONS_STORAGE_KEY = 'izyfood_linked_store_sessions';

export interface LinkedStoreSessionEntry {
  email: string;
  slug: string;
  access_token: string;
  refresh_token: string;
  savedAt: number;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function getDefaultStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : undefined;
}

function normalizeEmail(email?: string | null): string {
  return String(email || '').trim().toLowerCase();
}

function readLinkedSessionMap(storage?: StorageLike): Record<string, LinkedStoreSessionEntry> {
  const target = getDefaultStorage(storage);
  if (!target) return {};
  try {
    const raw = target.getItem(LINKED_SESSIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, LinkedStoreSessionEntry> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const entry = value as Partial<LinkedStoreSessionEntry> | null;
      if (
        entry &&
        typeof entry.email === 'string' &&
        typeof entry.slug === 'string' &&
        typeof entry.access_token === 'string' &&
        typeof entry.refresh_token === 'string' &&
        entry.email.trim() &&
        entry.slug.trim() &&
        entry.access_token &&
        entry.refresh_token
      ) {
        const cleanSlug = normalizeSlug(entry.slug);
        result[normalizeSlug(key) || cleanSlug] = {
          email: normalizeEmail(entry.email),
          slug: cleanSlug,
          access_token: entry.access_token,
          refresh_token: entry.refresh_token,
          savedAt: typeof entry.savedAt === 'number' ? entry.savedAt : Date.now(),
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeLinkedSessionMap(
  map: Record<string, LinkedStoreSessionEntry>,
  storage?: StorageLike,
): void {
  const target = getDefaultStorage(storage);
  if (!target) return;
  try {
    if (Object.keys(map).length === 0) {
      target.removeItem(LINKED_SESSIONS_STORAGE_KEY);
    } else {
      target.setItem(LINKED_SESSIONS_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage quota or access errors
  }
}

export function saveLinkedStoreSession(
  entry: Omit<LinkedStoreSessionEntry, 'savedAt'>,
  storage?: StorageLike,
): void {
  const email = normalizeEmail(entry.email);
  const slug = normalizeSlug(entry.slug);
  if (
    !email ||
    email.endsWith('@login.izyfood.internal') ||
    !getLinkedPartnerSlug(slug) ||
    !entry.access_token ||
    !entry.refresh_token
  ) {
    return;
  }
  const existing = readLinkedSessionMap(storage);
  const next: Record<string, LinkedStoreSessionEntry> = {};
  for (const [key, item] of Object.entries(existing)) {
    if (item.email === email) {
      next[key] = item;
    }
  }
  next[slug] = {
    email,
    slug,
    access_token: entry.access_token,
    refresh_token: entry.refresh_token,
    savedAt: Date.now(),
  };
  writeLinkedSessionMap(next, storage);
}

export function getLinkedStoreSession(
  email: string,
  slug: string,
  storage?: StorageLike,
): LinkedStoreSessionEntry | null {
  const cleanEmail = normalizeEmail(email);
  const cleanSlug = normalizeSlug(slug);
  if (!cleanEmail || !cleanSlug) return null;
  const map = readLinkedSessionMap(storage);
  const entry = map[cleanSlug];
  if (!entry || entry.email !== cleanEmail || !entry.access_token || !entry.refresh_token) {
    return null;
  }
  return entry;
}

export function removeLinkedStoreSession(slug: string, storage?: StorageLike): void {
  const cleanSlug = normalizeSlug(slug);
  if (!cleanSlug) return;
  const map = readLinkedSessionMap(storage);
  if (!(cleanSlug in map)) return;
  delete map[cleanSlug];
  writeLinkedSessionMap(map, storage);
}

export function getAllLinkedStoreSessions(storage?: StorageLike): LinkedStoreSessionEntry[] {
  return Object.values(readLinkedSessionMap(storage));
}

export function clearLinkedStoreSessions(storage?: StorageLike): void {
  const target = getDefaultStorage(storage);
  if (!target) return;
  try {
    target.removeItem(LINKED_SESSIONS_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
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
