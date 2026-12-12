import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { isOfflineFirstEnabled } from '@/lib/offline-feature';

export interface AttendantPermissions {
  manage_categories: boolean;
  manage_products: boolean;
  edit_prices: boolean;
  manage_stock: boolean;
  remove_order_items: boolean;
  cancel_orders: boolean;
  apply_discounts: boolean;
  manage_customers: boolean;
  manage_cash: boolean;
  // Cash register controls
  open_cash_register: boolean;
  close_cash_register: boolean;
  view_cash_register: boolean;
  // Reports & orders history
  view_reports: boolean;
  view_orders_history: boolean;
  // Salon & delivery ops
  manage_deliveries: boolean;
  manage_tables: boolean;
  use_counter: boolean;
  // Auxiliary registrations
  manage_coupons: boolean;
  manage_suppliers: boolean;
  manage_printers: boolean;
}

export const PERMISSION_KEYS: (keyof AttendantPermissions)[] = [
  'manage_categories','manage_products','edit_prices','manage_stock',
  'remove_order_items','cancel_orders','apply_discounts','manage_customers',
  'manage_cash','open_cash_register','close_cash_register','view_cash_register',
  'view_reports','view_orders_history','manage_deliveries','manage_tables','use_counter',
  'manage_coupons','manage_suppliers','manage_printers',
];

function buildDefaults(value: boolean): AttendantPermissions {
  return PERMISSION_KEYS.reduce((acc, k) => {
    acc[k] = value;
    return acc;
  }, {} as AttendantPermissions);
}

const allTrue: AttendantPermissions = buildDefaults(true);
const defaultPermissions: AttendantPermissions = buildDefaults(false);

function mapRow(data: any): AttendantPermissions {
  const out = { ...defaultPermissions };
  for (const k of PERMISSION_KEYS) {
    out[k] = Boolean(data?.[k]);
  }
  return out;
}

function permsCacheKey(tenantId: string, userId: string): string {
  return `izy_attendant_perms:${tenantId}:${userId}`;
}

function readCachedPermissions(tenantId?: string, userId?: string): AttendantPermissions | null {
  if (typeof window === 'undefined' || !tenantId || !userId) return null;
  try {
    const raw = localStorage.getItem(permsCacheKey(tenantId, userId));
    if (!raw) return null;
    return mapRow(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeCachedPermissions(tenantId?: string, userId?: string, perms?: AttendantPermissions) {
  if (typeof window === 'undefined' || !tenantId || !userId || !perms) return;
  try {
    localStorage.setItem(permsCacheKey(tenantId, userId), JSON.stringify(perms));
  } catch { }
}

export function useAttendantPermissions() {
  const { user, isAdmin } = useAuth();
  const offlineFirst = isOfflineFirstEnabled(user?.tenantSlug);
  const [permissions, setPermissions] = useState<AttendantPermissions>(() => {
    if (user && !isAdmin && isOfflineFirstEnabled(user.tenantSlug)) {
      return readCachedPermissions(user.tenantId, user.id) || defaultPermissions;
    }
    return defaultPermissions;
  });
  const [loading, setLoading] = useState(() => {
    if (user && !isAdmin && isOfflineFirstEnabled(user.tenantSlug)) {
      return !readCachedPermissions(user.tenantId, user.id);
    }
    return true;
  });

  useEffect(() => {
    if (!user) {
      setPermissions(defaultPermissions);
      setLoading(false);
      return;
    }

    if (isAdmin) {
      setPermissions(allTrue);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const cached = offlineFirst ? readCachedPermissions(user.tenantId, user.id) : null;
    if (cached) {
      setPermissions(cached);
      setLoading(false);
    }

    const fetchPermissions = async () => {
      if (offlineFirst && typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const { data, error } = await supabase
          .from('attendant_permissions')
          .select('*')
          .eq('user_id', user.id)
          .limit(1)
          .maybeSingle();

        if (!cancelled) {
          if (error) {
            if (!cached) setPermissions(defaultPermissions);
          } else {
            const mapped = data ? mapRow(data) : defaultPermissions;
            setPermissions(mapped);
            if (offlineFirst && data) {
              writeCachedPermissions(user.tenantId, user.id, mapped);
            }
          }
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          if (!cached) setPermissions(defaultPermissions);
          setLoading(false);
        }
      }
    };

    fetchPermissions();

    const channelName = `perms-${user.id}-${Date.now()}-${Math.random()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'attendant_permissions',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          if (cancelled) return;
          if (payload.eventType === 'DELETE') {
            setPermissions(defaultPermissions);
          } else {
            const mapped = mapRow(payload.new);
            setPermissions(mapped);
            if (offlineFirst) writeCachedPermissions(user.tenantId, user.id, mapped);
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [user?.id, user?.tenantId, isAdmin, offlineFirst]);

  return { permissions, loading };
}
