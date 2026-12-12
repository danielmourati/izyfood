import { beforeEach, describe, expect, it } from 'vitest';
import type { Order, OrderItem } from '@/types';
import {
  OFFLINE_FIRST_ALL_TENANTS,
  OFFLINE_FIRST_PILOT_TENANTS,
  isOfflineFirstEnabled,
  usesDurableOrderOutbox,
} from '@/lib/offline-feature';
import {
  clearTenantOfflineData,
  exportTenantOfflineBackup,
  getOfflineStorageStats,
  loadSnapshot,
  saveSnapshot,
} from '@/lib/offline-db';
import {
  BACKOFF_STEPS_MS,
  SyncOutbox,
  canCloseCashRegister,
  computeBackoffDelayMs,
  isNetworkLikeError,
  isPermanentConflictError,
} from '@/lib/sync-outbox';

const item = (id: string): OrderItem => ({
  id,
  productId: id,
  name: `Item ${id}`,
  price: 25,
  quantity: 1,
  subtotal: 25,
  printed: true,
});

const makeOrder = (id: string, tableNumber?: number): Order => ({
  id,
  orderType: tableNumber ? 'mesa' : 'balcao',
  tableNumber,
  status: 'aberto',
  createdAt: '2026-12-11T12:00:00Z',
  items: [item('p1')],
  total: 25,
  paymentMethod: 'pix',
});

const memoryStorage = () => {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
};

describe('Offline-First feature flag (pilot scoped to loja-padrao)', () => {
  it('enables full offline-first only for pilot tenant loja-padrao by default', () => {
    expect(OFFLINE_FIRST_ALL_TENANTS).toBe(false);
    expect(OFFLINE_FIRST_PILOT_TENANTS).toEqual(['loja-padrao']);
    expect(isOfflineFirstEnabled('loja-padrao')).toBe(true);
    expect(isOfflineFirstEnabled('  LOJA-PADRAO  ')).toBe(true);
    expect(isOfflineFirstEnabled('zezinho')).toBe(false);
    expect(isOfflineFirstEnabled('pastelao-junin')).toBe(false);
    expect(isOfflineFirstEnabled('')).toBe(false);
    expect(isOfflineFirstEnabled(null)).toBe(false);
    expect(isOfflineFirstEnabled(undefined)).toBe(false);
  });

  it('preserves zezinho durable order outbox alongside pilot loja-padrao', () => {
    expect(usesDurableOrderOutbox('zezinho')).toBe(true);
    expect(usesDurableOrderOutbox('loja-padrao')).toBe(true);
    expect(usesDurableOrderOutbox('pastelao-junin')).toBe(false);
  });
});

describe('Tenant-isolated offline storage (offline-db)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('isolates catalog and operational snapshots strictly by tenantId', async () => {
    await saveSnapshot('catalog_snapshots', 'tenant-loja-padrao', 'products', [{ id: 'p-1', name: 'X-Tudo' }]);
    await saveSnapshot('catalog_snapshots', 'tenant-outra', 'products', [{ id: 'p-2', name: 'Pastel' }]);
    await saveSnapshot('operational_snapshots', 'tenant-loja-padrao', 'tables', [{ number: 1, status: 'occupied' }]);

    expect(await loadSnapshot('catalog_snapshots', 'tenant-loja-padrao', 'products')).toEqual([{ id: 'p-1', name: 'X-Tudo' }]);
    expect(await loadSnapshot('catalog_snapshots', 'tenant-outra', 'products')).toEqual([{ id: 'p-2', name: 'Pastel' }]);
    expect(await loadSnapshot('operational_snapshots', 'tenant-outra', 'tables')).toBeNull();
  });

  it('reports storage stats, exports backup JSON, and clears only the target tenant', async () => {
    await saveSnapshot('catalog_snapshots', 'tenant-a', 'products', [{ id: 'a1' }]);
    await saveSnapshot('catalog_snapshots', 'tenant-b', 'products', [{ id: 'b1' }]);

    const statsA = await getOfflineStorageStats('tenant-a');
    expect(statsA.snapshotCount).toBe(1);

    const backupA = await exportTenantOfflineBackup('tenant-a');
    expect(backupA.tenantId).toBe('tenant-a');
    expect(backupA.catalog.products).toEqual([{ id: 'a1' }]);

    await clearTenantOfflineData('tenant-a');
    expect(await loadSnapshot('catalog_snapshots', 'tenant-a', 'products')).toBeNull();
    expect(await loadSnapshot('catalog_snapshots', 'tenant-b', 'products')).toEqual([{ id: 'b1' }]);
  });
});

