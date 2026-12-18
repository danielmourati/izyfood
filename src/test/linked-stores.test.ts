import { describe, expect, it, vi } from 'vitest';
import {
  areStoresLinked,
  clearLegacyTenantCaches,
  clearLinkedStoreSessions,
  getAllLinkedStoreSessions,
  getLinkedPartnerSlug,
  getLinkedStoreGroup,
  getLinkedStoreInfo,
  getLinkedStoreSession,
  removeLinkedStoreSession,
  resolveSwitchDestinationPath,
  saveLinkedStoreSession,
} from '@/lib/linked-stores';

describe('linked-stores helpers (pizzaria-oasis <-> churrascaria-oasis)', () => {
  it('links pizzaria-oasis and churrascaria-oasis case-insensitively and excludes other tenants', () => {
    expect(getLinkedPartnerSlug('pizzaria-oasis')).toBe('churrascaria-oasis');
    expect(getLinkedPartnerSlug('  CHURRASCARIA-OASIS ')).toBe('pizzaria-oasis');
    expect(getLinkedPartnerSlug('piauai')).toBeNull();
    expect(getLinkedPartnerSlug('loja-padrao')).toBeNull();
    expect(getLinkedPartnerSlug(null)).toBeNull();

    expect(areStoresLinked('pizzaria-oasis', 'churrascaria-oasis')).toBe(true);
    expect(areStoresLinked('churrascaria-oasis', 'PIZZARIA-OASIS')).toBe(true);
    expect(areStoresLinked('pizzaria-oasis', 'pizzaria-oasis')).toBe(false);
    expect(areStoresLinked('pizzaria-oasis', 'piauai')).toBe(false);

    expect(getLinkedStoreGroup('pizzaria-oasis').map(s => s.slug)).toEqual([
      'pizzaria-oasis',
      'churrascaria-oasis',
    ]);
    expect(getLinkedStoreGroup('piauai')).toEqual([]);
    expect(getLinkedStoreInfo('churrascaria-oasis')?.shortLabel).toBe('Churrascaria');
  });

  it('preserves safe operational routes when switching stores and falls back to store home otherwise', () => {
    expect(resolveSwitchDestinationPath('/pizzaria-oasis/mesas', 'pizzaria-oasis', 'churrascaria-oasis')).toBe(
      '/churrascaria-oasis/mesas',
    );
    expect(resolveSwitchDestinationPath('/churrascaria-oasis/balcao', 'churrascaria-oasis', 'pizzaria-oasis')).toBe(
      '/pizzaria-oasis/balcao',
    );
    expect(resolveSwitchDestinationPath('/pizzaria-oasis/pedidos', 'pizzaria-oasis', 'churrascaria-oasis')).toBe(
      '/churrascaria-oasis/pedidos',
    );
    expect(resolveSwitchDestinationPath('/pizzaria-oasis/caixa', 'pizzaria-oasis', 'churrascaria-oasis')).toBe(
      '/churrascaria-oasis/caixa',
    );
    expect(resolveSwitchDestinationPath('/pizzaria-oasis/configuracoes', 'pizzaria-oasis', 'churrascaria-oasis')).toBe(
      '/churrascaria-oasis',
    );
    expect(resolveSwitchDestinationPath('/pizzaria-oasis', 'pizzaria-oasis', 'churrascaria-oasis')).toBe(
      '/churrascaria-oasis',
    );
  });

  it('clears only shared tenant caches without touching per-device printer preferences', () => {
    const map = new Map<string, string>([
      ['izy_products', '[]'],
      ['izy_orders', '[]'],
      ['izy_tables', '[]'],
      ['izyfood_cached_user', '{}'],
      ['print_settings_tenant-123', '{}'],
      ['enable_printer_device_user1', 'true'],
    ]);
    const removeItem = vi.fn((k: string) => { map.delete(k); });

    clearLegacyTenantCaches({ removeItem });

    expect(map.has('izy_products')).toBe(false);
    expect(map.has('izy_orders')).toBe(false);
    expect(map.has('izy_tables')).toBe(false);
    expect(map.has('izyfood_cached_user')).toBe(false);
    expect(map.has('print_settings_tenant-123')).toBe(true);
    expect(map.has('enable_printer_device_user1')).toBe(true);
  });

  it('stores, isolates, removes, and clears vaulted linked-store sessions safely', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
      removeItem: (k: string) => { map.delete(k); },
    };

    saveLinkedStoreSession(
      { email: 'Diogo@Gmail.com', slug: 'pizzaria-oasis', access_token: 'a1', refresh_token: 'r1' },
      storage,
    );
    saveLinkedStoreSession(
      { email: 'diogo@gmail.com', slug: 'churrascaria-oasis', access_token: 'a2', refresh_token: 'r2' },
      storage,
    );

    expect(getLinkedStoreSession('diogo@gmail.com', 'pizzaria-oasis', storage)?.access_token).toBe('a1');
    expect(getLinkedStoreSession('DIOGO@gmail.com', 'CHURRASCARIA-OASIS', storage)?.refresh_token).toBe('r2');
    expect(getAllLinkedStoreSessions(storage)).toHaveLength(2);

    // Non-linked slugs and internal emails are ignored
    saveLinkedStoreSession(
      { email: 'diogo@gmail.com', slug: 'piauai', access_token: 'x', refresh_token: 'y' },
      storage,
    );
    saveLinkedStoreSession(
      { email: 'abc@login.izyfood.internal', slug: 'pizzaria-oasis', access_token: 'x', refresh_token: 'y' },
      storage,
    );
    expect(getAllLinkedStoreSessions(storage)).toHaveLength(2);
    expect(getLinkedStoreSession('diogo@gmail.com', 'piauai', storage)).toBeNull();
    expect(getLinkedStoreSession('diogo@gmail.com', 'pizzaria-oasis', storage)?.access_token).toBe('a1');

    // Removing one slug leaves the other intact
    removeLinkedStoreSession('pizzaria-oasis', storage);
    expect(getLinkedStoreSession('diogo@gmail.com', 'pizzaria-oasis', storage)).toBeNull();
    expect(getLinkedStoreSession('diogo@gmail.com', 'churrascaria-oasis', storage)?.access_token).toBe('a2');

    // Single-user isolation: saving for a second email wipes previous user entries
    saveLinkedStoreSession(
      { email: 'maria@gmail.com', slug: 'pizzaria-oasis', access_token: 'm1', refresh_token: 'mr1' },
      storage,
    );
    expect(getLinkedStoreSession('diogo@gmail.com', 'churrascaria-oasis', storage)).toBeNull();
    expect(getLinkedStoreSession('maria@gmail.com', 'pizzaria-oasis', storage)?.access_token).toBe('m1');
    expect(getAllLinkedStoreSessions(storage)).toHaveLength(1);

    clearLinkedStoreSessions(storage);
    expect(getAllLinkedStoreSessions(storage)).toEqual([]);
  });
});
