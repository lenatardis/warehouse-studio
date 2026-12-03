/**
 * Official exchange rates of the National Bank of Ukraine (public API, no key).
 * https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=USD&date=20261203&json
 */

export type NbuResult =
  { ok: true; rate: string; date: string } | { ok: false; error: 'NO_RATE' | 'UNAVAILABLE' };

/** The rate in an NBU response, or null if it has none (e.g. a future date). */
export function parseNbuResponse(body: unknown, currency: string): string | null {
  if (!Array.isArray(body)) return null;
  const row = body.find(
    (r): r is { cc: string; rate: number } =>
      typeof r === 'object' && r !== null && 'cc' in r && 'rate' in r && r.cc === currency,
  );
  if (!row || typeof row.rate !== 'number' || !(row.rate > 0)) return null;
  // At most 6 decimals, as the receipt stores them; no trailing zeros.
  return String(Number(row.rate.toFixed(6)));
}

/** UAH per 1 unit of `currency` on `date` (YYYY-MM-DD). */
export async function fetchNbuRate(currency: string, date: string): Promise<NbuResult> {
  const url = new URL('https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange');
  url.searchParams.set('valcode', currency);
  url.searchParams.set('date', date.replaceAll('-', ''));
  url.searchParams.set('json', '');
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      // A published rate never changes; an empty answer (not published yet) may.
      next: { revalidate: 3600 },
    });
    if (!res.ok) return { ok: false, error: 'UNAVAILABLE' };
    const rate = parseNbuResponse(await res.json(), currency);
    return rate ? { ok: true, rate, date } : { ok: false, error: 'NO_RATE' };
  } catch {
    return { ok: false, error: 'UNAVAILABLE' };
  }
}
