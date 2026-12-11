import React, { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import {
  type TenantUnitType,
  fetchTenantUnitType,
  getTenantUnitLabel,
  normalizeTenantUnitType,
} from '@/lib/tenant-unit';
import { cn } from '@/lib/utils';

interface TenantUnitBadgeProps {
  className?: string;
  compact?: boolean;
}

export function TenantUnitBadge({ className, compact = false }: TenantUnitBadgeProps) {
  const { user } = useAuth();
  const [unitName, setUnitName] = useState<string>(user?.tenantName || '');
  const [unitType, setUnitType] = useState<TenantUnitType | null>(user?.tenantUnitType ?? null);

  useEffect(() => {
    setUnitName(user?.tenantName || '');
    setUnitType(user?.tenantUnitType ?? null);
  }, [user?.tenantName, user?.tenantUnitType]);

  useEffect(() => {
    if (!user?.tenantId || user.tenantId === 'default') return;
    let active = true;
    const tenantId = user.tenantId;

    fetchTenantUnitType(tenantId, user.tenantSlug).then(ut => {
      if (active && ut !== null) setUnitType(ut);
    });

    const channel = supabase
      .channel(`unit-badge-${tenantId}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'tenants', filter: `id=eq.${tenantId}` },
        (payload: any) => {
          if (payload.new?.name) setUnitName(payload.new.name);
          if (payload.new?.unit_type !== undefined) {
            setUnitType(normalizeTenantUnitType(payload.new.unit_type));
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'store_settings', filter: `tenant_id=eq.${tenantId}` },
        (payload: any) => {
          const ps = payload.new?.print_settings;
          if (ps && typeof ps === 'object' && 'unit_type' in ps) {
            setUnitType(normalizeTenantUnitType(ps.unit_type));
          }
        },
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [user?.tenantId, user?.tenantSlug]);

  if (!unitName) return null;

  const typeLabel = getTenantUnitLabel(unitType);

  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border max-w-full min-w-0',
        unitType === 'filial'
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
          : 'bg-primary/10 border-primary/25 text-foreground',
        compact ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs',
        className,
      )}
      title={`Unidade logada: ${unitName}${typeLabel ? ` (${typeLabel})` : ''}`}
    >
      <Building2
        className={cn(
          'shrink-0',
          unitType === 'filial' ? 'text-amber-600 dark:text-amber-400' : 'text-primary',
          compact ? 'h-3 w-3' : 'h-3.5 w-3.5',
        )}
      />
      <span className="font-semibold truncate">{unitName}</span>
      {typeLabel && (
        <span
          className={cn(
            'shrink-0 rounded-full px-1.5 py-0.25 text-[10px] font-bold uppercase tracking-wide',
            unitType === 'filial'
              ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
              : 'bg-primary text-primary-foreground',
          )}
        >
          {typeLabel}
        </span>
      )}
    </div>
  );
}
