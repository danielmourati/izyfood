export type SnapshotStoreName = 'catalog_snapshots' | 'operational_snapshots';

const DB_NAME = 'degust_offline_v1';
const DB_VERSION = 1;
const STORE_NAMES = ['catalog_snapshots', 'operational_snapshots', 'sync_outbox', 'dead_letter'] as const;
const FB_PREFIX = 'degust_idb_fb:';

interface SnapshotRecord<T = unknown> {
  key: string;
  tenantId: string;
  entity: string;
  updatedAt: string;
  data: T;
}

interface MirrorRecord {
  id: string;
  tenantId: string;
  [k: string]: unknown;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasLocalStorage(): boolean {
  return typeof localStorage !== 'undefined';
}

function fbKey(store: string, idOrKey: string): string {
  return `${FB_PREFIX}${store}:${idOrKey}`;
}

function readFb<T>(store: string, idOrKey: string): T | null {
  if (!hasLocalStorage()) return null;
  try {
    const raw = localStorage.getItem(fbKey(store, idOrKey));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeFb(store: string, idOrKey: string, value: unknown): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(fbKey(store, idOrKey), JSON.stringify(value));
  } catch { }
}

function deleteFb(store: string, idOrKey: string): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.removeItem(fbKey(store, idOrKey));
  } catch { }
}

function listFbByTenant<T extends { tenantId?: string }>(store: string, tenantId: string): T[] {
  if (!hasLocalStorage()) return [];
  const prefix = `${FB_PREFIX}${store}:`;
  const results: T[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(prefix)) continue;
    try {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as T;
      if (parsed?.tenantId === tenantId) results.push(parsed);
    } catch { }
  }
  return results;
}

async function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of ['catalog_snapshots', 'operational_snapshots'] as const) {
          if (!db.objectStoreNames.contains(s)) {
            const os = db.createObjectStore(s, { keyPath: 'key' });
            os.createIndex('by_tenant', 'tenantId', { unique: false });
          }
        }
        for (const s of ['sync_outbox', 'dead_letter'] as const) {
          if (!db.objectStoreNames.contains(s)) {
            const os = db.createObjectStore(s, { keyPath: 'id' });
            os.createIndex('by_tenant', 'tenantId', { unique: false });
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(store: string, key: string): Promise<T | null> {
  const db = await openOfflineDb();
  if (!db) return readFb<T>(store, key);
  try {
    const tx = db.transaction(store, 'readonly');
    const res = await idbReq(tx.objectStore(store).get(key));
    return (res as T | undefined) ?? null;
  } catch {
    return readFb<T>(store, key);
  }
}

async function idbPut(store: string, idOrKey: string, value: unknown): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    writeFb(store, idOrKey, value);
    return;
  }
  try {
    const tx = db.transaction(store, 'readwrite');
    await idbReq(tx.objectStore(store).put(value));
  } catch {
    writeFb(store, idOrKey, value);
  }
}

async function idbDelete(store: string, idOrKey: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    deleteFb(store, idOrKey);
    return;
  }
  try {
    const tx = db.transaction(store, 'readwrite');
    await idbReq(tx.objectStore(store).delete(idOrKey));
  } catch {
    deleteFb(store, idOrKey);
  }
}

async function idbGetAllByTenant<T extends { tenantId?: string }>(store: string, tenantId: string): Promise<T[]> {
  const db = await openOfflineDb();
  if (!db) return listFbByTenant<T>(store, tenantId);
  try {
    const tx = db.transaction(store, 'readonly');
    const os = tx.objectStore(store);
    if (os.indexNames.contains('by_tenant')) {
      const idx = os.index('by_tenant');
      const res = await idbReq(idx.getAll(tenantId));
      return (res as T[]) || [];
    }
    const all = await idbReq(os.getAll());
    return ((all as T[]) || []).filter(r => r?.tenantId === tenantId);
  } catch {
    return listFbByTenant<T>(store, tenantId);
  }
}

function snapshotKey(tenantId: string, entity: string): string {
  return `${tenantId}:${entity}`;
}

export async function saveSnapshot<T>(store: SnapshotStoreName, tenantId: string, entity: string, data: T): Promise<void> {
  if (!tenantId) return;
  const key = snapshotKey(tenantId, entity);
  const record: SnapshotRecord<T> = {
    key,
    tenantId,
    entity,
    updatedAt: new Date().toISOString(),
    data,
  };
  await idbPut(store, key, record);
}

