import { describe, expect, it } from 'vitest';
import {
  CASH_REGISTER_OVERDUE_MS,
  formatCashRegisterOpenDuration,
  getCashRegisterOpenDurationMs,
  isCashRegisterOpenOver24Hours,
} from '@/lib/cash-register-alert';

describe('cash-register-alert helpers', () => {
  const baseNow = Date.parse('2026-12-15T12:00:00.000Z');

  it('detects whether a register has been open for 24h or more', () => {
    expect(isCashRegisterOpenOver24Hours(null, baseNow)).toBe(false);
    expect(isCashRegisterOpenOver24Hours(undefined, baseNow)).toBe(false);
    expect(isCashRegisterOpenOver24Hours('invalid-date', baseNow)).toBe(false);

    const open23h59m = new Date(baseNow - (CASH_REGISTER_OVERDUE_MS - 60_000)).toISOString();
    expect(isCashRegisterOpenOver24Hours(open23h59m, baseNow)).toBe(false);

    const openExactly24h = new Date(baseNow - CASH_REGISTER_OVERDUE_MS).toISOString();
    expect(isCashRegisterOpenOver24Hours(openExactly24h, baseNow)).toBe(true);

    const open25h = new Date(baseNow - 25 * 60 * 60 * 1000).toISOString();
    expect(isCashRegisterOpenOver24Hours(open25h, baseNow)).toBe(true);
    expect(getCashRegisterOpenDurationMs(open25h, baseNow)).toBe(25 * 60 * 60 * 1000);
  });

  it('formats elapsed open time concisely in Portuguese', () => {
    const open24h = new Date(baseNow - 24 * 60 * 60 * 1000).toISOString();
    expect(formatCashRegisterOpenDuration(open24h, baseNow)).toBe('24h');

    const open25h30m = new Date(baseNow - (25 * 60 + 30) * 60 * 1000).toISOString();
    expect(formatCashRegisterOpenDuration(open25h30m, baseNow)).toBe('25h 30min');

    const open52h = new Date(baseNow - 52 * 60 * 60 * 1000).toISOString();
    expect(formatCashRegisterOpenDuration(open52h, baseNow)).toBe('2 dias e 4h');

    const open48h = new Date(baseNow - 48 * 60 * 60 * 1000).toISOString();
    expect(formatCashRegisterOpenDuration(open48h, baseNow)).toBe('2 dias');

    expect(formatCashRegisterOpenDuration(null, baseNow)).toBe('');
  });
});
