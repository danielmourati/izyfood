import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { isNetworkLikeError } from '@/lib/sync-outbox';

interface AuditLogParams {
  userId?: string;
  userName?: string;
  action: string;
  entityType: string;
  entityId?: string;
  details?: Record<string, unknown>;
}

let offlineAuditEnqueuer: ((params: AuditLogParams) => void) | null = null;

export function setOfflineAuditEnqueuer(fn: ((params: AuditLogParams) => void) | null) {
  offlineAuditEnqueuer = fn;
}

export async function logAudit({ userId, userName, action, entityType, entityId, details }: AuditLogParams) {
  const params: AuditLogParams = { userId, userName, action, entityType, entityId, details };
  if (typeof navigator !== 'undefined' && navigator.onLine === false && offlineAuditEnqueuer) {
    offlineAuditEnqueuer(params);
    return;
  }
  try {
    const { error } = await supabase.rpc('log_audit_event', {
      p_action: action,
      p_entity_type: entityType,
      p_entity_id: entityId || null,
      p_details: (details || {}) as unknown as Json,
    });
    if (error && offlineAuditEnqueuer && isNetworkLikeError(error)) {
      offlineAuditEnqueuer(params);
    }
  } catch (e) {
    if (offlineAuditEnqueuer && isNetworkLikeError(e)) {
      offlineAuditEnqueuer(params);
      return;
    }
    console.error('Audit log error:', e);
  }
}
