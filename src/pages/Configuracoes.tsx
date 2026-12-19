import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { uploadTenantLogo } from '@/lib/tenant-logo';
import { PasswordInput } from '@/components/ui/password-input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useStore } from '@/contexts/StoreContext';
import { useAuth, AppRole } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { createClient } from '@supabase/supabase-js';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

import { fmt, formatBRLInput, parseBRLInput } from '@/lib/utils';
import { formatAuthError } from '@/lib/auth-errors';
import { getLinkedPartnerSlug, getLinkedStoreInfo } from '@/lib/linked-stores';
import {
  Settings, Users, Grid3X3, Printer, Plus, Trash2, Edit2, Check, X, KeyRound, User, Loader2, FileText, CreditCard, RefreshCw
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { MeuPerfilTab } from '@/components/MeuPerfilTab';
import { ImpressoraTab } from '@/components/ImpressoraTab';
import { PlanoTab } from '@/components/PlanoTab';
import { AuditLogsTab } from '@/components/AuditLogsTab';
import { getTenantMasterPasswordState, setTenantMasterPassword, setTenantMasterPasswordEnabled } from '@/lib/master-password';
import { useAttendantPermissions, type AttendantPermissions } from '@/hooks/use-attendant-permissions';
import { useIsMobile } from '@/hooks/use-mobile';

type Tab = 'perfil' | 'geral' | 'usuarios' | 'permissoes' | 'auditoria' | 'impressora' | 'plano';

const allTabs: { key: Tab; label: string; icon: React.ElementType; adminOnly: boolean; permissionKey?: keyof AttendantPermissions; mobileAllowed?: boolean }[] = [
  { key: 'impressora', label: 'Impressora', icon: Printer, adminOnly: true, permissionKey: 'manage_printers', mobileAllowed: true },
  { key: 'perfil', label: 'Meu Perfil', icon: User, adminOnly: false, mobileAllowed: true },
  { key: 'geral', label: 'Geral', icon: Settings, adminOnly: true, mobileAllowed: true },
  { key: 'usuarios', label: 'Usuários', icon: Users, adminOnly: true, mobileAllowed: false },
  { key: 'permissoes', label: 'Permissões', icon: KeyRound, adminOnly: true, mobileAllowed: false },
  { key: 'auditoria', label: 'Auditoria', icon: FileText, adminOnly: true, mobileAllowed: true },
  { key: 'plano', label: 'Plano', icon: CreditCard, adminOnly: true, mobileAllowed: true },
];

const roleLabels: Record<AppRole, string> = {
  admin: 'Administrador',
  atendente: 'Atendente',
  motoboy: 'Motoboy',
  superadmin: 'Super Admin',
};

const Configuracoes = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAdmin } = useAuth();
  const isMobile = useIsMobile();
  const { permissions } = useAttendantPermissions();

  const tabs = allTabs.filter(t => {
    if (isMobile && !t.mobileAllowed) return false;
    return !t.adminOnly || isAdmin || (t.permissionKey && permissions[t.permissionKey]);
  });

  const validKeys = tabs.map(t => t.key);
  const paramTab = searchParams.get('tab') as Tab | null;
  const defaultTab: Tab = isMobile ? 'impressora' : 'perfil';
  const initialTab: Tab = paramTab && validKeys.includes(paramTab) ? paramTab : (validKeys.includes(defaultTab) ? defaultTab : validKeys[0] || 'impressora');
  const [activeTab, setActiveTab] = useState<Tab>(initialTab);

  useEffect(() => {
    if (paramTab && validKeys.includes(paramTab) && paramTab !== activeTab) {
      setActiveTab(paramTab);
    }
  }, [paramTab, validKeys, activeTab]);

  const handleTabChange = (tab: Tab) => {
    setActiveTab(tab);
    setSearchParams({ tab }, { replace: true });
  };

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6 space-y-4">
      <h1 className="text-2xl font-bold text-foreground">Configurações</h1>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map(t => (
          <Button
            key={t.key}
            variant={activeTab === t.key ? 'default' : 'outline'}
            className="gap-2 shrink-0"
            onClick={() => handleTabChange(t.key)}
          >
            <t.icon className="h-4 w-4" />
            {t.label}
          </Button>
        ))}
      </div>

      {activeTab === 'perfil' && <MeuPerfilTab />}
      {activeTab === 'geral' && <GeralTab />}
      {activeTab === 'usuarios' && <UsuariosTab />}
      {activeTab === 'permissoes' && <PermissoesTab />}
      {activeTab === 'auditoria' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" /> Logs de Auditoria
            </CardTitle>
          </CardHeader>
          <CardContent>
            <AuditLogsTab />
          </CardContent>
        </Card>
      )}
      {activeTab === 'impressora' && <ImpressoraTab />}
      {activeTab === 'plano' && <PlanoTab />}
    </div>
  );
};

