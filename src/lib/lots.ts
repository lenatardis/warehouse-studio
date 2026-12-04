/**
 * Lots (batches) and expiry dates.
 *
 * Expiry dates are calendar dates (stored as UTC midnight). "Today" is the
 * date in Kyiv, where the warehouse is, so a lot expiring today can still be
 * picked until local midnight, whatever the server's time zone.
 */
import { TIME_ZONE } from './dates';

/** A lot expiring within this many days is flagged "expiring soon". */
export const EXPIRING_SOON_DAYS = 90;

const DAY = 24 * 60 * 60 * 1000;

/** Today's date in the warehouse's time zone, as UTC midnight (comparable with @db.Date values). */
export function today(now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(now);
  return new Date(`${ymd}T00:00:00Z`);
}

/** `2027-03-31` → a Date at UTC midnight, or null if it isn't a real date. */
export function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

/** A @db.Date value → `2027-03-31`. */
export const isoDate = (date: Date) => date.toISOString().slice(0, 10);

export type ExpiryStatus = 'expired' | 'soon' | 'ok';

/** Expired after its expiry date; "soon" within EXPIRING_SOON_DAYS. */
export function expiryStatus(expiresAt: Date, now: Date = today()): ExpiryStatus {
  const days = Math.round((expiresAt.getTime() - now.getTime()) / DAY);
  if (days < 0) return 'expired';
  return days <= EXPIRING_SOON_DAYS ? 'soon' : 'ok';
}

/** Whole days from today until the expiry date (negative once expired). */
export const daysLeft = (expiresAt: Date, now: Date = today()) =>
  Math.round((expiresAt.getTime() - now.getTime()) / DAY);

/** Lot numbers as printed: letters, digits and - / . only, at most 30 characters. */
export function normalizeLotNumber(value: string): string | null {
  const lot = value.trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9\-/.]{0,29}$/.test(lot) ? lot : null;
}
