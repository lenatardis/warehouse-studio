/**
 * Checks against the State Register of Medicines. Pure and browser-safe: the
 * product page, the products list and the receipt editor all use them.
 */
import type { Dispensing } from './parse';

export type RegistrationState = 'valid' | 'ended' | 'terminated';

/** `today` and the dates are ISO yyyy-mm-dd strings (Kyiv calendar days). */
export function registrationState(
  entry: { validUntil: string | null; terminatedOn: string | null },
  today: string,
): RegistrationState {
  if (entry.terminatedOn && entry.terminatedOn < today) return 'terminated';
  if (entry.validUntil && entry.validUntil < today) return 'ended';
  return 'valid';
}

/**
 * Our catalogue's prescription flag against the register. MIXED (depends on
 * the pack) and UNKNOWN never count as a mismatch: a person has to look.
 */
export function rxMismatch(productRx: boolean, dispensing: Dispensing): boolean {
  if (dispensing === 'RX' || dispensing === 'HOSPITAL') return !productRx;
  if (dispensing === 'OTC') return productRx;
  return false;
}

/** The latest expiry a lot received on `received` can have: received + shelf life. */
export function latestExpiry(received: string, shelfLifeMonths: number): string {
  const [y, m, d] = received.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + shelfLifeMonths, 1));
  // Clamp the day (31 Jan + 1 month = 28/29 Feb).
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** A lot claiming to keep longer than the registered shelf life: likely a typo in the expiry. */
export function exceedsShelfLife(
  expires: string,
  received: string,
  shelfLifeMonths: number | null,
): boolean {
  return shelfLifeMonths !== null && expires > latestExpiry(received, shelfLifeMonths);
}

/**
 * What the register says about a product's Rx flag, from its linked variants:
 * true / false when every linked registration agrees, null when there is no
 * link, the answer depends on the pack, or the registrations disagree.
 */
export function registerRx(dispensings: Dispensing[]): boolean | null {
  if (dispensings.length === 0) return null;
  if (dispensings.every((d) => d === 'RX' || d === 'HOSPITAL')) return true;
  if (dispensings.every((d) => d === 'OTC')) return false;
  return null;
}

const FOLD: Record<string, string> = { є: 'е', ї: 'и', і: 'и', ґ: 'г' };
/**
 * Lower-case and fold the letters people mix up when typing Ukrainian names
 * (Нурофен / НУРОФЄН, і / и / ї), dropping apostrophes. The register search
 * applies the same folding in SQL (see REGISTER_FOLD_SQL).
 */
export const foldName = (s: string) =>
  s.toLowerCase().replace(/[єїіґʼ’'`]/g, (ch) => FOLD[ch] ?? '');