function applyMask(value: string, type: 'cnpj' | 'cpf' | 'phone'): string {
  const d = value.replace(/\D/g, '');
  if (type === 'cnpj') {
    return d.slice(0, 14)
      .replace(/(\d{2})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1/$2')
      .replace(/(\d{4})(\d)/, '$1-$2');
  }
  if (type === 'cpf') {
    return d.slice(0, 11)
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  // phone
  if (d.length <= 10) {
    return d.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').trim().replace(/-$/, '');
  }
  return d.slice(0, 11).replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3').trim().replace(/-$/, '');
}

interface PrintSettings {
  address?: string;
  document?: string;
  documentType?: 'cnpj' | 'cpf';
  whatsapp?: string;
  pixKey?: string;
  instagram?: string;
  thankMessage?: string;
  showAddress?: boolean;
  showDocument?: boolean;
  showWhatsapp?: boolean;
  showPixKey?: boolean;
  showInstagram?: boolean;
  showThankMessage?: boolean;
}

function GeralTab() {
  const { settings, updateTableCount, setSettings, printSettings, setPrintSettings } = useStore();
  const { user, isAdmin } = useAuth();
  const [tableCount, setTableCount] = useState(settings.tableCount.toString());
  const [serviceFee, setServiceFee] = useState('');
  const [tenantName, setTenantName] = useState('');
  const [tenantLogo, setTenantLogo] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [logoStatus, setLogoStatus] = useState<{ kind: 'idle' | 'success' | 'error'; message: string }>({ kind: 'idle', message: '' });
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ kind: 'idle' | 'saved' | 'error'; message: string }>({ kind: 'idle', message: '' });

  // Master password management state
  const [hasMasterPwd, setHasMasterPwd] = useState(false);
  const [masterPwdEnabled, setMasterPwdEnabled] = useState(true);
  const [togglingMasterPwd, setTogglingMasterPwd] = useState(false);
  const [currentMasterPwd, setCurrentMasterPwd] = useState('');
  const [newMasterPwd, setNewMasterPwd] = useState('');
  const [confirmMasterPwd, setConfirmMasterPwd] = useState('');
  const [savingMasterPwd, setSavingMasterPwd] = useState(false);
  const [masterPwdError, setMasterPwdError] = useState<string | null>(null);
  const [masterPwdSuccess, setMasterPwdSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (user?.tenantId) {
      getTenantMasterPasswordState(user.tenantId).then(state => {
        setHasMasterPwd(state.configured);
        setMasterPwdEnabled(state.enabled);
      });
    }
  }, [user?.tenantId]);

  const handleSaveMasterPassword = async () => {
    if (!user?.tenantId) return;
    setMasterPwdError(null);
    setMasterPwdSuccess(null);

    const cleanNew = newMasterPwd.trim();
    const cleanConfirm = confirmMasterPwd.trim();
    if (cleanNew.length < 4) {
      setMasterPwdError('A Senha Mestra deve ter no mínimo 4 caracteres.');
      return;
    }
    if (cleanNew !== cleanConfirm) {
      setMasterPwdError('A confirmação da Senha Mestra não confere.');
      return;
    }

    setSavingMasterPwd(true);
    const res = await setTenantMasterPassword({
      tenantId: user.tenantId,
      newPassword: cleanNew,
      currentMasterPassword: hasMasterPwd ? currentMasterPwd : undefined,
    });
    setSavingMasterPwd(false);

    if (!res.ok) {
      setMasterPwdError(res.error || 'Erro ao salvar Senha Mestra.');
      return;
    }

    setHasMasterPwd(true);
    setMasterPwdEnabled(true);
    setPrintSettings(prev => ({ ...prev, master_password_enabled: true } as any));
    setCurrentMasterPwd('');
    setNewMasterPwd('');
    setConfirmMasterPwd('');
    setMasterPwdSuccess('Senha Mestra configurada com sucesso!');
    toast.success('Senha Mestra de exclusão atualizada!');
  };

  const handleToggleMasterPassword = async (enable: boolean) => {
    if (!user?.tenantId) return;
    setMasterPwdError(null);
    setMasterPwdSuccess(null);

    if (!enable && !currentMasterPwd.trim()) {
      setMasterPwdError('Informe a Senha Mestra atual para desativá-la.');
      return;
    }

    setTogglingMasterPwd(true);
    const res = await setTenantMasterPasswordEnabled({
      tenantId: user.tenantId,
      enabled: enable,
      currentMasterPassword: enable ? undefined : currentMasterPwd,
    });
    setTogglingMasterPwd(false);

    if (!res.ok) {
      setMasterPwdError(res.error || 'Erro ao alterar o status da Senha Mestra.');
      return;
    }

    setMasterPwdEnabled(enable);
    setCurrentMasterPwd('');
    setPrintSettings(prev => ({ ...prev, master_password_enabled: enable } as any));
    const msg = enable ? 'Uso da Senha Mestra reativado!' : 'Uso da Senha Mestra desativado.';
    setMasterPwdSuccess(msg);
    toast.success(msg);
  };
  // printSettings lives in StoreContext — no local duplication needed

  useEffect(() => {
    if (user?.tenantId) {
      const lsKey = `print_settings_${user.tenantId}`;

      // 1. Load immediately from localStorage (instant, no latency on same device)
      const savedLocal = localStorage.getItem(lsKey);
      if (savedLocal) {
        try { setPrintSettings(prev => ({ ...prev, ...JSON.parse(savedLocal) })); } catch { }
      }

      // 2. Fetch from Supabase in parallel — always authoritative (works across devices)
      Promise.all([
        supabase.from('store_settings')
          .select('service_fee_percentage, table_count, print_settings')
          .eq('tenant_id', user.tenantId)
          .limit(1)
          .single(),
        supabase.from('tenants')
          .select('name, logo, login_icon, login_carousel_images')
          .eq('id', user.tenantId)
          .single(),
      ]).then(([settingsRes, tenantRes]) => {
        if (!settingsRes.error) {
          if (settingsRes.data) {
            const row = settingsRes.data as any;
            // Service fee
            const rawFee = row.service_fee_percentage;
            setServiceFee(rawFee != null && Number(rawFee) !== 0 ? String(rawFee) : '');

            // Print settings — apply unconditionally when the DB has data, even partial
            const ps = row.print_settings;
            if (ps && typeof ps === 'object' && Object.keys(ps).length > 0) {
              // Merge DB data on top of defaults (DB is source of truth)
              setPrintSettings(prev => ({ ...prev, ...ps }));
              // Backfill localStorage on this new device so next reload is instant
              localStorage.setItem(lsKey, JSON.stringify({ ...JSON.parse(savedLocal || '{}'), ...ps }));
            } else if (savedLocal) {
              // DB has empty print_settings — push this device's localStorage data up
              try {
                const localPs = JSON.parse(savedLocal);
                if (Object.keys(localPs).length > 0) {
                  supabase.from('store_settings')
                    .update({ print_settings: localPs } as any)
                    .eq('tenant_id', user.tenantId)
                    .then(({ error }) => {
                      if (error) console.error('Erro ao subir configurações locais para o banco:', error);
                    });
                }
              } catch { }
            }
          } else {
            // DB does not have any row in store_settings for this tenant
            if (savedLocal) {
              try {
                const localPs = JSON.parse(savedLocal);
                if (Object.keys(localPs).length > 0) {
                  supabase.from('store_settings')
                    .insert({
                      tenant_id: user.tenantId,
                      table_count: 20,
                      service_fee_percentage: 0,
                      print_settings: localPs,
                    } as any)
                    .then(({ error }) => {
                      if (error) console.error('Erro ao inicializar store_settings com configurações locais:', error);
                    });
                }
              } catch { }
            }
          }
        }

        // -- Tenant info --
        if (!tenantRes.error && tenantRes.data) {
          const data = tenantRes.data as any;
          setTenantName(data.name ?? '');
          setTenantLogo(data.logo ?? null);
        }
      });

      // 3. Realtime subscription to receive updates from other devices instantly
      const channelName = `config-realtime-${user.tenantId}-${Math.random().toString(36).slice(2)}`;
      const channel = supabase.channel(channelName)
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'store_settings',
          filter: `tenant_id=eq.${user.tenantId}`
        }, (payload) => {
          const ps = payload.new.print_settings;
          if (ps && typeof ps === 'object' && Object.keys(ps).length > 0) {
            setPrintSettings(prev => ({ ...prev, ...ps }));
            localStorage.setItem(lsKey, JSON.stringify(ps));
            (window as any).__printSettingsCache = ps;
            const hasHash = typeof ps.master_password_hash === 'string' && Boolean(ps.master_password_hash.trim());
            setHasMasterPwd(hasHash);
            setMasterPwdEnabled(hasHash && ps.master_password_enabled !== false);
          }
          if (payload.new.service_fee_percentage != null) {
            const rawFee = payload.new.service_fee_percentage;
            setServiceFee(rawFee !== 0 ? String(rawFee) : '');
          }
          if (payload.new.table_count != null) {
            setTableCount(String(payload.new.table_count));
          }
        })
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'tenants',
          filter: `id=eq.${user.tenantId}`
        }, (payload) => {
          if (payload.new.name) setTenantName(payload.new.name);
          if (payload.new.logo !== undefined) setTenantLogo(payload.new.logo);
        })
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [user?.tenantId]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file || !user?.tenantId) return;

    setUploading(true);
    setLogoStatus({ kind: 'idle', message: 'Preparando e enviando imagem...' });
    try {
      const result = await uploadTenantLogo(user.tenantId, file);
      setTenantLogo(result.url);
      setLogoStatus({ kind: 'success', message: `Logo comprimido e salvo (${Math.max(1, Math.round(result.bytes / 1024))} KB).` });
    } catch (err: unknown) {
      setLogoStatus({ kind: 'error', message: err instanceof Error ? err.message : 'Não foi possível enviar o logo. Tente novamente.' });
    } finally {
      setUploading(false);
      input.value = '';
    }
  };




  const handleSaveAll = async () => {
    if (!user?.tenantId) {
      setSaveStatus({ kind: 'error', message: 'Sessão inválida, recarregue a página.' });
      return;
    }

    const count = parseInt(tableCount);
    if (isNaN(count) || count < 5 || count > 100) {
      setSaveStatus({ kind: 'error', message: 'Quantidade de mesas deve ser entre 5 e 100.' });
      return;
    }

    const withTimeout = <T,>(p: PromiseLike<T>, step: string, ms = 15000): Promise<T> => {
      const started = Date.now();
      return new Promise<T>((resolve, reject) => {
        const t = setTimeout(() => {
          console.warn(`[save-all] etapa "${step}" excedeu ${ms}ms`);
          reject(new Error(`timeout:${step}`));
        }, ms);
        Promise.resolve(p).then(
          v => { clearTimeout(t); const d = Date.now() - started; if (d > 3000) console.warn(`[save-all] etapa "${step}" levou ${d}ms`); resolve(v); },
          e => { clearTimeout(t); reject(e); },
        );
      });
    };

    setSavingGeneral(true);
    setSaveStatus({ kind: 'idle', message: '' });
    const tenantId = user.tenantId;
    try {
      const fee = parseFloat((serviceFee || '0').replace(',', '.'));
      const validFee = isNaN(fee) ? 0 : fee;

      // Refresh session first if expired/near expiry, so requests don't hang on token refresh
      const { data: sess } = await withTimeout(supabase.auth.getSession(), 'sessão');
      const exp = sess.session?.expires_at ?? 0;
      if (!sess.session || exp * 1000 - Date.now() < 60_000) {
        await withTimeout(supabase.auth.refreshSession(), 'renovar sessão');
      }

      const saveTenantPromise = tenantName.trim()
        ? supabase.from('tenants').update({ name: tenantName.trim() }).eq('id', tenantId)
        : Promise.resolve(null);

      // Preserve master_password_* fields stored separately from general settings form
      const lsKey = `print_settings_${tenantId}`;
      let mergedPrintSettings: Record<string, unknown> = { ...(printSettings as any) };
      try {
        const cachedRaw = localStorage.getItem(lsKey);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached && typeof cached === 'object') {
            if (typeof cached.master_password_hash === 'string' && cached.master_password_hash.trim()) {
              mergedPrintSettings.master_password_hash = cached.master_password_hash;
            }
            if (typeof cached.master_password_enabled === 'boolean') {
              mergedPrintSettings.master_password_enabled = cached.master_password_enabled;
            }
            if (typeof cached.master_password_updated_at === 'string') {
              mergedPrintSettings.master_password_updated_at = cached.master_password_updated_at;
            }
          }
        }
      } catch {
        // ignore storage errors
      }

      const settingsPayload = {
        tenant_id: tenantId,
        table_count: count,
        service_fee_percentage: validFee,
        print_settings: mergedPrintSettings,
      };

      const saveSettingsPromise = supabase
        .from('store_settings')
        .upsert(settingsPayload as any, { onConflict: 'tenant_id' })
        .select()
        .single();

      const [tenantRes, settingsRes] = await Promise.all([
        withTimeout(saveTenantPromise as PromiseLike<any>, 'nome da loja'),
        withTimeout(saveSettingsPromise as PromiseLike<any>, 'configurações'),
      ]);

      if (tenantRes?.error) throw new Error(tenantRes.error.message || 'Erro ao salvar dados do estabelecimento.');
      if (settingsRes?.error) throw new Error(settingsRes.error.message || 'Erro ao salvar configurações.');

      setSettings(prev => ({ ...prev, tableCount: count, serviceFeePercentage: validFee || undefined }));
      setServiceFee(validFee !== 0 ? String(validFee) : '');

      const updatedPs = { ...mergedPrintSettings, storeName: tenantName.trim() } as typeof printSettings;
      setPrintSettings(updatedPs);
      localStorage.setItem(lsKey, JSON.stringify(updatedPs));
      (window as any).__printSettingsCache = updatedPs;

      setSaveStatus({ kind: 'saved', message: 'Configurações salvas.' });

      // Table count sync runs in background so it never holds the button
      withTimeout(Promise.resolve(updateTableCount(count)), 'mesas', 20000).catch(err => {
        console.error('[save-all] erro ao ajustar mesas:', err);
        setSaveStatus({ kind: 'error', message: 'Configurações salvas, mas não foi possível ajustar a quantidade de mesas. Tente de novo.' });
      });
    } catch (err: any) {
      console.error('Error saving settings:', err);
      const isTimeout = String(err?.message || '').startsWith('timeout:');
      setSaveStatus({
        kind: 'error',
        message: isTimeout
          ? 'Não foi possível confirmar o salvamento. Verifique a conexão e tente de novo.'
          : `Erro ao salvar configurações: ${err?.message || 'tente de novo.'}`,
      });
    } finally {
      setSavingGeneral(false);
    }
  };

  const updatePS = (key: keyof PrintSettings, value: any) => setPrintSettings(prev => ({ ...prev, [key]: value }));

  return (
    <div className="space-y-4">
      {/* Aviso de Sincronização */}
      <div className="bg-warning/10 border border-warning/40 rounded-xl p-4 flex gap-3 text-warning-foreground">
        <Printer className="h-5 w-5 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h4 className="font-semibold text-sm">Sincronização Automática em Nuvem</h4>
          <p className="text-xs leading-relaxed">
            As alterações salvas nesta página são sincronizadas em tempo real com todos os outros caixas, tablets e celulares que imprimem no seu estabelecimento.
          </p>
        </div>
      </div>


      {/* Card 1: Identidade Visual */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Settings className="h-5 w-5" /> Estabelecimento</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-6">
            <div className="space-y-2">
              <Label>Logo</Label>
              <div className="relative h-20 w-20 rounded-xl border-2 border-dashed border-border overflow-hidden bg-muted flex items-center justify-center">
                {tenantLogo ? (
                  <img src={tenantLogo} alt="Logo" className="h-full w-full object-contain" />
                ) : (
                  <span className="text-2xl text-muted-foreground">{tenantName?.charAt(0)?.toUpperCase() || '?'}</span>
                )}
              </div>
              <label className="cursor-pointer">
                <span className="text-xs text-primary hover:underline">{uploading ? 'Enviando...' : 'Alterar logo'}</span>
                <input aria-label="Alterar logo" type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} disabled={uploading} />
              </label>
              <p className="text-xs text-muted-foreground max-w-60">Compressão automática; imagens de até 20 MB.</p>
              {logoStatus.message && (
                <p role={logoStatus.kind === 'error' ? 'alert' : 'status'} className={`text-xs max-w-60 ${logoStatus.kind === 'error' ? 'text-destructive' : logoStatus.kind === 'success' ? 'text-success' : 'text-muted-foreground'}`}>
                  {logoStatus.message}
                </p>
              )}
            </div>
            <div className="flex-1 space-y-2">
              <Label>Nome do Estabelecimento</Label>
              <Input value={tenantName} onChange={e => setTenantName(e.target.value)} placeholder="Nome da sua loja" />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Card 2: Informações Fiscais e de Contato */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" /> Informações do Estabelecimento</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">Dados que aparecerão no cabeçalho dos recibos impressos. Configure quais são exibidos nos cards de impressão abaixo.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2 sm:col-span-2">
              <Label>Endereço</Label>
              <Input value={printSettings.address || ''} onChange={e => updatePS('address', e.target.value)} placeholder="Rua Exemplo, 123 - Bairro - Cidade/UF" />
            </div>
            <div className="space-y-2">
              <Label>CNPJ / CPF</Label>
              <div className="flex gap-2">
                <select className="flex h-10 w-28 rounded-md border border-input bg-background px-3 py-2 text-sm" value={printSettings.documentType || 'cnpj'} onChange={e => updatePS('documentType', e.target.value as 'cnpj' | 'cpf')}>
                  <option value="cnpj">CNPJ</option>
                  <option value="cpf">CPF</option>
                </select>
                <Input
                  className="flex-1"
                  value={printSettings.document || ''}
                  onChange={e => updatePS('document', applyMask(e.target.value, printSettings.documentType || 'cnpj'))}
                  placeholder={printSettings.documentType === 'cpf' ? '000.000.000-00' : '00.000.000/0000-00'}
                  maxLength={printSettings.documentType === 'cpf' ? 14 : 18}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>WhatsApp</Label>
              <Input
                value={printSettings.whatsapp || ''}
                onChange={e => updatePS('whatsapp', applyMask(e.target.value, 'phone'))}
                placeholder="(00) 00000-0000"
                maxLength={15}
              />
            </div>
          </div>
        </CardContent>
      </Card>


      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Grid3X3 className="h-5 w-5" /> Configurações Gerais</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-end gap-3 max-w-xs">
            <div className="flex-1 space-y-2">
              <Label>Quantidade de mesas (mín. 5)</Label>
              <Input type="number" min={5} max={100} value={tableCount} onChange={e => setTableCount(e.target.value)} />
            </div>
          </div>
          <div className="flex items-end gap-3 max-w-xs">
            <div className="flex-1 space-y-2">
              <Label>Taxa de serviço / comissão (%)</Label>
              <p className="text-xs text-muted-foreground">Aplicada apenas em pedidos do tipo Mesa</p>
              <Input type="text" inputMode="decimal" placeholder="Ex: 10" value={serviceFee} onChange={e => setServiceFee(e.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      {isAdmin && (
        <Card className="border-primary/30">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
                <KeyRound className="h-5 w-5 text-primary" /> Senha Mestra de Exclusão e Estorno
              </CardTitle>
              <Badge variant={!hasMasterPwd ? 'destructive' : masterPwdEnabled ? 'default' : 'secondary'}>
                {!hasMasterPwd ? 'Não configurada' : masterPwdEnabled ? 'Ativa' : 'Desativada'}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Exigida para confirmar a exclusão de itens já salvos, pedidos salvos e pagamentos lançados. Por segurança, a Senha Mestra <strong>não pode ser igual à senha de login do administrador</strong>.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {hasMasterPwd && !masterPwdEnabled && (
              <div className="rounded-md border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                O uso da Senha Mestra está desativado. Exclusões e estornos continuam sendo registrados na auditoria sem solicitar a senha.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {hasMasterPwd && (
                <div className="space-y-1.5">
                  <Label className="text-xs">Senha Mestra Atual *</Label>
                  <PasswordInput
                    placeholder="Senha mestra atual..."
                    value={currentMasterPwd}
                    onChange={e => { setCurrentMasterPwd(e.target.value); setMasterPwdError(null); setMasterPwdSuccess(null); }}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label className="text-xs">{hasMasterPwd ? 'Nova Senha Mestra *' : 'Definir Senha Mestra *'}</Label>
                <PasswordInput
                  placeholder="Mínimo 4 caracteres (distinta do login)..."
                  value={newMasterPwd}
                  onChange={e => { setNewMasterPwd(e.target.value); setMasterPwdError(null); setMasterPwdSuccess(null); }}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Confirmar Senha Mestra *</Label>
                <PasswordInput
                  placeholder="Repita a senha mestra..."
                  value={confirmMasterPwd}
                  onChange={e => { setConfirmMasterPwd(e.target.value); setMasterPwdError(null); setMasterPwdSuccess(null); }}
                />
              </div>
            </div>
            {masterPwdError && <p className="text-xs font-semibold text-destructive">{masterPwdError}</p>}
            {masterPwdSuccess && <p className="text-xs font-semibold text-primary">{masterPwdSuccess}</p>}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {hasMasterPwd && masterPwdEnabled && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleToggleMasterPassword(false)}
                  disabled={togglingMasterPwd || savingMasterPwd}
                  className="gap-2 border-destructive/40 text-destructive hover:bg-destructive/10"
                >
                  {togglingMasterPwd && <Loader2 className="h-4 w-4 animate-spin" />}
                  Desativar Senha Mestra
                </Button>
              )}
              {hasMasterPwd && !masterPwdEnabled && (
                <Button
                  type="button"
                  variant="default"
                  onClick={() => void handleToggleMasterPassword(true)}
                  disabled={togglingMasterPwd || savingMasterPwd}
                  className="gap-2"
                >
                  {togglingMasterPwd && <Loader2 className="h-4 w-4 animate-spin" />}
                  Reativar Senha Mestra
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={handleSaveMasterPassword}
                disabled={savingMasterPwd || togglingMasterPwd || !newMasterPwd.trim() || !confirmMasterPwd.trim()}
                className="gap-2 border-primary/40 text-primary hover:bg-primary/10"
              >
                {savingMasterPwd && <Loader2 className="h-4 w-4 animate-spin" />}
                {hasMasterPwd ? 'Atualizar Senha Mestra' : 'Salvar Senha Mestra'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Cabeçalho e Rodapé do Recibo */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Printer className="h-5 w-5" /> Recibo / Conta — Visibilidade do Cabeçalho</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">Escolha quais informações do estabelecimento serão exibidas no topo do recibo impresso.</p>
          <div className="space-y-3">
            <div className="flex items-center justify-between py-2 border-b">
              <div>
                <p className="text-sm font-medium">Endereço</p>
                <p className="text-xs text-muted-foreground">{printSettings.address || 'Não configurado'}</p>
              </div>
              <Switch checked={!!printSettings.showAddress} onCheckedChange={v => updatePS('showAddress', v)} />
            </div>
            <div className="flex items-center justify-between py-2 border-b">
              <div>
                <p className="text-sm font-medium">{printSettings.documentType?.toUpperCase() || 'CNPJ'}</p>
                <p className="text-xs text-muted-foreground">{printSettings.document || 'Não configurado'}</p>
              </div>
              <Switch checked={!!printSettings.showDocument} onCheckedChange={v => updatePS('showDocument', v)} />
            </div>
            <div className="flex items-center justify-between py-2">
              <div>
                <p className="text-sm font-medium">WhatsApp</p>
                <p className="text-xs text-muted-foreground">{printSettings.whatsapp || 'Não configurado'}</p>
              </div>
              <Switch checked={!!printSettings.showWhatsapp} onCheckedChange={v => updatePS('showWhatsapp', v)} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Printer className="h-5 w-5" /> Recibo / Conta — Rodapé Personalizado</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">Informações exibidas no final do recibo. Ative apenas o que deseja imprimir.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Chave PIX</Label>
              <Input value={printSettings.pixKey || ''} onChange={e => updatePS('pixKey', e.target.value)} placeholder="email@exemplo.com ou CPF/CNPJ" />
            </div>
            <div className="space-y-2">
              <Label>Instagram</Label>
              <Input value={printSettings.instagram || ''} onChange={e => updatePS('instagram', e.target.value)} placeholder="@seurestaurante" />
            </div>
            <div className="sm:col-span-2 space-y-2">
              <Label>Mensagem de Obrigado</Label>
              <Input value={printSettings.thankMessage || ''} onChange={e => updatePS('thankMessage', e.target.value)} placeholder="Obrigado pela preferência!" />
            </div>
          </div>
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between py-2 border-b">
              <p className="text-sm font-medium">Exibir Chave PIX</p>
              <Switch checked={!!printSettings.showPixKey} onCheckedChange={v => updatePS('showPixKey', v)} />
            </div>
            <div className="flex items-center justify-between py-2 border-b">
              <p className="text-sm font-medium">Exibir Instagram</p>
              <Switch checked={!!printSettings.showInstagram} onCheckedChange={v => updatePS('showInstagram', v)} />
            </div>
            <div className="flex items-center justify-between py-2">
              <p className="text-sm font-medium">Exibir Mensagem de Obrigado</p>
              <Switch checked={!!printSettings.showThankMessage} onCheckedChange={v => updatePS('showThankMessage', v)} />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col items-end gap-2 pt-4">
        <Button onClick={handleSaveAll} size="lg" className="w-full sm:w-auto gap-2" disabled={savingGeneral}>
          {savingGeneral && <Loader2 className="h-4 w-4 animate-spin" />}
          {savingGeneral ? 'Salvando tudo...' : 'Salvar Tudo'}
        </Button>
        {saveStatus.kind !== 'idle' && (
          <p role="status" className={`text-sm ${saveStatus.kind === 'error' ? 'text-destructive' : 'text-primary'}`}>
            {saveStatus.message}
          </p>
        )}
      </div>
    </div>
  );
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: AppRole;
  commission: number;
}

async function resolveTenantIdBySlug(slug: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('get_tenant_branding', { _slug: slug });
  if (error || !data) return null;
  const row = Array.isArray(data) ? data[0] : data;
  return row?.id || null;
}

async function extractFunctionError(data: any, error: any): Promise<string | null> {
  let msg: string | null = data?.error ? String(data.error) : null;
  if (error) {
    try {
      const body = await error.context?.json?.();
      msg = body?.error ? String(body.error) : error.message;
    } catch {
      msg = error.message;
    }
  }
  return msg;
}

function UsuariosTab() {
  const { user } = useAuth();
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [savingUser, setSavingUser] = useState(false);
  const [userFormError, setUserFormError] = useState<string | null>(null);
  const [userFormSuccess, setUserFormSuccess] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', email: '', role: 'atendente' as AppRole, password: '', commission: '' });
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [resetModal, setResetModal] = useState<UserRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetting, setResetting] = useState(false);
  const [mirrorToPartner, setMirrorToPartner] = useState(true);
  const [syncingPartner, setSyncingPartner] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);
  const effectiveSlug = routeSlug || user?.tenantSlug;
  const partnerInfo = getLinkedStoreInfo(getLinkedPartnerSlug(effectiveSlug));

  const fetchUsers = useCallback(async () => {
    // tenant_members is already filtered by RLS to current tenant
    const { data: members } = await supabase.from('tenant_members').select('user_id, commission_percentage');
    if (!members || members.length === 0) { setUsers([]); setLoadingUsers(false); return; }

    const memberUserIds = members.map(m => m.user_id);
    const { data: profiles } = await supabase.from('profiles').select('id, name, email, phone').in('id', memberUserIds);
    const { data: roles } = await supabase.from('user_roles').select('user_id, role').in('user_id', memberUserIds);

    if (profiles) {
      const userList: UserRow[] = profiles.map(p => {
        const userRole = roles?.find(r => r.user_id === p.id);
        const member = members.find(m => m.user_id === p.id);
        return { id: p.id, name: p.name, email: p.email, phone: p.phone || '', role: (userRole?.role as AppRole) || 'atendente', commission: Number((member as any)?.commission_percentage || 0) };
      });
      setUsers(userList);
    }
    setLoadingUsers(false);
  }, []);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const resetForm = () => {
    setForm({ name: '', email: '', role: 'atendente', password: '', commission: '' });
    setMirrorToPartner(true);
    setShowForm(false);
    setEditingId(null);
  };

  const handleSyncLinkedStore = async () => {
    if (!partnerInfo) return;
    setSyncingPartner(true);
    setSyncFeedback(null);
    try {
      const sourceTenantId =
        user?.tenantId && user.tenantId !== 'default'
          ? user.tenantId
          : effectiveSlug
            ? await resolveTenantIdBySlug(effectiveSlug)
            : null;
      if (!sourceTenantId) {
        throw new Error('Não foi possível identificar a loja atual.');
      }

      const { data, error } = await supabase.functions.invoke('manage-users', {
        body: { action: 'sync_linked_store_users', tenant_id: sourceTenantId },
      });
      const msg = await extractFunctionError(data, error);

      // Automatic fallback when the deployed `manage-users` Edge Function doesn't have `sync_linked_store_users` yet
      if (msg && /invalid action/i.test(msg)) {
        const partnerTenantId = await resolveTenantIdBySlug(partnerInfo.slug);
        if (!partnerTenantId) {
          throw new Error(`Loja parceira (${partnerInfo.label}) não encontrada no banco.`);
        }
        const eligibleUsers = users.filter((u) => u.role !== 'superadmin' && u.email?.trim());
        let created = 0;
        let alreadyExists = 0;
        const failures: string[] = [];

        for (const u of eligibleUsers) {
          const password = `${crypto.randomUUID().replace(/-/g, '')}Aa1!`;
          const { data: cData, error: cError } = await supabase.functions.invoke('manage-users', {
            body: {
              action: 'create',
              email: u.email.trim(),
              password,
              name: u.name,
              phone: u.phone || null,
              role: u.role,
              tenant_id: partnerTenantId,
              commission: u.commission,
            },
          });
          const cMsg = await extractFunctionError(cData, cError);
          if (!cMsg) {
            created += 1;
          } else if (cMsg.toLowerCase().includes('já está cadastrado')) {
            alreadyExists += 1;
          } else {
            failures.push(`${u.email}: ${cMsg}`);
          }
        }

        let syncedPw = 0;
        let pwRpcAvailable = false;
        if (created > 0 || alreadyExists > 0) {
          try {
            const { data: pwData, error: pwError } = await (supabase.rpc as any)('sync_linked_store_passwords', {
              _source_tenant_id: sourceTenantId,
              _target_tenant_id: partnerTenantId,
              _overwrite_existing: false,
            });
            if (!pwError) {
              pwRpcAvailable = true;
              syncedPw = Number(pwData) || 0;
            }
          } catch {
            // RPC not applied yet
          }
        }

        if (failures.length > 0 && created === 0) {
          const message = `Falha ao sincronizar com ${partnerInfo.label}: ${failures[0]}`;
          setSyncFeedback({ type: 'error', message });
          toast.error(message);
        } else if (created > 0) {
          const parts = [
            `${created} usuário(s) duplicado(s) para ${partnerInfo.label}`,
            `${alreadyExists} já existente(s)`,
          ];
          if (syncedPw > 0) parts.push(`${syncedPw} senha(s) sincronizada(s)`);
          if (failures.length > 0) parts.push(`${failures.length} falha(s): ${failures[0]}`);
          const tail = pwRpcAvailable
            ? ` Execute também em ${partnerInfo.label} para sincronizar no sentido inverso.`
            : ` Execute a migration de sincronização de senhas (ou redefina a senha / publique switch-linked-store) para acessar com a mesma senha. Execute também em ${partnerInfo.label} para sincronizar no sentido inverso.`;
          const message = `${parts.join(', ')}.${tail}`;
          setSyncFeedback({ type: failures.length > 0 ? 'error' : 'success', message });
          toast.success(message);
        } else {
          const pwNote = syncedPw > 0 ? ` ${syncedPw} senha(s) sincronizada(s).` : '';
          const message = `Todos os ${alreadyExists} usuário(s) desta loja já existem em ${partnerInfo.label}.${pwNote} Execute também em ${partnerInfo.label} para sincronizar no sentido inverso.`;
          setSyncFeedback({ type: syncedPw > 0 ? 'success' : 'info', message });
          toast.info(message);
        }
        fetchUsers();
        return;
      }

      if (msg) throw new Error(msg);

      const created = Number((data as any)?.createdCount || 0);
      const skipped = Number((data as any)?.skippedCount || 0);
      const failed = Number((data as any)?.failedCount || 0);
      const sourceToPartner = Number((data as any)?.sourceToPartner || 0);
      const partnerToSource = Number((data as any)?.partnerToSource || 0);
      const errors = Array.isArray((data as any)?.errors) ? (data as any).errors : [];

      if (failed > 0 && created === 0) {
        const firstErr = errors[0]?.error || 'Erro desconhecido';
        const message = `Falha ao sincronizar com ${partnerInfo.label}: ${firstErr}`;
        setSyncFeedback({ type: 'error', message });
        toast.error(message);
      } else if (created > 0) {
        const details = [`${created} duplicado(s) (${sourceToPartner} ida, ${partnerToSource} volta)`, `${skipped} já existente(s)`];
        if (failed > 0) details.push(`${failed} falha(s): ${errors[0]?.email || ''} ${errors[0]?.error || ''}`.trim());
        const message = `Equipe sincronizada com ${partnerInfo.label}: ${details.join(', ')}.`;
        setSyncFeedback({ type: failed > 0 ? 'error' : 'success', message });
        toast.success(message);
      } else {
        const message = `Equipes já estão sincronizadas com ${partnerInfo.label} (${skipped} verificado(s)).`;
        setSyncFeedback({ type: 'info', message });
        toast.info(message);
      }
      fetchUsers();
    } catch (err: any) {
      const message = err?.message || 'Erro ao sincronizar equipe com a loja parceira.';
      setSyncFeedback({ type: 'error', message });
      toast.error(message);
    } finally {
      setSyncingPartner(false);
    }
  };

  const handleSave = async () => {
    setUserFormError(null);
    setUserFormSuccess(null);
    const name = form.name.trim();
    const email = form.email.trim();
    if (!name || !email) { setUserFormError('Preencha nome e e-mail.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setUserFormError('E-mail inválido.'); return; }
    const commissionVal = parseFloat(form.commission.replace(',', '.')) || 0;
    setSavingUser(true);
    try {
      if (editingId) {
        await supabase.from('profiles').update({ name }).eq('id', editingId);
        const { data: existingRole } = await supabase.from('user_roles').select('id').eq('user_id', editingId).maybeSingle();
        if (existingRole) await supabase.from('user_roles').update({ role: form.role }).eq('user_id', editingId);
        else await supabase.from('user_roles').insert({ user_id: editingId, role: form.role });
        await supabase.from('tenant_members').update({ commission_percentage: commissionVal } as any).eq('user_id', editingId);
        setUserFormSuccess('Usuário atualizado!');
      } else {
        if (!form.password || form.password.length < 6) { setUserFormError('A senha deve ter no mínimo 6 caracteres.'); return; }
        const { data, error } = await supabase.functions.invoke('manage-users', {
          body: {
            action: 'create',
            email,
            password: form.password,
            name,
            role: form.role,
            tenant_id: user?.tenantId,
            commission: commissionVal,
            ...(partnerInfo ? { mirror_to_linked_store: mirrorToPartner } : {}),
          },
        });
        const msg = await extractFunctionError(data, error);
        if (msg) { setUserFormError(formatAuthError(msg)); return; }

        let mirroredToPartner = (data as any)?.mirroredToPartner === true;
        if (partnerInfo && mirrorToPartner && !mirroredToPartner && form.role !== 'superadmin') {
          const partnerTenantId = await resolveTenantIdBySlug(partnerInfo.slug);
          if (partnerTenantId) {
            const { data: mData, error: mError } = await supabase.functions.invoke('manage-users', {
              body: {
                action: 'create',
                email,
                password: form.password,
                name,
                role: form.role,
                tenant_id: partnerTenantId,
                commission: commissionVal,
              },
            });
            const mMsg = await extractFunctionError(mData, mError);
            if (!mMsg || mMsg.toLowerCase().includes('já está cadastrado')) {
              mirroredToPartner = true;
            }
          }
        }

        setUserFormSuccess(
          mirroredToPartner && partnerInfo
            ? `Usuário ${name} criado nas duas lojas (${partnerInfo.label})!`
            : `Usuário ${name} criado!`,
        );
      }
      resetForm();
      setTimeout(fetchUsers, 300);
    } catch (e: any) {
      setUserFormError(formatAuthError(e));
    } finally {
      setSavingUser(false);
    }
  };

  const handleEdit = (u: UserRow) => {
    setForm({ name: u.name, email: u.email, role: u.role, password: '', commission: u.commission.toString() });
    setEditingId(u.id);
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    try {
      const { data, error } = await supabase.functions.invoke('manage-users', {
        body: { action: 'delete', user_id: id }
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success('Usuário removido com sucesso');
      fetchUsers();
    } catch (err: any) {
      toast.error(err.message || 'Erro ao remover usuário');
    }
  };

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5" /> Usuários</CardTitle>
          {userFormSuccess && !showForm && <p className="text-sm text-primary font-medium">{userFormSuccess}</p>}
          {!showForm && (
            <div className="flex items-center gap-2 flex-wrap">
              {partnerInfo && (
                <Button size="sm" variant="outline" onClick={() => void handleSyncLinkedStore()} disabled={syncingPartner}>
                  <RefreshCw className={`h-4 w-4 mr-1 ${syncingPartner ? 'animate-spin' : ''}`} />
                  {syncingPartner ? 'Sincronizando...' : `Sincronizar com ${partnerInfo.shortLabel}`}
                </Button>
              )}
              <Button size="sm" onClick={() => setShowForm(true)}><Plus className="h-4 w-4 mr-1" /> Novo</Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {syncFeedback && (
            <div
              className={`rounded-lg border px-3 py-2 text-sm flex items-start justify-between gap-2 ${
                syncFeedback.type === 'error'
                  ? 'border-destructive/40 bg-destructive/10 text-destructive'
                  : syncFeedback.type === 'success'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : 'border-border bg-muted/50 text-foreground'
              }`}
            >
              <span>{syncFeedback.message}</span>
              <button
                type="button"
                onClick={() => setSyncFeedback(null)}
                className="shrink-0 opacity-70 hover:opacity-100"
                aria-label="Fechar aviso"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {showForm && (
            <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Nome</Label>
                  <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Nome completo" />
                </div>
                <div className="space-y-1">
                  <Label>Email</Label>
                  <Input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="email@exemplo.com" disabled={!!editingId} />
                </div>
                <div className="space-y-1">
                  <Label>Função</Label>
                  <Select value={form.role} onValueChange={v => setForm(f => ({ ...f, role: v as AppRole }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Administrador</SelectItem>
                      <SelectItem value="atendente">Atendente</SelectItem>
                      <SelectItem value="motoboy">Motoboy</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {!editingId && (
                  <div className="space-y-1">
                    <Label>Senha</Label>
                    <PasswordInput value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} placeholder="••••••" />
                  </div>
                )}
                {(form.role === 'atendente') && (
                  <div className="space-y-1">
                    <Label>Comissão (%)</Label>
                    <Input type="text" inputMode="decimal" value={form.commission} onChange={e => setForm(f => ({ ...f, commission: e.target.value }))} placeholder="Ex: 5" />
                  </div>
                )}
              </div>
              {!editingId && partnerInfo && (
                <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={mirrorToPartner}
                    onChange={e => setMirrorToPartner(e.target.checked)}
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                  />
                  <span>Liberar acesso também em <strong>{partnerInfo.label}</strong></span>
                </label>
              )}
              {userFormError && <p className="text-sm text-destructive font-medium">{userFormError}</p>}
              <div className="flex gap-2">
                <Button size="sm" onClick={handleSave} disabled={savingUser}><Check className="h-4 w-4 mr-1" /> {savingUser ? 'Salvando...' : editingId ? 'Atualizar' : 'Criar'}</Button>
                <Button size="sm" variant="ghost" onClick={resetForm}><X className="h-4 w-4 mr-1" /> Cancelar</Button>
              </div>
            </div>
          )}

          {loadingUsers ? (
            <div className="space-y-3 py-2">
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-lg" />
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {users.map(u => (
                <div key={u.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/40 border">
                  <div>
                    <p className="font-medium text-foreground">{u.name}</p>
                    <p className="text-sm text-muted-foreground">{u.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={u.role === 'admin' ? 'default' : 'secondary'}>{roleLabels[u.role]}</Badge>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleEdit(u)}>
                      <Edit2 className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setResetModal(u)} title="Redefinir senha">
                      <KeyRound className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleDelete(u.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!resetModal} onOpenChange={() => { setResetModal(null); setNewPassword(''); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Redefinir Senha</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Usuário: <strong>{resetModal?.name}</strong> ({resetModal?.email})
          </p>
          <div className="space-y-2">
            <Label>Nova Senha</Label>
            <PasswordInput value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Mínimo 6 caracteres" />
          </div>
          <Button onClick={async () => {
            if (!resetModal || !newPassword || newPassword.length < 6) {
              toast.error('Senha deve ter pelo menos 6 caracteres');
              return;
            }
            setResetting(true);
            try {
              const { data, error } = await supabase.functions.invoke('manage-users', {
                body: {
                  action: 'reset_password',
                  user_id: resetModal.id,
                  new_password: newPassword,
                  ...(partnerInfo ? { mirror_to_linked_store: true } : {}),
                },
              });
              const rMsg = await extractFunctionError(data, error);
              if (rMsg) throw new Error(rMsg);

              let mirrored = (data as any)?.mirroredToPartner === true;
              if (partnerInfo && !mirrored) {
                try {
                  const sourceTenantId =
                    user?.tenantId && user.tenantId !== 'default'
                      ? user.tenantId
                      : effectiveSlug
                        ? await resolveTenantIdBySlug(effectiveSlug)
                        : null;
                  const partnerTenantId = await resolveTenantIdBySlug(partnerInfo.slug);
                  if (sourceTenantId && partnerTenantId) {
                    const { error: pwErr } = await (supabase.rpc as any)('sync_linked_store_passwords', {
                      _source_tenant_id: sourceTenantId,
                      _target_tenant_id: partnerTenantId,
                      _overwrite_existing: true,
                    });
                    if (!pwErr) mirrored = true;
                  }
                } catch {
                  // Best-effort fallback if RPC is not deployed yet
                }
              }

              toast.success(
                mirrored && partnerInfo
                  ? `Senha de ${resetModal.name} redefinida nas duas lojas (${partnerInfo.label})!`
                  : `Senha de ${resetModal.name} redefinida!`,
              );
              setResetModal(null);
              setNewPassword('');
            } catch (err: any) {
              toast.error(err.message || 'Erro ao redefinir senha');
            } finally {
              setResetting(false);
            }
          }} disabled={resetting} className="w-full">
            {resetting ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Redefinindo...</> : 'Redefinir Senha'}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

import { Checkbox } from '@/components/ui/checkbox';
import { PERMISSION_KEYS } from '@/hooks/use-attendant-permissions';
import { Wallet, Package as PackageIcon, Truck, BarChart3, Receipt } from 'lucide-react';

const permissionLabels: Record<string, string> = {
  manage_categories: 'Cadastrar/editar categorias',
  manage_products: 'Cadastrar/editar produtos',
  edit_prices: 'Alterar preços e descrições',
  manage_stock: 'Dar entrada no estoque',
  manage_suppliers: 'Gerenciar fornecedores',
  remove_order_items: 'Remover itens do pedido',
  cancel_orders: 'Cancelar pedidos',
  apply_discounts: 'Aplicar descontos',
  view_orders_history: 'Ver histórico de pedidos',
  manage_customers: 'Gerenciar clientes',
  manage_coupons: 'Gerenciar cupons/promoções',
  manage_cash: 'Movimentar caixa (entradas/saídas)',
  open_cash_register: 'Abrir caixa (iniciar turno)',
  close_cash_register: 'Fechar caixa (encerrar turno)',
  view_cash_register: 'Ver caixa',
  manage_tables: 'Gerenciar mesas',
  use_counter: 'Atender no balcão',
  view_reports: 'Ver relatórios e faturamento',
  manage_printers: 'Configurar impressoras',
};

const permissionGroups: { key: string; label: string; icon: React.ElementType; items: string[] }[] = [
  { key: 'caixa', label: 'Caixa', icon: Wallet, items: ['open_cash_register','close_cash_register','view_cash_register','manage_cash'] },
  { key: 'pedidos', label: 'Pedidos & Vendas', icon: Receipt, items: ['remove_order_items','cancel_orders','apply_discounts','view_orders_history'] },
  { key: 'catalogo', label: 'Catálogo & Estoque', icon: PackageIcon, items: ['manage_categories','manage_products','edit_prices','manage_stock','manage_suppliers'] },
  { key: 'salao', label: 'Salão', icon: Truck, items: ['manage_tables','use_counter'] },
  { key: 'clientes', label: 'Clientes & Promoções', icon: Users, items: ['manage_customers','manage_coupons'] },
  { key: 'relatorios', label: 'Relatórios', icon: BarChart3, items: ['view_reports'] },
  { key: 'sistema', label: 'Sistema', icon: Settings, items: ['manage_printers'] },
];

const permissionKeys: string[] = [...PERMISSION_KEYS];

interface AttendantPermissionsRow {
  id?: string;
  user_id: string;
  [key: string]: any;
}

function PermissoesTab() {
  const [users, setUsers] = useState<{ id: string; name: string; email: string; role: string }[]>([]);
  const [permissions, setPermissions] = useState<Record<string, AttendantPermissionsRow>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [copyModal, setCopyModal] = useState<{ open: boolean; sourceUserId: string | null }>({ open: false, sourceUserId: null });
  const [copyTargets, setCopyTargets] = useState<Set<string>>(new Set());
  const [copying, setCopying] = useState(false);

  const fetchData = useCallback(async () => {
    const { data: members } = await supabase.from('tenant_members').select('user_id');
    if (!members || members.length === 0) { setUsers([]); setLoading(false); return; }
    const memberIds = members.map(m => m.user_id);

    const { data: profiles } = await supabase.from('profiles').select('id, name, email').in('id', memberIds);
    const { data: roles } = await supabase.from('user_roles').select('user_id, role').in('user_id', memberIds);
    const { data: perms } = await supabase.from('attendant_permissions').select('*');

    const attendants = (profiles || []).filter(p => {
      const role = roles?.find(r => r.user_id === p.id);
      const effectiveRole = role?.role || 'atendente';
      return effectiveRole === 'atendente';
    }).map(p => ({ id: p.id, name: p.name, email: p.email, role: 'atendente' }));

    setUsers(attendants);
    setSelectedUserId(prev => prev && attendants.some(a => a.id === prev) ? prev : (attendants[0]?.id ?? null));

    const permMap: Record<string, AttendantPermissionsRow> = {};
    for (const perm of (perms || [])) {
      permMap[perm.user_id] = perm;
    }
    setPermissions(permMap);
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const togglePermission = async (userId: string, key: string) => {
    setSaving(userId);
    const existing = permissions[userId];
    const currentVal = existing?.[key] ?? false;
    const newVal = !currentVal;

    if (existing?.id) {
      await supabase.from('attendant_permissions').update({ [key]: newVal } as any).eq('id', existing.id);
    } else {
      const newPerms: any = { user_id: userId };
      permissionKeys.forEach(k => newPerms[k] = k === key ? newVal : false);
      const { data } = await supabase.from('attendant_permissions').insert(newPerms).select().single();
      if (data) {
        setPermissions(prev => ({ ...prev, [userId]: data }));
        setSaving(null);
        return;
      }
    }

    setPermissions(prev => ({
      ...prev,
      [userId]: { ...prev[userId], user_id: userId, [key]: newVal },
    }));
    setSaving(null);
  };

  const toggleAll = async (userId: string, enable: boolean) => {
    setSaving(userId);
    const updates: any = {};
    permissionKeys.forEach(k => updates[k] = enable);

    const existing = permissions[userId];
    if (existing?.id) {
      await supabase.from('attendant_permissions').update(updates).eq('id', existing.id);
    } else {
      const { data } = await supabase.from('attendant_permissions').insert({ user_id: userId, ...updates }).select().single();
      if (data) {
        setPermissions(prev => ({ ...prev, [userId]: data }));
        setSaving(null);
        return;
      }
    }
    setPermissions(prev => ({
      ...prev,
      [userId]: { ...prev[userId], user_id: userId, ...updates },
    }));
    setSaving(null);
  };

  const openCopyModal = (sourceUserId: string) => {
    setCopyModal({ open: true, sourceUserId });
    setCopyTargets(new Set());
  };

  const runCopy = async () => {
    if (!copyModal.sourceUserId || copyTargets.size === 0) return;
    const source = permissions[copyModal.sourceUserId];
    if (!source) { toast.error('Origem sem permissões salvas'); return; }
    setCopying(true);
    const updates: any = {};
    permissionKeys.forEach(k => updates[k] = source[k] ?? false);

    const targets = Array.from(copyTargets);
    for (const targetUserId of targets) {
      const existing = permissions[targetUserId];
      if (existing?.id) {
        await supabase.from('attendant_permissions').update(updates).eq('id', existing.id);
        setPermissions(prev => ({
          ...prev,
          [targetUserId]: { ...prev[targetUserId], user_id: targetUserId, ...updates },
        }));
      } else {
        const { data } = await supabase.from('attendant_permissions').insert({ user_id: targetUserId, ...updates }).select().single();
        if (data) {
          setPermissions(prev => ({ ...prev, [targetUserId]: data }));
        }
      }
    }
    setCopying(false);
    setCopyModal({ open: false, sourceUserId: null });
    setCopyTargets(new Set());
    toast.success(`Permissões copiadas para ${targets.length} ${targets.length === 1 ? 'usuário' : 'usuários'}!`);
  };

  const toggleTarget = (userId: string) => {
    setCopyTargets(prev => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const sourceUser = copyModal.sourceUserId ? users.find(u => u.id === copyModal.sourceUserId) : null;
  const targetCandidates = users.filter(u => u.id !== copyModal.sourceUserId);
  const allTargetsSelected = targetCandidates.length > 0 && targetCandidates.every(u => copyTargets.has(u.id));

  if (loading) return (
    <Card>
      <CardHeader>
        <Skeleton className="h-6 w-48" />
      </CardHeader>
      <CardContent className="space-y-4">
        <Skeleton className="h-10 w-full max-w-md" />
        <div className="space-y-2 pt-4">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-md" />
          ))}
        </div>
      </CardContent>
    </Card>
  );

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" /> Permissões de Atendentes</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {users.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-4">Nenhum atendente cadastrado.</p>
          )}
          {users.length > 0 && (
            <div className="space-y-2 max-w-md">
              <Label className="text-sm">Atendente</Label>
              <Select value={selectedUserId ?? undefined} onValueChange={(v) => setSelectedUserId(v)}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um atendente" />
                </SelectTrigger>
                <SelectContent>
                  {users.map(u => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name} — <span className="text-muted-foreground">{u.email}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {selectedUserId && (() => {
            const u = users.find(x => x.id === selectedUserId);
            if (!u) return null;
            return (
              <div className="border rounded-lg p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-foreground">{u.name}</p>
                    <p className="text-xs text-muted-foreground">{u.email}</p>
                  </div>
                  <div className="flex gap-1 flex-wrap">
                    <Button size="sm" variant="outline" className="text-xs h-8" onClick={() => toggleAll(u.id, true)}>
                      Marcar todos
                    </Button>
                    <Button size="sm" variant="ghost" className="text-xs h-8" onClick={() => toggleAll(u.id, false)}>
                      Desmarcar
                    </Button>
                    {users.length > 1 && (
                      <Button size="sm" variant="outline" className="text-xs h-8 gap-1" onClick={() => openCopyModal(u.id)}>
                        <Users className="h-3.5 w-3.5" /> Copiar para outros…
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {permissionGroups.map(group => (
                    <div key={group.key} className="border rounded-md p-3 bg-muted/30 space-y-2">
                      <div className="flex items-center gap-2 pb-1 border-b border-border/50">
                        <group.icon className="h-4 w-4 text-primary" />
                        <span className="text-xs font-semibold text-foreground uppercase tracking-wide">{group.label}</span>
                      </div>
                      <div className="space-y-1.5">
                        {group.items.map(key => (
                          <label key={key} className="flex items-center gap-2 text-sm cursor-pointer">
                            <Switch
                              checked={permissions[u.id]?.[key] ?? false}
                              onCheckedChange={() => togglePermission(u.id, key)}
                              disabled={saving === u.id}
                            />
                            <span className="text-foreground text-xs sm:text-sm">{permissionLabels[key]}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </CardContent>
      </Card>

      <Dialog open={copyModal.open} onOpenChange={(v) => !v && setCopyModal({ open: false, sourceUserId: null })}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Copiar permissões</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Copiar todas as permissões de <strong>{sourceUser?.name}</strong> para os usuários selecionados:
          </p>
          {targetCandidates.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">Nenhum outro atendente disponível.</p>
          ) : (
            <>
              <label className="flex items-center gap-2 text-sm cursor-pointer border-b pb-2">
                <Checkbox
                  checked={allTargetsSelected}
                  onCheckedChange={(v) => {
                    if (v) setCopyTargets(new Set(targetCandidates.map(u => u.id)));
                    else setCopyTargets(new Set());
                  }}
                />
                <span className="font-medium">Selecionar todos</span>
              </label>
              <div className="max-h-64 overflow-y-auto space-y-1 pr-1">
                {targetCandidates.map(u => (
                  <label key={u.id} className="flex items-center gap-2 text-sm cursor-pointer p-1.5 hover:bg-muted rounded">
                    <Checkbox
                      checked={copyTargets.has(u.id)}
                      onCheckedChange={() => toggleTarget(u.id)}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground truncate">{u.name}</p>
                      <p className="text-xs text-muted-foreground truncate">{u.email}</p>
                    </div>
                  </label>
                ))}
              </div>
              <Button
                onClick={runCopy}
                disabled={copying || copyTargets.size === 0}
                className="w-full"
              >
                {copying
                  ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Copiando…</>
                  : `Copiar para ${copyTargets.size} ${copyTargets.size === 1 ? 'usuário' : 'usuários'}`}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

// ImpressoraTab is now imported from @/components/ImpressoraTab

export default Configuracoes;
