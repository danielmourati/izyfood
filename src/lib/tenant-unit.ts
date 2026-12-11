import { supabase } from '@/integrations/supabase/client';

export type TenantUnitType = 'matriz' | 'filial';

export function normalizeTenantUnitType(value: unknown): TenantUnitType | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === 'matriz') return 'matriz';
  if (v === 'filial') return 'filial';
  return null;
}

export function getTenantUnitLabel(unitType: TenantUnitType | null | undefined): string | null {
  if (unitType === 'matriz') return 'Matriz';
  if (unitType === 'filial') return 'Filial';
  return null;
}

export function loadLocalTenantUnitType(tenantId?: string, slug?: string): TenantUnitType | null {
  try {
    if (tenantId) {
      const v = localStorage.getItem(`izy_tenant_unit_type_${tenantId}`);
      const parsed = normalizeTenantUnitType(v);
      if (parsed) return parsed;
    }
    if (slug) {
      const v = localStorage.getItem(`izy_tenant_unit_type_${slug}`);
      const parsed = normalizeTenantUnitType(v);
      if (parsed) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveLocalTenantUnitType(tenantId: string, slug: string, unitType: TenantUnitType | null) {
  try {
    const keys = [
      tenantId ? `izy_tenant_unit_type_${tenantId}` : null,
      slug ? `izy_tenant_unit_type_${slug}` : null,
    ].filter(Boolean) as string[];

    for (const k of keys) {
      if (unitType) localStorage.setItem(k, unitType);
      else localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchTenantUnitType(tenantId?: string, slug?: string): Promise<TenantUnitType | null> {
  if (!tenantId) return loadLocalTenantUnitType(tenantId, slug);

  // 1. Try store_settings.print_settings.unit_type (always available on remote DB)
  try {
    const { data: st } = await supabase
      .from('store_settings')
      .select('print_settings')
      .eq('tenant_id', tenantId)
      .limit(1)
      .maybeSingle();

    const ps = st?.print_settings;
    if (ps && typeof ps === 'object' && !Array.isArray(ps)) {
      const fromSettings = normalizeTenantUnitType((ps as Record<string, unknown>).unit_type);
      if (fromSettings) {
        saveLocalTenantUnitType(tenantId, slug || '', fromSettings);
        return fromSettings;
      }
    }
  } catch {
    // ignore
  }

  // 2. Try tenants.unit_type column if migrated
  try {
    const { data: tRow, error } = await supabase
      .from('tenants')
      .select('*')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && tRow) {
      const fromTenant = normalizeTenantUnitType((tRow as Record<string, unknown>).unit_type);
      if (fromTenant) {
        saveLocalTenantUnitType(tenantId, slug || '', fromTenant);
        return fromTenant;
      }
    }
  } catch {
    // ignore
  }

  return loadLocalTenantUnitType(tenantId, slug);
}
