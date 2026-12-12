import { useEffect, useRef, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/AuthContext';
import { useStore } from '@/contexts/StoreContext';
import { RefreshCw, Copy, Zap, CheckCircle2, AlertCircle, Loader2, Radio, Wifi, WifiOff, HardDrive, Download, Trash2 } from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { OrderOutbox } from '@/lib/order-outbox';
import { SyncOutbox, type DeadLetterEntry } from '@/lib/sync-outbox';
import { getOfflineSwState, subscribeOfflineSw } from '@/lib/offline-sw';
import { exportTenantOfflineBackup, getOfflineStorageStats } from '@/lib/offline-db';

type ChannelStatus = 'connecting' | 'ok' | 'error' | 'timeout';

interface TableState {
  status: ChannelStatus;
  eventCount: number;
  lastEventAt: number | null;
  lastEventType: string | null;
  lastError?: string;
}

const MONITORED_TABLES = [
  'tenants',
  'products',
  'categories',
  'orders',
  'store_tables',
  'store_settings',
  'customers',
  'printer_configs',
  'cash_registers',
  'cash_movements',
  'sales',
  'suppliers',
  'coupons',
  'stock_entries',
  'tenant_members',
] as const;

const statusColor = (s: ChannelStatus) => {
  switch (s) {
    case 'ok': return 'bg-success';
    case 'connecting': return 'bg-warning animate-pulse';
    case 'error': return 'bg-destructive';
    case 'timeout': return 'bg-warning';
  }
};

const statusLabel = (s: ChannelStatus) => {
  switch (s) {
    case 'ok': return 'OK';
    case 'connecting': return 'Conectando';
    case 'error': return 'Erro';
    case 'timeout': return 'Timeout';
  }
};

const formatRelative = (ts: number | null) => {
  if (!ts) return 'nunca';
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 5) return 'agora';
  if (diff < 60) return `${diff}s atrás`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m atrás`;
  return `${Math.floor(diff / 3600)}h atrás`;
};

interface SettingsConsistency {
  rowCount: number;
  tableCount: number | null;
  serviceFeePercentage: number | null;
  hasPrintSettings: boolean;
  dbToggles: Record<string, boolean>;
  dbTexts: Record<string, string>;
  deviceToggles: Record<string, boolean>;
  deviceTexts: Record<string, string>;
  checkedAt: number;
}

const PS_TOGGLE_KEYS = ['showAddress', 'showDocument', 'showWhatsapp', 'showPixKey', 'showInstagram', 'showThankMessage'] as const;
const PS_TEXT_KEYS = ['storeName', 'address', 'document', 'whatsapp', 'pixKey', 'instagram', 'thankMessage'] as const;

export default function DiagnosticoSync() {
  const { user } = useAuth();
  const {
    realtimeStatus, lastRealtimeEventTime, realtimeEventCounts, lastSyncError, fetchAll,
    offlineFirstEnabled, isOnline, pendingSyncCount, deadLetterCount, isSyncingOutbox, syncNow,
  } = useStore();
  const [swState, setSwState] = useState(() => getOfflineSwState());
  const [offlineStats, setOfflineStats] = useState<{
    backend: 'indexeddb' | 'localstorage';
    snapshotCount: number;
    outboxCount: number;
    deadLetterCount: number;
    estimatedUsageBytes?: number;
    estimatedQuotaBytes?: number;
  } | null>(null);
  const [deadLetters, setDeadLetters] = useState<DeadLetterEntry[]>([]);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [pendingPrintCount, setPendingPrintCount] = useState(0);
  const [pendingQueueCount, setPendingQueueCount] = useState(0);

  const refreshOfflineDiag = useCallback(async () => {
    if (!offlineFirstEnabled || !user?.tenantId) return;
    try {
      const ordBox = new OrderOutbox(localStorage, user.tenantId);
      const sBox = new SyncOutbox(localStorage, user.tenantId);
      const syncEntries = sBox.list();
      setPendingOrdersCount(ordBox.list().length);
      setPendingPrintCount(syncEntries.filter(e => e.entity === 'print_order').length);
      setPendingQueueCount(syncEntries.filter(e => e.entity !== 'print_order').length);
      setDeadLetters(sBox.listDeadLetter());
      const stats = await getOfflineStorageStats(user.tenantId);
      setOfflineStats(stats);
    } catch { }
  }, [offlineFirstEnabled, user?.tenantId]);

  useEffect(() => subscribeOfflineSw(() => setSwState(getOfflineSwState())), []);
  useEffect(() => {
    void refreshOfflineDiag();
  }, [refreshOfflineDiag, pendingSyncCount, deadLetterCount, isOnline]);

  const handleExportOfflineBackup = async () => {
    if (!user?.tenantId) return;
    const backup = await exportTenantOfflineBackup(user.tenantId);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `degust-offline-backup-${user.tenantSlug || user.tenantId}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDiscardDeadLetter = (id: string) => {
    if (!user?.tenantId) return;
    new SyncOutbox(localStorage, user.tenantId).discardDeadLetter(id);
    void refreshOfflineDiag();
  };
  const [manualSyncing, setManualSyncing] = useState(false);
  const [states, setStates] = useState<Record<string, TableState>>(() => {
    const init: Record<string, TableState> = {};
    MONITORED_TABLES.forEach(t => {
      init[t] = { status: 'connecting', eventCount: 0, lastEventAt: null, lastEventType: null };
    });
    return init;
  });
  const [pinging, setPinging] = useState(false);
  const [lastPing, setLastPing] = useState<{ sentAt: number; receivedAt: number | null; latencyMs: number | null } | null>(null);
  const [tick, setTick] = useState(0);
  const [consistency, setConsistency] = useState<SettingsConsistency | null>(null);
  const [checkingConsistency, setCheckingConsistency] = useState(false);
  const channelsRef = useRef<RealtimeChannel[]>([]);
  const pingSentAtRef = useRef<number | null>(null);

  // Re-render every 1s to refresh relative timestamps
  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // Subscribe to every monitored table
  useEffect(() => {
    const channels: RealtimeChannel[] = MONITORED_TABLES.map(table => {
      const channel = supabase
        .channel(`diag-${table}-${crypto.randomUUID()}`)
        .on(
          'postgres_changes' as any,
          { event: '*', schema: 'public', table },
          (payload: any) => {
            const now = Date.now();
            setStates(prev => ({
              ...prev,
              [table]: {
                ...prev[table],
                eventCount: prev[table].eventCount + 1,
                lastEventAt: now,
                lastEventType: payload.eventType || payload.type || 'CHANGE',
              },
            }));
            // Detect ping echo on store_settings
            if (table === 'store_settings' && pingSentAtRef.current) {
              const sentAt = pingSentAtRef.current;
              pingSentAtRef.current = null;
              setLastPing({ sentAt, receivedAt: now, latencyMs: now - sentAt });
              setPinging(false);
            }
          }
        )
        .subscribe((status) => {
          setStates(prev => ({
            ...prev,
            [table]: {
              ...prev[table],
              status:
                status === 'SUBSCRIBED' ? 'ok' :
                status === 'CHANNEL_ERROR' ? 'error' :
                status === 'TIMED_OUT' ? 'timeout' : 'connecting',
              lastError: status !== 'SUBSCRIBED' ? String(status) : undefined,
            },
          }));
        });
      return channel;
    });

    channelsRef.current = channels;
    return () => {
      channels.forEach(ch => supabase.removeChannel(ch));
      channelsRef.current = [];
    };
  }, []);

  const handleManualSync = useCallback(async () => {
    setManualSyncing(true);
    await fetchAll();
    setManualSyncing(false);
  }, [fetchAll]);

  const sendPing = useCallback(async () => {
    if (!user?.tenantId) return;
    setPinging(true);
    pingSentAtRef.current = Date.now();
    setLastPing({ sentAt: pingSentAtRef.current, receivedAt: null, latencyMs: null });

    // Fetch existing settings id, then update updated_at via a no-op update
    const { data: existing } = await supabase
      .from('store_settings')
      .select('id, table_count')
      .eq('tenant_id', user.tenantId)
      .maybeSingle();

    if (existing) {
      await supabase
        .from('store_settings')
        .update({ table_count: existing.table_count })
        .eq('id', existing.id);
    } else {
      await supabase.from('store_settings').insert({ table_count: 20 });
    }

    // Timeout fallback
    setTimeout(() => {
      if (pingSentAtRef.current) {
        pingSentAtRef.current = null;
        setPinging(false);
      }
    }, 8000);
  }, [user?.tenantId]);

  const checkConsistency = useCallback(async () => {
    if (!user?.tenantId) return;
    setCheckingConsistency(true);
    const { data, error } = await supabase
      .from('store_settings')
      .select('table_count, service_fee_percentage, print_settings')
      .eq('tenant_id', user.tenantId);
    if (!error) {
      const rows = data || [];
      const first: any = rows[0];
      const dbPs: any = first?.print_settings || {};

      let devicePs: any = {};
      try {
        const cache = (window as any).__printSettingsCache;
        if (cache) devicePs = cache;
        else {
          const saved = localStorage.getItem(`print_settings_${user.tenantId}`);
          if (saved) devicePs = JSON.parse(saved);
        }
      } catch { /* empty */ }

      const pickToggles = (src: any) => PS_TOGGLE_KEYS.reduce((acc, k) => { acc[k] = !!src?.[k]; return acc; }, {} as Record<string, boolean>);
      const pickTexts = (src: any) => PS_TEXT_KEYS.reduce((acc, k) => { acc[k] = String(src?.[k] ?? ''); return acc; }, {} as Record<string, string>);

      setConsistency({
        rowCount: rows.length,
        tableCount: first?.table_count ?? null,
        serviceFeePercentage: first?.service_fee_percentage != null ? Number(first.service_fee_percentage) : null,
        hasPrintSettings: !!(first?.print_settings && Object.keys(first.print_settings).length > 0),
        dbToggles: pickToggles(dbPs),
        dbTexts: pickTexts(dbPs),
        deviceToggles: pickToggles(devicePs),
        deviceTexts: pickTexts(devicePs),
        checkedAt: Date.now(),
      });
    }
    setCheckingConsistency(false);
  }, [user?.tenantId]);

  // Auto-check consistency on mount and whenever store_settings event arrives
  useEffect(() => { checkConsistency(); }, [checkConsistency]);
  useEffect(() => {
    const lastEvt = states['store_settings']?.lastEventAt;
    if (lastEvt) checkConsistency();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [states['store_settings']?.lastEventAt]);

  const copyReport = useCallback(() => {
    const report = {
      generatedAt: new Date().toISOString(),
      tenantId: user?.tenantId,
      tenantSlug: user?.tenantSlug,
      realtimeStatus,
      lastRealtimeEventTime: lastRealtimeEventTime ? new Date(lastRealtimeEventTime).toISOString() : null,
      realtimeEventCounts,
      lastPing,
      tables: Object.entries(states).map(([table, s]) => ({
        table,
        status: s.status,
        eventCount: s.eventCount,
        lastEventAt: s.lastEventAt ? new Date(s.lastEventAt).toISOString() : null,
        lastEventType: s.lastEventType,
      })),
    };
    navigator.clipboard.writeText(JSON.stringify(report, null, 2));
  }, [states, lastPing, user, realtimeStatus, lastRealtimeEventTime, realtimeEventCounts]);

  const okCount = Object.values(states).filter(s => s.status === 'ok').length;
  const totalCount = MONITORED_TABLES.length;
  const allOk = okCount === totalCount;

  return (
    <div className="h-full overflow-auto p-4 md:p-6 space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Diagnóstico de Sincronização</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Verifica em tempo real se as alterações feitas em outro dispositivo chegam até este.
        </p>
      </div>

      {/* Global Realtime Connection Status Card */}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="pt-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Radio className={`h-8 w-8 ${realtimeStatus === 'SUBSCRIBED' ? 'text-success animate-pulse' : 'text-warning'}`} />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-semibold">Canal Principal de Sincronização:</span>
                <Badge className={
                  realtimeStatus === 'SUBSCRIBED' ? 'bg-success text-success-foreground' :
                  realtimeStatus === 'RECONNECTING' ? 'bg-warning text-warning-foreground animate-pulse' :
                  'bg-destructive text-destructive-foreground'
                }>
                  {realtimeStatus}
                </Badge>
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">
                Última atualização recebida via Realtime: <span className="font-mono text-foreground font-medium">{formatRelative(lastRealtimeEventTime)}</span>
              </div>
            </div>
          </div>

          <Button onClick={handleManualSync} disabled={manualSyncing} variant="default" size="sm">
            {manualSyncing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
            Forçar Recarga Completa
          </Button>
        </CardContent>
      </Card>

      {lastSyncError && (
        <div role="alert" className="border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">
          Última gravação de pedido: {lastSyncError}
        </div>
      )}

      {offlineFirstEnabled && (
        <Card className="border-sky-500/30 bg-sky-500/5">
          <CardHeader>
            <CardTitle className="text-base flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-sky-600" />
                Modo Offline-First (Piloto)
              </span>
              <div className="flex items-center gap-2">
                <Badge variant={isOnline ? 'default' : 'destructive'} className="gap-1">
                  {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                  {isOnline ? 'Online' : 'Offline'}
                </Badge>
                <Badge variant="outline">SW: {swState.status}</Badge>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-lg border bg-background p-3">
                <div className="text-xs text-muted-foreground">Backend Local</div>
                <div className="font-mono font-semibold">{offlineStats?.backend || '—'}</div>
              </div>
              <div className="rounded-lg border bg-background p-3">
                <div className="text-xs text-muted-foreground">Snapshots Salvos</div>
                <div className="font-semibold tabular-nums">{offlineStats?.snapshotCount ?? 0}</div>
              </div>
              <div className="rounded-lg border bg-background p-3">
                <div className="text-xs text-muted-foreground">Fila Pendente</div>
                <div className="font-semibold tabular-nums">
                  {pendingOrdersCount} pedido(s) · {pendingPrintCount} impressão(ões) · {pendingQueueCount} venda/log(s)
                </div>
              </div>
              <div className="rounded-lg border bg-background p-3">
                <div className="text-xs text-muted-foreground">Conflitos (Dead Letter)</div>
                <div className="font-semibold tabular-nums">{deadLetters.length}</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={!isOnline || isSyncingOutbox || pendingSyncCount === 0}
                onClick={() => void syncNow().finally(() => refreshOfflineDiag())}
              >
                {isSyncingOutbox ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1.5" />}
                Sincronizar agora
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleExportOfflineBackup()}>
                <Download className="h-4 w-4 mr-1.5" />
                Exportar backup JSON
              </Button>
            </div>

            {deadLetters.length > 0 && (
              <div className="space-y-2 pt-2 border-t">
                <div className="text-xs font-semibold text-destructive">Itens com conflito permanente ({deadLetters.length})</div>
                <div className="space-y-2 max-h-48 overflow-auto">
                  {deadLetters.map(dl => (
                    <div key={dl.id} className="flex items-start justify-between gap-2 rounded border border-destructive/30 bg-background p-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-mono font-semibold">
                          [{dl.source}] {dl.entityId}
                        </div>
                        <div className="text-destructive mt-0.5 break-words">{dl.reason}</div>
                      </div>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 shrink-0"
                        title="Descartar item em conflito"
                        onClick={() => handleDiscardDeadLetter(dl.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}


      {/* Summary */}
      <Card>
        <CardContent className="pt-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {allOk ? (
              <CheckCircle2 className="h-8 w-8 text-success" />
            ) : (
              <AlertCircle className="h-8 w-8 text-warning-foreground" />
            )}
            <div>
              <div className="text-lg font-semibold">
                {okCount} / {totalCount} canais conectados
              </div>
              <div className="text-xs text-muted-foreground">
                {allOk ? 'Sincronização operacional' : 'Alguns canais não conectaram — veja a tabela abaixo'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={sendPing} disabled={pinging || !allOk} size="sm">
              {pinging ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Zap className="h-4 w-4 mr-2" />}
              Disparar ping de teste
            </Button>
            <Button onClick={copyReport} variant="outline" size="sm">
              <Copy className="h-4 w-4 mr-2" />
              Copiar relatório
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Ping result */}
      {lastPing && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-sm">
                <span className="text-muted-foreground">Último ping:</span>{' '}
                <span className="font-mono">{new Date(lastPing.sentAt).toLocaleTimeString('pt-BR')}</span>
              </div>
              {lastPing.latencyMs !== null ? (
                <Badge className="bg-success/15 text-success dark:text-success border-success/40/30">
                  Round-trip: {lastPing.latencyMs} ms
                </Badge>
              ) : (
                <Badge variant="outline" className="border-warning/40/30 text-warning-foreground dark:text-warning-foreground">
                  Aguardando eco…
                </Badge>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Consistency check */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center justify-between">
            <span>Estado persistido em store_settings</span>
            <Button size="sm" variant="outline" onClick={checkConsistency} disabled={checkingConsistency}>
              {checkingConsistency ? <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-2" />}
              Reconferir
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {!consistency ? (
            <p className="text-muted-foreground text-xs">Aguardando leitura…</p>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Linhas para este tenant</span>
                {consistency.rowCount === 1 ? (
                  <Badge className="bg-success/15 text-success dark:text-success border-success/40/30">
                    1 (correto)
                  </Badge>
                ) : (
                  <Badge variant="outline" className="border-destructive/40/40 text-destructive dark:text-destructive">
                    {consistency.rowCount} — divergência!
                  </Badge>
                )}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Taxa de serviço salva</span>
                <span className="font-mono">{consistency.serviceFeePercentage ?? '—'}%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Quantidade de mesas salva</span>
                <span className="font-mono">{consistency.tableCount ?? '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Configurações de impressão</span>
                <Badge variant="outline">{consistency.hasPrintSettings ? 'preenchido' : 'vazio'}</Badge>
              </div>

              {/* Per-field comparison: DB (cloud) vs this device cache */}
              <div className="pt-3 mt-2 border-t border-border/60 space-y-2">
                <div className="text-xs font-semibold text-muted-foreground">Toggles de cabeçalho/rodapé</div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-muted-foreground">
                      <th className="text-left font-medium pb-1">Campo</th>
                      <th className="text-center font-medium pb-1">Nuvem</th>
                      <th className="text-center font-medium pb-1">Este aparelho</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PS_TOGGLE_KEYS.map((k) => {
                      const dbOn = consistency.dbToggles[k];
                      const devOn = consistency.deviceToggles[k];
                      const diverge = dbOn !== devOn;
                      return (
                        <tr key={k} className={diverge ? 'bg-warning/10' : ''}>
                          <td className="py-1 font-mono">{k}</td>
                          <td className="py-1 text-center">{dbOn ? '✓' : '—'}</td>
                          <td className="py-1 text-center">{devOn ? '✓' : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="text-xs font-semibold text-muted-foreground pt-2">Textos</div>
                <table className="w-full text-xs">
                  <tbody>
                    {PS_TEXT_KEYS.map((k) => {
                      const dbV = consistency.dbTexts[k];
                      const devV = consistency.deviceTexts[k];
                      const diverge = dbV !== devV;
                      return (
                        <tr key={k} className={diverge ? 'bg-warning/10' : ''}>
                          <td className="py-1 font-mono w-32">{k}</td>
                          <td className="py-1 truncate max-w-[120px]" title={dbV}>{dbV || '—'}</td>
                          <td className="py-1 truncate max-w-[120px]" title={devV}>{devV || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] text-muted-foreground pt-2 border-t border-border/60">
                Esta seção lê o banco diretamente e compara com o cache deste aparelho. Se "Este aparelho" estiver vazio mas a "Nuvem" tiver dados, recarregue a página neste aparelho — o app vai sincronizar e o cabeçalho/rodapé voltará a sair na impressão.
              </p>

            </>
          )}
        </CardContent>
      </Card>

      {/* Tables grid */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center justify-between">
            <span>Tabelas monitoradas</span>
            <span className="text-xs font-normal text-muted-foreground">
              <RefreshCw className="h-3 w-3 inline mr-1" />
              atualiza a cada 1s
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Tabela</th>
                  <th className="text-left px-4 py-2 font-medium">Canal</th>
                  <th className="text-right px-4 py-2 font-medium">Eventos</th>
                  <th className="text-left px-4 py-2 font-medium">Último evento</th>
                </tr>
              </thead>
              <tbody>
                {MONITORED_TABLES.map(table => {
                  const s = states[table];
                  return (
                    <tr key={table} className="border-t border-border/60 hover:bg-muted/30">
                      <td className="px-4 py-2.5 font-mono text-xs">{table}</td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-2">
                          <span className={`h-2.5 w-2.5 rounded-full ${statusColor(s.status)}`} />
                          <span className="text-xs">{statusLabel(s.status)}</span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{s.eventCount}</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">
                        {formatRelative(s.lastEventAt)}
                        {s.lastEventType && <span className="ml-2 opacity-70">({s.lastEventType})</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Instructions */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Como testar entre dispositivos</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-2">
          <p>1. Deixe esta tela aberta neste dispositivo.</p>
          <p>2. Em outro dispositivo (celular, tablet, outra aba), faça alguma alteração — por exemplo, edite o nome da loja em <strong>Configurações</strong>, crie um produto novo ou abra uma mesa.</p>
          <p>3. Volte aqui: a linha da tabela correspondente deve mostrar "agora" e o contador de eventos deve aumentar em poucos segundos.</p>
          <p>4. Se uma tabela nunca registra eventos mesmo após alterações confirmadas, há problema de publication ou RLS naquela tabela.</p>
          <p className="pt-2 border-t border-border/60">O botão <strong>Disparar ping</strong> faz um UPDATE inócuo em <code className="font-mono text-xs">store_settings</code> e mede o tempo de ida e volta — útil para confirmar saúde do canal sem precisar de segundo dispositivo.</p>
        </CardContent>
      </Card>
    </div>
  );
}