export async function loadSnapshot<T>(store: SnapshotStoreName, tenantId: string, entity: string): Promise<T | null> {
  if (!tenantId) return null;
  const key = snapshotKey(tenantId, entity);
  const rec = await idbGet<SnapshotRecord<T>>(store, key);
  if (!rec || rec.tenantId !== tenantId) return null;
  return rec.data ?? null;
}

export async function putOutboxMirror(record: MirrorRecord): Promise<void> {
  await idbPut('sync_outbox', record.id, record);
}

export async function deleteOutboxMirror(id: string): Promise<void> {
  await idbDelete('sync_outbox', id);
}

export async function putDeadLetterMirror(record: MirrorRecord): Promise<void> {
  await idbPut('dead_letter', record.id, record);
}

export async function deleteDeadLetterMirror(id: string): Promise<void> {
  await idbDelete('dead_letter', id);
}

export async function clearTenantOfflineData(tenantId: string): Promise<void> {
  if (!tenantId) return;
  const db = await openOfflineDb();
  for (const store of STORE_NAMES) {
    if (db) {
      try {
        const items = await idbGetAllByTenant<{ tenantId?: string; key?: string; id?: string }>(store, tenantId);
        const tx = db.transaction(store, 'readwrite');
        const os = tx.objectStore(store);
        for (const item of items) {
          const pk = store.endsWith('_snapshots') ? item.key : item.id;
          if (pk) os.delete(pk);
        }
      } catch { }
    }
    if (hasLocalStorage()) {
      const prefix = `${FB_PREFIX}${store}:`;
      const keysToDelete: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(prefix)) continue;
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || 'null');
          if (parsed?.tenantId === tenantId) keysToDelete.push(k);
        } catch { }
      }
      keysToDelete.forEach(k => localStorage.removeItem(k));
    }
  }
}

export async function getOfflineStorageStats(tenantId: string): Promise<{
  backend: 'indexeddb' | 'localstorage';
  snapshotCount: number;
  outboxCount: number;
  deadLetterCount: number;
  estimatedUsageBytes?: number;
  estimatedQuotaBytes?: number;
}> {
  const db = await openOfflineDb();
  const [catalog, operational, outbox, deadLetter] = await Promise.all([
    idbGetAllByTenant('catalog_snapshots', tenantId),
    idbGetAllByTenant('operational_snapshots', tenantId),
    idbGetAllByTenant('sync_outbox', tenantId),
    idbGetAllByTenant('dead_letter', tenantId),
  ]);
  let estimatedUsageBytes: number | undefined;
  let estimatedQuotaBytes: number | undefined;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      estimatedUsageBytes = est.usage;
      estimatedQuotaBytes = est.quota;
    } catch { }
  }
  return {
    backend: db ? 'indexeddb' : 'localstorage',
    snapshotCount: catalog.length + operational.length,
    outboxCount: outbox.length,
    deadLetterCount: deadLetter.length,
    estimatedUsageBytes,
    estimatedQuotaBytes,
  };
}

export async function exportTenantOfflineBackup(tenantId: string): Promise<{
  exportedAt: string;
  tenantId: string;
  catalog: Record<string, unknown>;
  operational: Record<string, unknown>;
  outbox: unknown[];
  deadLetter: unknown[];
}> {
  const [catalogRows, operationalRows, outbox, deadLetter] = await Promise.all([
    idbGetAllByTenant<SnapshotRecord>('catalog_snapshots', tenantId),
    idbGetAllByTenant<SnapshotRecord>('operational_snapshots', tenantId),
    idbGetAllByTenant<MirrorRecord>('sync_outbox', tenantId),
    idbGetAllByTenant<MirrorRecord>('dead_letter', tenantId),
  ]);
  const catalog: Record<string, unknown> = {};
  for (const row of catalogRows) catalog[row.entity] = row.data;
  const operational: Record<string, unknown> = {};
  for (const row of operationalRows) operational[row.entity] = row.data;
  return {
    exportedAt: new Date().toISOString(),
    tenantId,
    catalog,
    operational,
    outbox,
    deadLetter,
  };
}
