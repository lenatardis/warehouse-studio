/** The app's business time zone (the warehouse is in Ukraine). */
export const TIME_ZONE = 'Europe/Kyiv';

/**
 * The instant a calendar day starts in the given zone, e.g. "2026-09-14" →
 * 2026-09-13T21:00:00Z (summer, UTC+3) and "2026-12-03" → 2026-12-02T22:00:00Z
 * (winter, UTC+2).
 */
export function startOfDay(date: string, timeZone = TIME_ZONE): Date {
  // Guess with the offset at noon, then correct with the offset at the guess
  // itself: on the night clocks change, midnight and noon differ.
  const first = atOffset(date, offsetAt(new Date(`${date}T12:00:00Z`), timeZone));
  return atOffset(date, offsetAt(first, timeZone));
}

/** The zone's UTC offset at an instant, as "+03:00". */
function offsetAt(instant: Date, timeZone: string): string {
  const name =
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(instant)
      .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const match = /GMT([+-]\d{2}):(\d{2})/.exec(name);
  return match ? `${match[1]}:${match[2]}` : '+00:00';
}

const atOffset = (date: string, offset: string) => new Date(`${date}T00:00:00${offset}`);

/** The instant the next calendar day starts (an exclusive upper bound). */
export function endOfDay(date: string, timeZone = TIME_ZONE): Date {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return startOfDay(next.toISOString().slice(0, 10), timeZone);
}
