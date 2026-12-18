import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { createClient } from '@supabase/supabase-js';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { getLinkedPartnerSlug, getLinkedStoreInfo } from '@/lib/linked-stores';

type Tenant = { id: string; name: string; slug: string };

export interface UserFormValue {
  id?: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  tenant_id: string;
  password?: string;
}

interface Props {
  open: boolean;
  mode: 'create' | 'edit';
  initial?: UserFormValue;
  tenants: Tenant[];
  onClose: () => void;
  onSaved: () => void;
}

const ROLES = [
  { value: 'admin', label: 'Administrador' },
  { value: 'atendente', label: 'Atendente' },
  { value: 'motoboy', label: 'Motoboy' },
];

/** Phone mask (00) 00000-0000 */
function maskPhone(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function UserFormModal({ open, mode, initial, tenants, onClose, onSaved }: Props) {
  const [form, setForm] = useState<UserFormValue>({
    name: '', email: '', phone: '', role: 'atendente', tenant_id: '', password: '',
  });
  const [saving, setSaving] = useState(false);
  const [mirrorToPartner, setMirrorToPartner] = useState(true);

  const selectedTenantSlug = tenants.find(t => t.id === form.tenant_id)?.slug;
  const partnerInfo = getLinkedStoreInfo(getLinkedPartnerSlug(selectedTenantSlug));

  useEffect(() => {
    if (open) {
      setForm(initial ?? { name: '', email: '', phone: '', role: 'atendente', tenant_id: tenants[0]?.id || '', password: '' });
      setMirrorToPartner(true);
    }
  }, [open, initial, tenants]);

  const handleSave = async () => {
    if (!form.name.trim() || !form.email.trim() || !form.role || !form.tenant_id) {
      toast.error('Preencha nome, email, função e tenant');
      return;
    }
    if (mode === 'create' && (!form.password || form.password.length < 6)) {
      toast.error('Senha deve ter no mínimo 6 caracteres');
      return;
    }
    setSaving(true);
    try {
      const action = mode === 'create' ? 'create' : 'update';
      const { data, error } = await supabase.functions.invoke('manage-users', {
        body: {
          action,
          user_id: form.id,
          name: form.name.trim(),
          email: form.email.trim(),
          phone: form.phone || null,
          role: form.role,
          tenant_id: form.tenant_id,
          ...(mode === 'create'
            ? {
                password: form.password,
                ...(partnerInfo ? { mirror_to_linked_store: mirrorToPartner } : {}),
              }
            : {}),
        },
      });
      let msg: string | null = (data as any)?.error ? String((data as any).error) : null;
      if (error) {
        try {
          const body = await (error as any).context?.json?.();
          msg = body?.error ? String(body.error) : error.message;
        } catch {
          msg = error.message;
        }
      }
      if (msg) {
        throw new Error(msg);
      }

      let mirroredToPartner = (data as any)?.mirroredToPartner === true;
      if (mode === 'create' && partnerInfo && mirrorToPartner && !mirroredToPartner && form.role !== 'superadmin') {
        const partnerTenant = tenants.find(t => t.slug.toLowerCase() === partnerInfo.slug.toLowerCase());
        if (partnerTenant) {
          const { data: mData, error: mError } = await supabase.functions.invoke('manage-users', {
            body: {
              action: 'create',
              name: form.name.trim(),
              email: form.email.trim(),
              phone: form.phone || null,
              role: form.role,
              tenant_id: partnerTenant.id,
              password: form.password,
            },
          });
          let mMsg: string | null = (mData as any)?.error ? String((mData as any).error) : null;
          if (mError) {
            try {
              const body = await (mError as any).context?.json?.();
              mMsg = body?.error ? String(body.error) : mError.message;
            } catch {
              mMsg = mError.message;
            }
          }
          if (!mMsg || mMsg.toLowerCase().includes('já está cadastrado')) {
            mirroredToPartner = true;
          } else {
            toast.warning(`Usuário criado, mas falhou ao espelhar em ${partnerInfo.label}: ${mMsg}`);
          }
        }
      }

      toast.success(
        mode === 'create'
          ? mirroredToPartner && partnerInfo
            ? `Usuário criado nas duas lojas (${partnerInfo.label})!`
            : 'Usuário criado!'
          : 'Usuário atualizado!',
      );
      onSaved();
      onClose();
    } catch (e: any) {
      console.error('[UserFormModal] Erro ao salvar usuário:', e);
      toast.error(e?.message || 'Erro ao salvar usuário');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === 'create' ? 'Novo Usuário' : 'Editar Usuário'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Nome</Label>
            <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <Label>Email</Label>
            <Input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <Label>Telefone</Label>
            <Input value={form.phone || ''} onChange={e => setForm({ ...form, phone: maskPhone(e.target.value) })} placeholder="(00) 00000-0000" />
          </div>
          {mode === 'create' && (
            <div>
              <Label>Senha</Label>
              <PasswordInput value={form.password || ''} onChange={e => setForm({ ...form, password: e.target.value })} placeholder="mínimo 6 caracteres" />
            </div>
          )}
          <div>
            <Label>Função</Label>
            <Select value={form.role} onValueChange={v => setForm({ ...form, role: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {ROLES.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Tenant</Label>
            <Select value={form.tenant_id} onValueChange={v => setForm({ ...form, tenant_id: v })}>
              <SelectTrigger><SelectValue placeholder="Selecione..." /></SelectTrigger>
              <SelectContent>
                {tenants.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {mode === 'create' && partnerInfo && (
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={mirrorToPartner}
                onChange={e => setMirrorToPartner(e.target.checked)}
                className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
              />
              <span>Criar acesso também em <strong>{partnerInfo.label}</strong></span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {mode === 'create' ? 'Criar' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
