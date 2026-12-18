import { describe, expect, it, vi } from 'vitest';
import {
  areStoresLinked,
  clearLegacyTenantCaches,
  getLinkedPartnerSlug,
  getLinkedStoreGroup,
  getLinkedStoreInfo,
  resolveSwitchDestinationPath,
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
});
