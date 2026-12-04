/**
 * Catalogue data in the visitor's language. Products and warehouses keep an
 * English name and an optional Ukrainian one; the Ukrainian UI shows the
 * Ukrainian name when there is one.
 */

export const localName = (item: { name: string; nameUk?: string | null }, locale: string) =>
  (locale === 'uk' && item.nameUk) || item.name;

export const localCity = (item: { city: string; cityUk?: string | null }, locale: string) =>
  (locale === 'uk' && item.cityUk) || item.city;

/** Select both names in one go: `select: { ...NAMES }`. */
export const NAMES = { name: true, nameUk: true } as const;
