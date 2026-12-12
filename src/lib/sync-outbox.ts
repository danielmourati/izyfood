import type { Order } from '@/types';
import {
  deleteDeadLetterMirror,
  deleteOutboxMirror,
  putDeadLetterMirror,
  putOutboxMirror,
} from '@/lib/offline-db';

export interface SaleStepsDone {
  saleInserted?: boolean;
  orderFinalized?: boolean;
  tableReleased?: boolean;
  stockDeducted?: boolean;
  customerUpdated?: boolean;
}

export type SaleSyncOutboxEntry = {
  id: string;
  tenantId: string;
  entity: 'sale';
  createdAt: string;
  attempts: number;
  lastError?: string;
  payload: {
    saleId: string;
    order: Order;
    completedAt: string;
    stepsDone: SaleStepsDone;
  };
};

export type AuditSyncOutboxEntry = {
  id: string;
  tenantId: string;
  entity: 'audit_log';
  createdAt: string;
  attempts: number;
  lastError?: string;
  payload: {
    action: string;
    entityType: string;
    entityId?: string;
    details?: Record<string, unknown>;
  };
};

export type PrintOrderSyncOutboxEntry = {
  id: string;
  tenantId: string;
  entity: 'print_order';
  createdAt: string;
  attempts: number;
  lastError?: string;
  payload: {
    orderId: string;
    orderSnapshot: Order;
    itemIds: string[];
    createdBy?: string | null;
    deviceLabel?: string | null;
    dispatched?: boolean;
  };
};

export type SyncOutboxEntry = SaleSyncOutboxEntry | AuditSyncOutboxEntry | PrintOrderSyncOutboxEntry;

export interface DeadLetterEntry {
  id: string;
  tenantId: string;
  source: 'order' | 'sale' | 'audit_log' | 'print_order';
  entityId: string;
  reason: string;
  createdAt: string;
  payload: unknown;
}

export const OFFLINE_ITEMS_PRESERVED_MESSAGE =
  'Itens preservados neste aparelho. Quando a conexão voltar, tudo será sincronizado automaticamente.';

