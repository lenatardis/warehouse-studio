import { describe, expect, it } from 'vitest';
import { colorFor, initials, newVisitorCookie, parseVisitorCookie } from '@/lib/visitors';

describe('demo visitors', () => {
  it('round-trips the cookie and rejects junk', () => {
    const cookie = newVisitorCookie();
    const parsed = parseVisitorCookie(cookie);
    expect(parsed?.id).toHaveLength(16);
    expect(cookie.endsWith(`.${parsed?.animal}`)).toBe(true);
    expect(parseVisitorCookie(undefined)).toBeNull();
    expect(parseVisitorCookie('abc.otter')).toBeNull(); // id too short
    expect(parseVisitorCookie('abcdefgh12.dragon')).toBeNull(); // not on the list
    expect(parseVisitorCookie('ABCDEFGH12.otter')).toBeNull();
  });

  it('gives a visitor a stable colour and readable initials', () => {
    expect(colorFor('abc')).toBe(colorFor('abc'));
    expect(initials('Warehouse admin')).toBe('WA');
    expect(initials('Otter')).toBe('O');
    expect(initials('  ')).toBe('?');
  });
});
