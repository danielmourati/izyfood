import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { WifiOff, RefreshCw, AlertTriangle, Download } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useStore } from '@/contexts/StoreContext';
import { Button } from '@/components/ui/button';
import { applySwUpdate, getOfflineSwState, subscribeOfflineSw } from '@/lib/offline-sw';

export function OfflineStatusBar() {
  const { user } = useAuth();
  const {
    offlineFirstEnabled,
    isOnline,
    pendingSyncCount,
    deadLetterCount,
    isSyncingOutbox,
    syncNow,
  } = useStore();
  const [swState, setSwState] = useState(() => getOfflineSwState());

  useEffect(() => subscribeOfflineSw(() => setSwState(getOfflineSwState())), []);

  if (!offlineFirstEnabled) return null;

  const hasIssues = !isOnline || pendingSyncCount > 0 || deadLetterCount > 0 || isSyncingOutbox || swState.updateAvailable;
  if (!hasIssues) return null;

  const toneClass = !isOnline
    ? 'bg-amber-500/15 text-amber-900 dark:text-amber-200 border-amber-500/30'
    : deadLetterCount > 0
      ? 'bg-destructive/15 text-destructive border-destructive/30'
      : 'bg-sky-500/15 text-sky-900 dark:text-sky-200 border-sky-500/30';

  return (
    <div
      role="status"
      className={`w-full border-b px-4 py-1.5 text-xs font-medium flex flex-wrap items-center justify-between gap-2 shrink-0 ${toneClass}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {!isOnline ? (
          <>
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>Modo Offline — alterações serão sincronizadas automaticamente</span>
          </>
        ) : isSyncingOutbox ? (
          <>
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
            <span>Sincronizando {pendingSyncCount} alteração(ões)...</span>
          </>
        ) : deadLetterCount > 0 ? (
          <>
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {deadLetterCount} conflito(s) de sincronização precisam de revisão
              {pendingSyncCount > 0 ? ` · ${pendingSyncCount} pendente(s)` : ''}
            </span>
          </>
        ) : pendingSyncCount > 0 ? (
          <>
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>{pendingSyncCount} alteração(ões) aguardando sincronização</span>
          </>
        ) : null}

        {pendingSyncCount > 0 && !isOnline && (
          <span className="inline-flex items-center rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold">
            {pendingSyncCount} pendente{pendingSyncCount > 1 ? 's' : ''}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isOnline && (pendingSyncCount > 0 || deadLetterCount > 0) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 px-2 text-[11px]"
            disabled={isSyncingOutbox}
            onClick={() => void syncNow().catch(() => undefined)}
          >
            Tentar sincronizar agora
          </Button>
        )}
        {deadLetterCount > 0 && user?.tenantSlug && (
          <Link
            to={`/${user.tenantSlug}/diagnostico-sync`}
            className="underline font-semibold hover:opacity-80"
          >
            Ver conflitos
          </Link>
        )}
        {swState.updateAvailable && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-6 px-2 text-[11px] gap-1"
            onClick={() => void applySwUpdate()}
          >
            <Download className="h-3 w-3" />
            Atualizar versão
          </Button>
        )}
      </div>
    </div>
  );
}