export const OFFLINE_PRINT_QUEUED_MESSAGE =
  'Itens preservados neste aparelho e colocados na fila de espera para impressão. Quando a conexão voltar, tudo será sincronizado automaticamente.';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const DISPATCHED_PRINT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class SyncOutbox {
  private outboxKey: string;
  private deadLetterKey: string;
  private dispatchedPrintKey: string;

  constructor(
    private storage: StorageLike,
    private tenantId: string,
    private mirrorToDb = true,
  ) {
    this.outboxKey = `degust_sync_outbox:${tenantId}`;
    this.deadLetterKey = `degust_dead_letter:${tenantId}`;
    this.dispatchedPrintKey = `degust_dispatched_print_items:${tenantId}`;
  }

  list(): SyncOutboxEntry[] {
    const raw = this.storage.getItem(this.outboxKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Fila de sincronização local corrompida.');
    return parsed as SyncOutboxEntry[];
  }

  private save(entries: SyncOutboxEntry[]) {
    this.storage.setItem(this.outboxKey, JSON.stringify(entries));
  }

  enqueueSale(
    order: Order,
    completedAt = new Date().toISOString(),
    saleId: string = crypto.randomUUID(),
  ): SaleSyncOutboxEntry {
    const entries = this.list();
    const existing = entries.find((e): e is SaleSyncOutboxEntry => e.entity === 'sale' && e.payload.order.id === order.id);
    if (existing) return existing;

    const entry: SaleSyncOutboxEntry = {
      id: crypto.randomUUID(),
      tenantId: this.tenantId,
      entity: 'sale',
      createdAt: new Date().toISOString(),
      attempts: 0,
      payload: {
        saleId,
        order,
        completedAt,
        stepsDone: {},
      },
    };
    this.save([...entries, entry]);
    if (this.mirrorToDb) void putOutboxMirror(entry as unknown as { id: string; tenantId: string });
    return entry;
  }

  enqueueAudit(payload: {
    action: string;
    entityType: string;
    entityId?: string;
    details?: Record<string, unknown>;
  }): AuditSyncOutboxEntry {
    const entries = this.list();
    const entry: AuditSyncOutboxEntry = {
      id: crypto.randomUUID(),
      tenantId: this.tenantId,
      entity: 'audit_log',
      createdAt: new Date().toISOString(),
      attempts: 0,
      payload,
    };
    this.save([...entries, entry]);
    if (this.mirrorToDb) void putOutboxMirror(entry as unknown as { id: string; tenantId: string });
    return entry;
  }

  update(entry: SyncOutboxEntry): void {
    const entries = this.list();
    const exists = entries.some(e => e.id === entry.id);
    const next = exists ? entries.map(e => (e.id === entry.id ? entry : e)) : [...entries, entry];
    this.save(next);
    if (this.mirrorToDb) void putOutboxMirror(entry as unknown as { id: string; tenantId: string });
  }

  acknowledge(id: string): void {
    const next = this.list().filter(e => e.id !== id);
    this.save(next);
    if (this.mirrorToDb) void deleteOutboxMirror(id);
  }

  listDeadLetter(): DeadLetterEntry[] {
    const raw = this.storage.getItem(this.deadLetterKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DeadLetterEntry[]) : [];
  }

  private saveDeadLetter(entries: DeadLetterEntry[]) {
    this.storage.setItem(this.deadLetterKey, JSON.stringify(entries));
  }

  moveToDeadLetter(item: Omit<DeadLetterEntry, 'id' | 'tenantId' | 'createdAt'>): DeadLetterEntry {
    const record: DeadLetterEntry = {
      id: crypto.randomUUID(),
      tenantId: this.tenantId,
      createdAt: new Date().toISOString(),
      ...item,
    };
    this.saveDeadLetter([record, ...this.listDeadLetter()]);
    if (this.mirrorToDb) void putDeadLetterMirror(record as unknown as { id: string; tenantId: string });
    return record;
  }

  discardDeadLetter(id: string): void {
    this.saveDeadLetter(this.listDeadLetter().filter(e => e.id !== id));
    if (this.mirrorToDb) void deleteDeadLetterMirror(id);
  }

  clearDeadLetter(): void {
    const current = this.listDeadLetter();
    this.saveDeadLetter([]);
    if (this.mirrorToDb) current.forEach(e => void deleteDeadLetterMirror(e.id));
  }

  private readDispatchedPrintMap(): Record<string, number> {
    try {
      const raw = this.storage.getItem(this.dispatchedPrintKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
    } catch {
      return {};
    }
  }

  private writeDispatchedPrintMap(map: Record<string, number>): void {
    const cutoff = Date.now() - DISPATCHED_PRINT_TTL_MS;
    const pruned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(map)) {
      if (typeof ts === 'number' && ts >= cutoff) pruned[k] = ts;
    }
    this.storage.setItem(this.dispatchedPrintKey, JSON.stringify(pruned));
  }

  wasPrintItemDispatched(orderId: string, itemId: string): boolean {
    const map = this.readDispatchedPrintMap();
    const ts = map[`${orderId}:${itemId}`];
    return typeof ts === 'number' && Date.now() - ts < DISPATCHED_PRINT_TTL_MS;
  }

  markPrintItemsDispatched(orderId: string, itemIds: string[]): void {
    if (!itemIds.length) return;
    const map = this.readDispatchedPrintMap();
    const now = Date.now();
    for (const itemId of itemIds) {
      if (itemId) map[`${orderId}:${itemId}`] = now;
    }
    this.writeDispatchedPrintMap(map);
  }

  listPendingPrintItemIds(): string[] {
    const ids = new Set<string>();
    for (const entry of this.list()) {
      if (entry.entity === 'print_order' && !entry.payload.dispatched) {
        for (const itemId of entry.payload.itemIds) {
          if (itemId) ids.add(itemId);
        }
      }
    }
    return [...ids];
  }

  enqueuePrintOrder(
    order: Order,
    meta?: { createdBy?: string | null; deviceLabel?: string | null },
  ): PrintOrderSyncOutboxEntry | null {
    const entries = this.list();
    const pendingIdsForOrder = new Set<string>();
    for (const entry of entries) {
      if (entry.entity === 'print_order' && entry.payload.orderId === order.id && !entry.payload.dispatched) {
        entry.payload.itemIds.forEach(id => pendingIdsForOrder.add(id));
      }
    }
    const freshItems = order.items.filter(
      item => item.id && !pendingIdsForOrder.has(item.id) && !this.wasPrintItemDispatched(order.id, item.id),
    );
    if (freshItems.length === 0) return null;

    const entry: PrintOrderSyncOutboxEntry = {
      id: crypto.randomUUID(),
      tenantId: this.tenantId,
      entity: 'print_order',
      createdAt: new Date().toISOString(),
      attempts: 0,
      payload: {
        orderId: order.id,
        orderSnapshot: { ...order, items: freshItems },
        itemIds: freshItems.map(i => i.id),
        createdBy: meta?.createdBy ?? null,
        deviceLabel: meta?.deviceLabel ?? null,
        dispatched: false,
      },
    };
    this.save([...entries, entry]);
    if (this.mirrorToDb) void putOutboxMirror(entry as unknown as { id: string; tenantId: string });
    return entry;
  }
}

export function selectOfflineItemsToPrint<T extends { id: string }>(params: {
  queuedItems: T[];
  orderStatus?: string | null;
  serverItems?: { id?: string }[] | null;
  alreadyInPrintJobs: Set<string>;
  alreadyDispatchedLocally: Set<string>;
  jobAlreadyExistsOnServer?: boolean;
}): T[] {
  if (params.jobAlreadyExistsOnServer) return [];
  if (params.orderStatus === 'cancelado') return [];
  const serverItemIds = Array.isArray(params.serverItems)
    ? new Set(params.serverItems.map(i => i?.id).filter((id): id is string => Boolean(id)))
    : null;
  return params.queuedItems.filter(item => {
    if (!item.id) return false;
    if (params.alreadyDispatchedLocally.has(item.id)) return false;
    if (params.alreadyInPrintJobs.has(item.id)) return false;
    if (serverItemIds && !serverItemIds.has(item.id)) return false;
    return true;
  });
}

export const BACKOFF_STEPS_MS = [3000, 6000, 15000, 30000] as const;

export function computeBackoffDelayMs(attempt: number): number {
  const idx = Math.max(0, Math.min(Math.floor(attempt), BACKOFF_STEPS_MS.length - 1));
  return BACKOFF_STEPS_MS[idx];
}

export function isNetworkLikeError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err) return false;
  const anyErr = err as { name?: string; message?: string; status?: number; isNetworkOffline?: boolean; cause?: unknown };
  if (anyErr.isNetworkOffline) return true;
  if (anyErr.cause && isNetworkLikeError(anyErr.cause)) return true;
  const name = String(anyErr.name || '');
  const msg = String(anyErr.message || err || '').toLowerCase();
  if (name === 'TimeoutError' || name === 'AbortError') return true;
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('fetch') ||
    msg.includes('timeout') ||
    msg.includes('network') ||
    msg.includes('offline')
  ) {
    return true;
  }
  if (typeof anyErr.status === 'number' && anyErr.status >= 500) return true;
  return false;
}

export function isPermanentConflictError(err: unknown): boolean {
  if (!err || isNetworkLikeError(err)) return false;
  const anyErr = err as { code?: string; message?: string };
  const code = String(anyErr.code || '').toUpperCase();
  const msg = String(anyErr.message || err || '');

  if (
    msg.includes('A mesa foi encerrada em outro aparelho') ||
    msg.includes('Pedido não confirmado')
  ) {
    return true;
  }

  if (code === '22P02' || code === '23503' || code === 'P0001') {
    return true;
  }

  return false;
}

export function canCloseCashRegister(params: {
  offlineFirstEnabled: boolean;
  isOnline: boolean;
  pendingSyncCount: number;
}): { allowed: boolean; reason?: string } {
  if (!params.offlineFirstEnabled) return { allowed: true };
  if (!params.isOnline) {
    return {
      allowed: false,
      reason: 'Sem conexão com a internet. Conecte-se para conferir todas as vendas antes de fechar o caixa.',
    };
  }
  if (params.pendingSyncCount > 0) {
    return {
      allowed: false,
      reason: `Existem ${params.pendingSyncCount} alteração(ões) salva(s) localmente aguardando sincronização. Sincronize antes de fechar o caixa.`,
    };
  }
  return { allowed: true };
}
