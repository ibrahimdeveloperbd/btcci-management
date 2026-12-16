import { describe, expect, it } from 'vitest';
import { coverageAfterPayment, isCurrentYearCovered, smsSegments, slugify } from './format';

const today = new Date('2026-12-16T10:00:00');
describe('membership validity', () => {
  it('new member paying one year is covered to 31 Dec this year', () => {
    expect(coverageAfterPayment(null, 1, today)).toEqual({ start: 2026, end: 2026, validUntil: '2026-12-31' });
  });
  it('multi-year advance payment extends from the next uncovered year', () => {
    expect(coverageAfterPayment('2026-12-31', 3, today).validUntil).toBe('2029-12-31');
  });
  it('lapsed member restarts from the current year', () => {
    expect(coverageAfterPayment('2023-12-31', 2, today)).toEqual({ start: 2026, end: 2027, validUntil: '2027-12-31' });
  });
  it('coverage check', () => {
    expect(isCurrentYearCovered('2026-12-31', today)).toBe(true);
    expect(isCurrentYearCovered('2025-12-31', today)).toBe(false);
    expect(isCurrentYearCovered(null, today)).toBe(false);
  });
});
describe('sms segments', () => {
  it('counts GSM and unicode segments', () => {
    expect(smsSegments('a'.repeat(160))).toBe(1);
    expect(smsSegments('a'.repeat(161))).toBe(2);
    expect(smsSegments('আ'.repeat(70))).toBe(1);
    expect(smsSegments('আ'.repeat(71))).toBe(2);
  });
});
describe('slugify', () => {
  it('makes url-safe slugs', () => expect(slugify(' BTCCI AGM 2026! ')).toBe('btcci-agm-2026'));
});
