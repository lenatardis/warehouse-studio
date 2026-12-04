/**
 * What the labels' QR codes hold, and how a scan is read back.
 *
 * A label holds the full link to its page (https://…/cells/KYIV/A-01-02 or
 * https://…/lots/123), so any phone camera opens the right page by itself.
 * The in-app scanner, a typed code and a USB/Bluetooth scanner (which "types"
 * what it reads) all go through `parseScan`, which also accepts the short
 * forms people type: "KYIV A-01-02", "KYIV/A-01-02".
 */

export type ScanTarget =
  { kind: 'cell'; warehouse: string; code: string } | { kind: 'lot'; lotId: number };

const CELL = /^\/cells\/([A-Z]+)\/([A-Z]-\d{2}-\d{2})\/?$/;
const LOT = /^\/lots\/(\d+)\/?$/;
const SHORT_CELL = /^([A-Z]+)[\s/·:]+([A-Z]-\d{2}-\d{2})$/;

export const cellLink = (origin: string, warehouse: string, code: string) =>
  `${origin}/cells/${warehouse}/${code}`;
export const lotLink = (origin: string, lotId: number) => `${origin}/lots/${lotId}`;

/** A scanned or typed code → what it points at, or null if it isn't one of ours. */
export function parseScan(raw: string): ScanTarget | null {
  const text = raw.trim();
  if (!text) return null;
  let path = text;
  if (/^https?:\/\//i.test(text)) {
    try {
      path = new URL(text).pathname;
    } catch {
      return null;
    }
  }
  const upper = path.toUpperCase();
  const cell = CELL.exec(path) ?? CELL.exec(upper.replace('/CELLS/', '/cells/'));
  if (cell) return { kind: 'cell', warehouse: cell[1]!, code: cell[2]! };
  const lot = LOT.exec(path);
  if (lot) return { kind: 'lot', lotId: Number(lot[1]) };
  const short = SHORT_CELL.exec(upper);
  if (short) return { kind: 'cell', warehouse: short[1]!, code: short[2]! };
  return null;
}

/** The app path a scan opens. */
export const scanPath = (t: ScanTarget) =>
  t.kind === 'cell' ? `/cells/${t.warehouse}/${t.code}` : `/lots/${t.lotId}`;
