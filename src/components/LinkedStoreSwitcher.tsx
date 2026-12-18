import React, { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { ArrowLeftRight, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import {
  clearLegacyTenantCaches,
  getLinkedPartnerSlug,
  getLinkedStoreGroup,
  getLinkedStoreInfo,
  resolveSwitchDestinationPath,
} from '@/lib/linked-stores';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface LinkedStoreSwitcherProps {
  variant?: 'compact' | 'segmented' | 'sidebar';
  collapsed?: boolean;
  className?: string;
}

export function LinkedStoreSwitcher({
  variant = 'segmented',
  collapsed = false,
  className,
}: LinkedStoreSwitcherProps) {
  const { user, switchLinkedStore } = useAuth();
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const location = useLocation();

  const [switchingSlug, setSwitchingSlug] = useState<string | null>(null);
  const [confirmTargetSlug, setConfirmTargetSlug] = useState<string | null>(null);
  const [passwordPromptSlug, setPasswordPromptSlug] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const currentSlug = (routeSlug || user?.tenantSlug || '').trim().toLowerCase();
  const group = getLinkedStoreGroup(currentSlug);
  const partnerSlug = getLinkedPartnerSlug(currentSlug);
  const partner = getLinkedStoreInfo(partnerSlug);
  const currentStore = getLinkedStoreInfo(currentSlug);
  const confirmTarget = getLinkedStoreInfo(confirmTargetSlug);

  if (group.length < 2 || !partner || !partnerSlug) return null;

  const isBusy = switchingSlug !== null;

  const requestSwitch = (targetSlug: string) => {
    const cleanTarget = targetSlug.trim().toLowerCase();
    if (!cleanTarget || cleanTarget === currentSlug || isBusy) return;
    setConfirmTargetSlug(cleanTarget);
  };

  const handleSwitch = async (targetSlug: string, fallbackPassword?: string) => {
    const cleanTarget = targetSlug.trim().toLowerCase();
    if (!cleanTarget || cleanTarget === currentSlug || isBusy) return;

    const targetInfo = getLinkedStoreInfo(cleanTarget);
    const destPath = resolveSwitchDestinationPath(location.pathname, currentSlug, cleanTarget);

    if (user?.role === 'superadmin') {
      setConfirmTargetSlug(null);
      clearLegacyTenantCaches();
      window.location.assign(destPath);
      return;
    }

    setSwitchingSlug(cleanTarget);
    setPasswordError(null);
    try {
      const res = await switchLinkedStore(cleanTarget, fallbackPassword);
      if (res.success) {
        setConfirmTargetSlug(null);
        setPasswordPromptSlug(null);
        setPassword('');
        toast.success(`Alternado para ${targetInfo?.label || cleanTarget}`);
        window.location.assign(destPath);
        return;
      }
      if (res.needsPassword && !fallbackPassword) {
        setConfirmTargetSlug(null);
        setPasswordPromptSlug(cleanTarget);
        return;
      }
      if (fallbackPassword) {
        setPasswordError(res.error || 'Senha incorreta.');
        return;
      }
      setConfirmTargetSlug(null);
      toast.error(res.error || 'Não foi possível trocar de loja.');
    } finally {
      setSwitchingSlug(null);
    }
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordPromptSlug || !password) {
      setPasswordError('Informe sua senha.');
      return;
    }
    void handleSwitch(passwordPromptSlug, password);
  };

  const passwordDialogTarget = getLinkedStoreInfo(passwordPromptSlug);

  return (
    <>
      {variant === 'compact' && (
        <button
          type="button"
          onClick={() => requestSwitch(partnerSlug)}
          disabled={isBusy}
          title={`Trocar para ${partner.label}`}
          className={cn(
            'inline-flex items-center gap-1 rounded-full border border-primary/30 bg-background px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-primary/10 active:scale-95 transition-all disabled:opacity-60',
            className,
          )}
        >
          {isBusy ? (
            <Loader2 className="h-3 w-3 animate-spin shrink-0" />
          ) : (
            <ArrowLeftRight className="h-3 w-3 shrink-0" />
          )}
          <span className="truncate">{partner.shortLabel}</span>
        </button>
      )}

      {variant === 'segmented' && (
        <div
          className={cn(
            'inline-flex items-center rounded-full border border-border bg-muted/60 p-0.5 text-xs',
            className,
          )}
          role="group"
          aria-label="Trocar de estabelecimento"
        >
          {group.map(store => {
            const isActive = store.slug === currentSlug;
            const isLoadingThis = switchingSlug === store.slug;
            return (
              <button
                key={store.slug}
                type="button"
                disabled={isActive || isBusy}
                onClick={() => requestSwitch(store.slug)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold transition-all whitespace-nowrap',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm cursor-default'
                    : 'text-muted-foreground hover:text-foreground hover:bg-background/80 cursor-pointer disabled:opacity-60',
                )}
              >
                {isLoadingThis && <Loader2 className="h-3 w-3 animate-spin shrink-0" />}
                <span>{store.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {variant === 'sidebar' &&
        (collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => requestSwitch(partnerSlug)}
                aria-label={`Trocar para ${partner.label}`}
                className={cn(
                  'mx-auto my-2 flex h-9 w-9 items-center justify-center rounded-lg border border-primary/30 bg-primary/5 text-primary hover:bg-primary/15 transition-colors disabled:opacity-60',
                  className,
                )}
              >
                {isBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowLeftRight className="h-4 w-4" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Trocar para {partner.label}</TooltipContent>
          </Tooltip>
        ) : (
          <div className={cn('px-3 pt-2', className)}>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => requestSwitch(partnerSlug)}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-bold text-primary hover:bg-primary/15 active:scale-[0.99] transition-all disabled:opacity-60"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="truncate">Trocar para {partner.shortLabel}</span>
            </button>
          </div>
        ))}

      <Dialog
        open={Boolean(confirmTargetSlug)}
        onOpenChange={(open) => {
          if (!open && !isBusy) setConfirmTargetSlug(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-primary" />
              Trocar de estabelecimento?
            </DialogTitle>
            <DialogDescription>
              Você está saindo de {currentStore?.label || 'loja atual'} para acessar {confirmTarget?.label || 'a loja parceira'}.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            Atenção: pedidos em andamento que ainda não foram enviados nesta tela não são transferidos para a outra unidade.
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmTargetSlug(null)}
              disabled={isBusy}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => confirmTargetSlug && void handleSwitch(confirmTargetSlug)}
              disabled={isBusy}
            >
              {isBusy && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {isBusy ? 'Trocando...' : `Ir para ${confirmTarget?.shortLabel || 'loja'}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(passwordPromptSlug)}
        onOpenChange={(open) => {
          if (!open) {
            setPasswordPromptSlug(null);
            setPassword('');
            setPasswordError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Trocar para {passwordDialogTarget?.label || 'loja parceira'}</DialogTitle>
            <DialogDescription>
              Confirme sua senha uma única vez{user?.email ? ` (${user.email})` : ''} para ativar a troca instantânea para {passwordDialogTarget?.label || 'a loja parceira'}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePasswordSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="switch-store-password">Senha</Label>
              <PasswordInput
                id="switch-store-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Digite sua senha"
                autoFocus
              />
            </div>
            {passwordError && (
              <p className="text-xs font-medium text-destructive">{passwordError}</p>
            )}
            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPasswordPromptSlug(null);
                  setPassword('');
                  setPasswordError(null);
                }}
                disabled={isBusy}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isBusy || !password}>
                {isBusy && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                Entrar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