describe('SyncOutbox idempotency, conflict handling & backoff', () => {
  it('deduplicates enqueued sales by order.id and persists idempotent step progress', () => {
    const store = memoryStorage();
    const outbox = new SyncOutbox(store, 'tenant-loja-padrao', false);
    const ord = makeOrder('ord-1', 4);

    const first = outbox.enqueueSale(ord, '2026-12-11T12:05:00Z', 'sale-fixed-id');
    const second = outbox.enqueueSale(ord, '2026-12-11T12:06:00Z', 'sale-other-id');
    expect(first.id).toBe(second.id);
    expect(outbox.list()).toHaveLength(1);
    if (first.entity === 'sale') {
      expect(first.payload.saleId).toBe('sale-fixed-id');
      first.payload.stepsDone.saleInserted = true;
      outbox.update(first);
    }

    const reloaded = new SyncOutbox(store, 'tenant-loja-padrao', false).list();
    expect(reloaded[0].entity).toBe('sale');
    if (reloaded[0].entity === 'sale') {
      expect(reloaded[0].payload.stepsDone.saleInserted).toBe(true);
    }

    outbox.acknowledge(first.id);
    expect(outbox.list()).toEqual([]);
  });

  it('isolates SyncOutbox and DeadLetter queues per tenantId', () => {
    const store = memoryStorage();
    const boxA = new SyncOutbox(store, 'tenant-a', false);
    const boxB = new SyncOutbox(store, 'tenant-b', false);

    boxA.enqueueAudit({ action: 'delete', entityType: 'order', entityId: 'o1' });
    boxA.moveToDeadLetter({ source: 'order', entityId: 'o2', reason: 'Mesa fechada em outro aparelho', payload: {} });

    expect(boxA.list()).toHaveLength(1);
    expect(boxB.list()).toHaveLength(0);
    expect(boxA.listDeadLetter()).toHaveLength(1);
    expect(boxB.listDeadLetter()).toHaveLength(0);

    const dlId = boxA.listDeadLetter()[0].id;
    boxA.discardDeadLetter(dlId);
    expect(boxA.listDeadLetter()).toHaveLength(0);
  });

  it('computes bounded exponential backoff and classifies permanent vs transient errors', () => {
    expect(BACKOFF_STEPS_MS).toEqual([3000, 6000, 15000, 30000]);
    expect(computeBackoffDelayMs(0)).toBe(3000);
    expect(computeBackoffDelayMs(1)).toBe(6000);
    expect(computeBackoffDelayMs(2)).toBe(15000);
    expect(computeBackoffDelayMs(3)).toBe(30000);
    expect(computeBackoffDelayMs(99)).toBe(30000);

    expect(isNetworkLikeError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkLikeError({ status: 503, message: 'Service Unavailable' })).toBe(true);
    expect(isPermanentConflictError(new TypeError('Failed to fetch'))).toBe(false);
    expect(isPermanentConflictError(new Error('A mesa foi encerrada em outro aparelho.'))).toBe(true);
    expect(isPermanentConflictError({ code: '23503', message: 'violates foreign key constraint' })).toBe(true);
  });
});

describe('Cash register closeout guard (canCloseCashRegister)', () => {
  it('blocks cash closeout when offlineFirstEnabled and offline or pending sync items remain', () => {
    expect(canCloseCashRegister({ offlineFirstEnabled: true, isOnline: false, pendingSyncCount: 0 }).allowed).toBe(false);
    expect(canCloseCashRegister({ offlineFirstEnabled: true, isOnline: true, pendingSyncCount: 2 }).allowed).toBe(false);
    expect(canCloseCashRegister({ offlineFirstEnabled: true, isOnline: true, pendingSyncCount: 0 })).toEqual({ allowed: true });
  });

  it('never alters closeout behavior for non-pilot tenants', () => {
    expect(canCloseCashRegister({ offlineFirstEnabled: false, isOnline: false, pendingSyncCount: 5 })).toEqual({ allowed: true });
  });
});
