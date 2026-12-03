/**
 * Demo visitors all share one account, so each browser gets its own animal
 * name ("Otter") and colour, to tell people apart in presence avatars, change
 * notes and the movement log. Safe in the browser.
 */

export const ANIMALS = [
  'otter',
  'falcon',
  'lynx',
  'heron',
  'badger',
  'fox',
  'owl',
  'beaver',
  'marten',
  'stork',
  'hedgehog',
  'bison',
  'crane',
  'wolf',
  'hare',
  'eagle',
] as const;
export type Animal = (typeof ANIMALS)[number];

export const isAnimal = (v: unknown): v is Animal =>
  typeof v === 'string' && (ANIMALS as readonly string[]).includes(v);

export const DEMO_VISITOR_COOKIE = 'demo-visitor';

/** Cookie value "<random id>.<animal>" → its parts, or null if malformed. */
export function parseVisitorCookie(value: string | undefined) {
  const [id, animal] = (value ?? '').split('.');
  return id && /^[a-z0-9]{8,32}$/.test(id) && isAnimal(animal) ? { id, animal } : null;
}

export function newVisitorCookie(random: () => number = Math.random) {
  const id = Array.from({ length: 16 }, () => Math.floor(random() * 36).toString(36)).join('');
  const animal = ANIMALS[Math.floor(random() * ANIMALS.length)]!;
  return `${id}.${animal}`;
}

/** Avatar colours: distinct hues, each readable with white initials. */
const COLORS = [
  '#0f766e',
  '#b45309',
  '#7c3aed',
  '#be123c',
  '#1d4ed8',
  '#4d7c0f',
  '#a21caf',
  '#0e7490',
] as const;

/** The same visitor always gets the same colour. */
export function colorFor(visitorId: string) {
  let h = 0;
  for (const ch of visitorId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length]!;
}

/** "Warehouse admin" → "WA", "Otter" → "O". */
export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?'
  );
}
