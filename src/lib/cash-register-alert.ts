export const CASH_REGISTER_OVERDUE_MS = 24 * 60 * 60 * 1000;

/** Returns how long a cash register has been open in milliseconds, or null when invalid. */
export function getCashRegisterOpenDurationMs(openedAt?: string | null, nowMs = Date.now()): number | null {
  if (!openedAt) return null;
  const parsed = Date.parse(openedAt);
  if (Number.isNaN(parsed)) return null;
  return Math.max(0, nowMs - parsed);
}

/** Returns true when a cash register has been open for 24 hours or longer. */
export function isCashRegisterOpenOver24Hours(openedAt?: string | null, nowMs = Date.now()): boolean {
  const duration = getCashRegisterOpenDurationMs(openedAt, nowMs);
  return duration !== null && duration >= CASH_REGISTER_OVERDUE_MS;
}

/** Formats an open cash register duration in a concise Brazilian Portuguese label. */
export function formatCashRegisterOpenDuration(openedAt?: string | null, nowMs = Date.now()): string {
  const duration = getCashRegisterOpenDurationMs(openedAt, nowMs);
  if (duration === null) return '';

  const totalMinutes = Math.floor(duration / 60_000);
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;

  if (totalHours >= 48) {
    const days = Math.floor(totalHours / 24);
    const remHours = totalHours % 24;
    return remHours > 0 ? `${days} dias e ${remHours}h` : `${days} dias`;
  }

  return remMinutes > 0 ? `${totalHours}h ${remMinutes}min` : `${totalHours}h`;
}
