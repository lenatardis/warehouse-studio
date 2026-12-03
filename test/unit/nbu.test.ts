import { describe, expect, it } from 'vitest';
import { parseNbuResponse } from '@/lib/nbu';

describe('NBU rates', () => {
  it('reads the rate for the currency', () => {
    const body = [{ r030: 840, cc: 'USD', rate: 45.2138, exchangedate: '03.12.2026' }];
    expect(parseNbuResponse(body, 'USD')).toBe('45.2138');
  });

  it('keeps at most 6 decimals', () => {
    expect(parseNbuResponse([{ cc: 'EUR', rate: 47.12345678 }], 'EUR')).toBe('47.123457');
  });

  it('returns null when there is no rate (future date, other currency, bad data)', () => {
    expect(parseNbuResponse([], 'USD')).toBeNull();
    expect(parseNbuResponse([{ cc: 'EUR', rate: 47 }], 'USD')).toBeNull();
    expect(parseNbuResponse([{ cc: 'USD', rate: 0 }], 'USD')).toBeNull();
    expect(parseNbuResponse({ error: 'x' }, 'USD')).toBeNull();
  });
});
