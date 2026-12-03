/**
 * Exact money arithmetic with integers (BigInt), usable on the server and in
 * the browser. Floats never touch an amount: 0.1 + 0.2 must be 0.30.
 *
 * - Unit prices have up to 4 decimals (cheap parts cost fractions of a cent).
 * - Amounts (line totals, document totals) are whole cents.
 * - Exchange rates have up to 6 decimals.
 */

/** Anything a decimal can come from: a string, a number, or Prisma's Decimal. */
export type DecimalLike = string | number | { toString(): string };

const DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

/** Parse into an integer of 10^-scale units, e.g. ("12.5", 4) → 125000n. */
export function toUnits(value: DecimalLike, scale: number): bigint {
  const text = String(value).trim();
  const match = DECIMAL.exec(text);
  if (!match) throw new Error(`Not a decimal number: "${text}"`);
  const [, minus, whole, fraction = ''] = match;
  if (fraction.length > scale) throw new Error(`More than ${scale} decimals: "${text}"`);
  const units = BigInt(whole! + fraction.padEnd(scale, '0'));
  return minus ? -units : units;
}

/** Whether `value` is a non-negative decimal with at most `scale` decimals. */
export function isDecimal(value: string, scale: number): boolean {
  const match = DECIMAL.exec(value.trim());
  return !!match && !match[1] && (match[3] ?? '').length <= scale;
}

/** Divide and round half away from zero, as invoices do. */
function divRound(n: bigint, d: bigint): bigint {
  const q = n / d;
  const r = n % d;
  if (r * 2n >= d) return q + 1n;
  if (r * 2n <= -d) return q - 1n;
  return q;
}

/** A line's amount as printed on a document: qty × unit price, rounded to cents. */
export const lineTotalCents = (qty: number, unitPrice: DecimalLike) =>
  divRound(toUnits(unitPrice, 4) * BigInt(qty), 100n);

export const sumLinesCents = (lines: { qty: number; unitPrice: DecimalLike }[]) =>
  lines.reduce((sum, l) => sum + lineTotalCents(l.qty, l.unitPrice), 0n);

/** An amount (≤ 2 decimals) in cents. */
export const toCents = (amount: DecimalLike) => toUnits(amount, 2);

/** Cents in the base currency (UAH), from document-currency cents and a rate. */
export const toBaseCents = (cents: bigint, exchangeRate: DecimalLike) =>
  divRound(cents * toUnits(exchangeRate, 6), 1_000_000n);

/** 123456n → "1234.56" (plain, for storing and comparing). */
export function centsToString(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

/** Cents as a number, only for display formatting (exact up to ±90 trillion). */
export const centsToNumber = (cents: bigint) => Number(cents) / 100;
