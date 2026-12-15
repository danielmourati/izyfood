import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, Lock } from 'lucide-react';
import { useStore } from '@/contexts/StoreContext';
import { useAuth } from '@/contexts/AuthContext';
import { useAttendantPermissions } from '@/hooks/use-attendant-permissions';
import { useTenantNavigate } from '@/hooks/use-tenant-navigate';
import {
  formatCashRegisterOpenDuration,
  isCashRegisterOpenOver24Hours,
} from '@/lib/cash-register-alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export function CashRegisterOverdueModal() {
  const { isCashRegisterOpen, openCashRegisterOpenedAt } = useStore();
  const { user, isAdmin } = useAuth();
  const { permissions } = useAttendantPermissions();
  const location = useLocation();
  const navigate = useTenantNavigate();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isCashRegisterOpen || !openCashRegisterOpenedAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [isCashRegisterOpen, openCashRegisterOpenedAt]);

  const storageKey = openCashRegisterOpenedAt
    ? `izy_overdue_cash_dismissed:${user?.tenantId || 'default'}:${openCashRegisterOpenedAt}`
    : null;

  const isDismissedInSession = (() => {
    if (!storageKey) return false;
    if (dismissedKey === storageKey) return true;
    try {
      return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  })();

  const isOnCaixaPage = /\/caixa(\/|$)/i.test(location.pathname);
  const overdue = isCashRegisterOpen && isCashRegisterOpenOver24Hours(openCashRegisterOpenedAt, nowMs);
  const open = Boolean(user && overdue && !isOnCaixaPage && !isDismissedInSession);

  const canAccessCaixa = isAdmin || Boolean(permissions.view_cash_register || permissions.close_cash_register);
  const durationLabel = formatCashRegisterOpenDuration(openCashRegisterOpenedAt, nowMs);
  const openedAtFormatted = openCashRegisterOpenedAt
    ? new Date(openCashRegisterOpenedAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  const dismissModal = () => {
    if (!storageKey) return;
    setDismissedKey(storageKey);
    try {
      sessionStorage.setItem(storageKey, '1');
    } catch { }
  };

  const handleGoToCloseCash = () => {
    dismissModal();
    navigate('/caixa');
  };

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) dismissModal(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
            <span>Caixa aberto há mais de 24 horas</span>
          </DialogTitle>
          <DialogDescription className="pt-2 space-y-2 text-foreground">
            <span className="block">
              O caixa atual foi aberto em <strong>{openedAtFormatted}</strong> e está em aberto há{' '}
              <strong>{durationLabel}</strong>.
            </span>
            <span className="block text-muted-foreground">
              Recomenda-se fechar o caixa para manter os relatórios de vendas e a conferência organizados por turno.
            </span>
            {!canAccessCaixa && (
              <span className="block rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
                Avise um administrador ou operador responsável para realizar o fechamento do caixa.
              </span>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2">
          {canAccessCaixa ? (
            <>
              <Button type="button" variant="outline" onClick={dismissModal}>
                Depois
              </Button>
              <Button type="button" variant="destructive" className="gap-2" onClick={handleGoToCloseCash}>
                <Lock className="h-4 w-4" />
                Fechar Caixa
              </Button>
            </>
          ) : (
            <Button type="button" onClick={dismissModal}>
              Entendi
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
