import { describe, it, expect, beforeEach } from 'vitest';
import {
  normalizeTenantUnitType,
  getTenantUnitLabel,
  saveLocalTenantUnitType,
  loadLocalTenantUnitType,
} from '@/lib/tenant-unit';

describe('tenant-unit helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('normalizes valid matriz/filial values and rejects invalid ones', () => {
    expect(normalizeTenantUnitType('matriz')).toBe('matriz');
    expect(normalizeTenantUnitType('  MATRIZ ')).toBe('matriz');
    expect(normalizeTenantUnitType('Filial')).toBe('filial');
    expect(normalizeTenantUnitType('outra')).toBeNull();
    expect(normalizeTenantUnitType('')).toBeNull();
    expect(normalizeTenantUnitType(null)).toBeNull();
  });

  it('formats unit labels correctly', () => {
    expect(getTenantUnitLabel('matriz')).toBe('Matriz');
    expect(getTenantUnitLabel('filial')).toBe('Filial');
    expect(getTenantUnitLabel(null)).toBeNull();
    expect(getTenantUnitLabel(undefined)).toBeNull();
  });

  it('persists and clears local unit type by tenantId and slug', () => {
    saveLocalTenantUnitType('t-1', 'pastelao-sousa-filial', 'filial');
    expect(loadLocalTenantUnitType('t-1')).toBe('filial');
    expect(loadLocalTenantUnitType(undefined, 'pastelao-sousa-filial')).toBe('filial');

    saveLocalTenantUnitType('t-1', 'pastelao-sousa-filial', null);
    expect(loadLocalTenantUnitType('t-1', 'pastelao-sousa-filial')).toBeNull();
  });
});
