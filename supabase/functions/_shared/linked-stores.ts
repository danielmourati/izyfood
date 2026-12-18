export const LINKED_STORE_GROUPS = [
  ['pizzaria-oasis', 'churrascaria-oasis'],
] as const;

function normalizeSlug(slug?: string | null): string {
  return String(slug || '').trim().toLowerCase();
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

export function areStoresLinked(slugA?: string | null, slugB?: string | null): boolean {
  const a = normalizeSlug(slugA);
  const b = normalizeSlug(slugB);
  if (!a || !b || a === b) return false;
  return getLinkedPartnerSlug(a) === b;
}
