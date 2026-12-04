/**
 * Standard notes in both languages: the reasons the app offers for
 * adjustments, and the notes and comments in the demo data. A note is free
 * text stored as typed; when it's one of these phrases (in either language),
 * it's shown in the visitor's language. Anything else is shown as typed.
 */
const PHRASES: [en: string, uk: string][] = [
  ['Stocktake: found', 'Інвентаризація: надлишок'],
  ['Stocktake: short', 'Інвентаризація: нестача'],
  ['Miscount at receipt corrected', 'Виправлено помилку під час надходження'],
  ['Returned by pharmacy', 'Повернення з аптеки'],
  ['Damaged packaging', 'Пошкоджене пакування'],
  ['Broken in handling', 'Пошкоджено під час переміщення'],
  ['Expired: written off', 'Прострочено: списано'],
  ['Re-slotting', 'Переміщення між комірками'],
  ['Opening stock', 'Початковий залишок'],
  [
    'Posted twice by mistake - cancelled, see the original document.',
    'Проведено двічі помилково - скасовано, див. оригінальний документ.',
  ],
  ['Check the total against the paper invoice.', 'Звірте суму з паперовою накладною.'],
  ['Weekly restock of the branch', 'Щотижневе поповнення філії'],
];

const toUk = new Map(PHRASES.map(([en, uk]) => [en.toLowerCase(), uk]));
const toEn = new Map(PHRASES.map(([en, uk]) => [uk.toLowerCase(), en]));

/** A stored note in the visitor's language, when it's a standard phrase. */
export function localNote<T extends string | null | undefined>(
  note: T,
  locale: string,
): T | string {
  if (!note) return note;
  const key = note.trim().toLowerCase();
  return (locale === 'uk' ? toUk.get(key) : toEn.get(key)) ?? note;
}
