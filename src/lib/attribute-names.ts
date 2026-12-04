/**
 * Variant attribute names and values in both UI languages. Attributes are
 * stored in one canonical (English) spelling, `{ strength: "500 mg" }`, so a
 * variant reads the same whatever language it was entered in; the Ukrainian
 * UI shows them through these dictionaries, and anything they don't know is
 * shown as typed. Pure: used by the server and the variant editor alike.
 */

/** Attributes the editor offers, in the order a pharmacist reads a variant. */
export const KNOWN_KEYS = [
  'strength',
  'dose',
  'form',
  'volume',
  'weight',
  'size',
  'pack',
  'gauge',
  'tip',
  'cuff',
  'format',
  'sample',
  'coating',
] as const;

/**
 * Reading order: strength, then form, then pack size. The database (jsonb)
 * keeps keys sorted alphabetically, so without this "500 mg tablets ×20"
 * would read "form · pack · strength".
 */
const KEY_ORDER = ['strength', 'dose', 'form', 'volume', 'weight', 'size', 'pack'];
const rank = (key: string) => {
  const i = KEY_ORDER.indexOf(key);
  return i < 0 ? KEY_ORDER.length : i;
};
export const ordered = (attributes: object) =>
  Object.entries(attributes).sort(([a], [b]) => rank(a) - rank(b));

const UK_KEYS: Record<string, string> = {
  strength: 'дозування',
  dose: 'доза',
  form: 'форма',
  volume: "об'єм",
  weight: 'маса',
  size: 'розмір',
  pack: 'упаковка',
  gauge: 'калібр',
  tip: 'наконечник',
  cuff: 'манжета',
  format: 'формат',
  sample: 'зразок',
  coating: 'оболонка',
};

/** Dosage forms and other common values. */
export const UK_VALUES: Record<string, string> = {
  tablets: 'таблетки',
  'coated tablets': 'таблетки, вкриті оболонкою',
  'enteric tablets': 'кишковорозчинні таблетки',
  'effervescent tablets': 'шипучі таблетки',
  'sublingual tablets': 'сублінгвальні таблетки',
  capsules: 'капсули',
  syrup: 'сироп',
  'suspension for children': 'суспензія для дітей',
  'oral drops': 'краплі оральні',
  sachets: 'саше',
  'oral paste': 'паста оральна',
  gel: 'гель',
  'pre-filled pens': 'шприц-ручки',
  'pre-filled syringe': 'попередньо заповнений шприц',
  suppositories: 'супозиторії',
  lyophilisate: 'ліофілізат',
  rigid: 'жорсткий',
  flexible: 'гнучкий',
  strip: 'тест-смужка',
  midstream: 'струминний',
  'nasal swab': 'мазок з носа',
  film: 'плівкова',
};

/** Dosage forms, offered as suggestions for the "form" attribute. */
export const FORM_VALUES = [
  'tablets',
  'coated tablets',
  'enteric tablets',
  'effervescent tablets',
  'sublingual tablets',
  'capsules',
  'syrup',
  'suspension for children',
  'oral drops',
  'sachets',
  'oral paste',
  'gel',
  'pre-filled pens',
  'pre-filled syringe',
  'suppositories',
  'lyophilisate',
];

/** Units inside values, English ↔ Ukrainian: "500 mg" ↔ "500 мг". */
const UNITS: [en: string, uk: string][] = [
  ['U/ml', 'ОД/мл'],
  ['mcg', 'мкг'],
  ['mg', 'мг'],
  ['ml', 'мл'],
  ['IU', 'МО'],
  ['units', 'ОД'],
  ['vials', 'флаконів'],
  ['cm', 'см'],
  ['m', 'м'],
  ['g', 'г'],
];
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
// A unit is a whole word: not part of a longer word in either alphabet.
const word = (unit: string) => new RegExp(`(?<!\\p{L})${escape(unit)}(?!\\p{L})`, 'gu');
const TO_UK = UNITS.map(([en, uk]) => [word(en), uk] as const);
const TO_EN = UNITS.map(([en, uk]) => [word(uk), en] as const);

const VALUES_FROM_UK = new Map(Object.entries(UK_VALUES).map(([en, uk]) => [uk, en]));
const KEYS_FROM_UK = new Map(Object.entries(UK_KEYS).map(([en, uk]) => [uk, en]));

/** "pack" → "упаковка" in Ukrainian; unknown keys as typed ("max_current" → "max current"). */
export function attributeLabel(key: string, locale: string): string {
  const k = key.replace(/\s+/g, '_').toLowerCase();
  return (locale === 'uk' ? UK_KEYS[k] : undefined) ?? key.replace(/_/g, ' ');
}

/** A stored value in the visitor's language: "500 mg" → "500 мг", "tablets" → "таблетки". */
export function localValue(value: string, locale: string): string {
  if (locale !== 'uk') return value;
  return UK_VALUES[value] ?? TO_UK.reduce((v, [re, uk]) => v.replace(re, uk), value);
}

/** A typed attribute name → its stored key: "Дозування" → "strength", "Max current" → "max_current". */
export function canonicalKey(typed: string): string {
  const k = typed.trim().replace(/\s+/g, ' ').toLowerCase();
  return KEYS_FROM_UK.get(k) ?? k.replace(/ /g, '_');
}

/** A typed value → its stored spelling: "500 мг" → "500 mg", "таблетки" → "tablets". */
export function canonicalValue(typed: string): string {
  return (
    VALUES_FROM_UK.get(typed.toLowerCase()) ??
    TO_EN.reduce((v, [re, en]) => v.replace(re, en), typed)
  );
}
