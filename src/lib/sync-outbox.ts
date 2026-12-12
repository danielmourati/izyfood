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

export type SyncOutboxEntry = SaleSyncOutboxEntry | AuditSyncOutboxEntry;

export interface DeadLetterEntry {
  id: string;
  tenantId: string;
  source: 'order' | 'sale' | 'audit_log';
  entityId: string;
  reason: string;
  createdAt: string;
  payload: unknown;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export class SyncOutbox {
  private outboxKey: string;
  private deadLetterKey: string;

  constructor(
    private storage: StorageLike,
    private tenantId: string,
    private mirrorToDb = true,
  ) {
    this.outboxKey = `degust_sync_outbox:${tenantId}`;
    this.deadLetterKey = `degust_dead_letter:${tenantId}`;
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
}

export const BACKOFF_STEPS_MS = [3000, 6000, 15000, 30000] as const;

export function computeBackoffDelayMs(attempt: number): number {
  const idx = Math.max(0, Math.min(Math.floor(attempt), BACKOFF_STEPS_MS.length - 1));
  return BACKOFF_STEPS_MS[idx];
}

export function isNetworkLikeError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err) return false;
  const anyErr = err as { name?: string; message?: string; status?: number };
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
