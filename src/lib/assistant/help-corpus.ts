/**
 * The texts the assistant can search by meaning: the "How this page works"
 * panels, the info tips and the explanations in the confirm dialogs, in both
 * languages, straight from messages/*.json (so they never drift from the UI).
 * Pure: no database, no network.
 */
import en from '../../../messages/en.json';
import uk from '../../../messages/uk.json';
import { EXPIRING_SOON_DAYS } from '@/lib/lots';
import { can, type Permission } from '@/lib/permissions';

export type HelpPassage = {
  /** "<locale>:<source>", stable across edits of the text. */
  id: string;
  locale: 'en' | 'uk';
  title: string;
  text: string;
  href: string | null;
};

type Messages = typeof en;

type HelpPage = Exclude<keyof Messages['Help'], 'title' | 'related'>;

/** Each help panel's page: a title per language and where it lives (detail pages point at their list). */
const PAGES: Record<HelpPage, { en: string; uk: string; href: string | null }> = {
  dashboard: { en: 'Dashboard', uk: 'Огляд', href: '/' },
  cells: { en: 'Cell map', uk: 'Карта комірок', href: '/cells' },
  cell: { en: 'A cell page', uk: 'Сторінка комірки', href: '/cells' },
  products: { en: 'Products', uk: 'Товари', href: '/products' },
  product: { en: 'A product page', uk: 'Сторінка товару', href: '/products' },
  receipts: { en: 'Receipts', uk: 'Надходження', href: '/receipts' },
  receipt: { en: 'A receipt document', uk: 'Документ надходження', href: '/receipts/new' },
  movements: { en: 'Movements', uk: 'Рухи', href: '/movements' },
  transfers: { en: 'Transfers', uk: 'Переміщення', href: '/transfers' },
  transfer: { en: 'A transfer document', uk: 'Документ переміщення', href: '/transfers' },
  suppliers: { en: 'Suppliers', uk: 'Постачальники', href: '/suppliers' },
  lot: { en: 'A lot page', uk: 'Сторінка серії', href: null },
};

/**
 * Tips: a title per language and the page they sit on. The register tip is left
 * out on purpose: the assistant doesn't deal with medicine information.
 */
const TIPS: Record<
  Exclude<keyof Messages['Tips'], 'register'>,
  { en: string; uk: string; href: string | null }
> = {
  fill: { en: 'Average cell fill', uk: 'Середня заповненість комірок', href: '/' },
  inTransit: { en: 'Stock in transit', uk: 'Товар у дорозі', href: '/transfers' },
  owed: { en: 'Owed to suppliers', uk: 'Борг постачальникам', href: '/suppliers' },
  expired: { en: 'Expired stock', uk: 'Прострочений товар', href: '/' },
  lowStock: { en: 'Low stock', uk: 'Малий залишок', href: '/' },
  legend: { en: 'Cell fill colours', uk: 'Кольори заповненості комірок', href: '/cells' },
  fefo: {
    en: 'Which lot to pick first (FEFO)',
    uk: 'Яку серію відбирати першою (FEFO)',
    href: '/cells',
  },
  moveTo: {
    en: 'Moving stock to another cell',
    uk: 'Переміщення товару в іншу комірку',
    href: '/cells',
  },
  rate: {
    en: 'Exchange rate on a receipt',
    uk: 'Курс валюти в надходженні',
    href: '/receipts/new',
  },
  docTotal: {
    en: 'Document total on a receipt',
    uk: 'Сума документа в надходженні',
    href: '/receipts/new',
  },
  cell: {
    en: 'Choosing a cell on a receipt line',
    uk: 'Вибір комірки в рядку надходження',
    href: '/receipts/new',
  },
  lot: {
    en: 'Lot number and expiry date on a receipt',
    uk: 'Серія і термін придатності в надходженні',
    href: '/receipts/new',
  },
  payments: { en: 'Payments to suppliers', uk: 'Оплати постачальникам', href: '/receipts' },
  lotSearch: {
    en: 'Tracing a lot (recall)',
    uk: 'Відстеження серії (відкликання)',
    href: '/movements',
  },
  lotExpiry: { en: 'Lot expiry status', uk: 'Статус терміну придатності серії', href: null },
  variants: { en: 'Product variants', uk: 'Варіанти товару', href: '/products' },
  roles: { en: 'Roles: storekeeper and accountant', uk: 'Ролі: комірник і бухгалтер', href: null },
};

/** Fill the few placeholders the texts use; plural forms aren't needed here. */
const fill = (text: string) =>
  text
    .replace(/\{min\}/g, '20')
    .replace(/\{days\}/g, String(EXPIRING_SOON_DAYS))
    .replace(/\{currency\}/g, 'EUR');

function passages(locale: 'en' | 'uk', m: Messages): HelpPassage[] {
  const out: HelpPassage[] = [];
  const add = (source: string, title: string, text: string, href: string | null) =>
    out.push({ id: `${locale}:${source}`, locale, title, text: fill(text).trim(), href });

  for (const [page, meta] of Object.entries(PAGES)) {
    const h = m.Help[page as HelpPage];
    add(
      `help.${page}`,
      `${m.Help.title}: ${meta[locale]}`,
      [h.intro, ...h.steps.map((step, i) => `${i + 1}. ${step}`)].join('\n'),
      meta.href,
    );
  }
  for (const [key, meta] of Object.entries(TIPS)) {
    add(`tip.${key}`, meta[locale], m.Tips[key as keyof typeof TIPS], meta.href);
  }

  const post = m.Receipt.postDialog;
  add(
    'dialog.postReceipt',
    locale === 'uk' ? 'Що відбувається, коли проводять надходження' : 'What posting a receipt does',
    [post.stock, post.lots, post.readOnly, post.correct, post.payable].join('\n'),
    '/receipts',
  );
  const cancel = m.Receipt.cancelDialog;
  add(
    'dialog.cancelReceipt',
    locale === 'uk' ? 'Скасування проведеного надходження' : 'Cancelling a posted receipt',
    [cancel.stock, cancel.picked, cancel.payments, cancel.kept].join('\n'),
    '/receipts',
  );
  const ship = m.Transfers.shipDialog;
  add(
    'dialog.shipTransfer',
    locale === 'uk' ? 'Відвантаження переміщення' : 'Shipping a transfer',
    [
      ship.leave,
      ship.transit,
      ship.receive.replace(/\{to\}/g, locale === 'uk' ? 'складі призначення' : 'the destination'),
      ship.readOnly,
    ].join('\n'),
    '/transfers',
  );
  add(
    'transfers.hints',
    locale === 'uk' ? 'Рядки переміщення й отримання' : 'Transfer lines and receiving',
    [m.Transfers.linesHint, m.Transfers.receiveHint].join('\n'),
    '/transfers',
  );
  add(
    'receipt.readOnly',
    locale === 'uk' ? 'Виправлення проведеного надходження' : 'Correcting a posted receipt',
    m.Receipt.readOnly,
    '/receipts',
  );
  add(
    'rules.roles',
    locale === 'uk'
      ? 'Ролі: що може комірник, бухгалтер і адміністратор'
      : 'Roles: what a storekeeper, an accountant and the admin can do',
    rolesText(locale),
    null,
  );
  // The same rules by action, one short passage each, for "who can…?" questions.
  for (const p of Object.keys(ACTIONS) as Permission[]) {
    const people = (Object.keys(ROLE_NAMES) as (keyof typeof ROLE_NAMES)[])
      .filter((role) => can(role, p))
      .map((role) => ROLE_NAMES[role][locale]);
    const text =
      locale === 'uk'
        ? `${ACTIONS[p].uk[0]!.toUpperCase()}${ACTIONS[p].uk.slice(1)} може ${people.join(' і ').toLowerCase()} (і адміністратор). Інші ролі цього не можуть, але бачать результат.`
        : `${people.join(' and ')} (and the admin) can ${ACTIONS[p].en}. Other roles can't, but they can see the result.`;
    add(
      `rules.who.${p}`,
      locale === 'uk' ? `Хто може ${ACTIONS[p].uk}` : `Who can ${ACTIONS[p].en}`,
      text,
      null,
    );
  }
  add(
    'rules.stockRefusals',
    locale === 'uk'
      ? 'Чому не вдається відібрати, перемістити або скоригувати товар'
      : 'Why picking, moving or adjusting stock is refused',
    STOCK_RULES[locale],
    '/cells',
  );
  return out;
}

/** What each permission lets a person do, in plain words. */
const ACTIONS: Record<Permission, { en: string; uk: string }> = {
  stock: {
    en: 'pick, move and adjust stock in cells, and create, ship and receive transfers between warehouses',
    uk: 'відбирати, переміщувати й коригувати товар у комірках, створювати, відвантажувати й отримувати переміщення між складами',
  },
  receipts: {
    en: 'create receipts (also with "Add goods" on a cell page), import lines from CSV and post receipts',
    uk: 'створювати надходження (також кнопкою «Додати товар» на сторінці комірки), імпортувати рядки з CSV і проводити надходження',
  },
  catalog: {
    en: 'add, edit and delete products and their variants',
    uk: 'додавати, змінювати й видаляти товари та їхні варіанти',
  },
  payments: {
    en: 'record and remove payments to suppliers on posted receipts',
    uk: 'вносити й видаляти оплати постачальникам у проведених надходженнях',
  },
  cancelReceipt: { en: 'cancel posted receipts', uk: 'скасовувати проведені надходження' },
  suppliers: { en: 'add and edit suppliers', uk: 'додавати й змінювати постачальників' },
};

const ROLE_NAMES = {
  STOREKEEPER: { en: 'A storekeeper', uk: 'Комірник' },
  ACCOUNTANT: { en: 'An accountant', uk: 'Бухгалтер' },
} as const;

/** Built from the same rules the server enforces (src/lib/permissions.ts), so it can't drift. */
function rolesText(locale: 'en' | 'uk') {
  const all = Object.keys(ACTIONS) as Permission[];
  const lines = (Object.keys(ROLE_NAMES) as (keyof typeof ROLE_NAMES)[]).map((role) => {
    const yes = all.filter((p) => can(role, p)).map((p) => ACTIONS[p][locale]);
    const no = all.filter((p) => !can(role, p)).map((p) => ACTIONS[p][locale]);
    const name = ROLE_NAMES[role][locale];
    return locale === 'uk'
      ? `${name} може: ${yes.join('; ')}. ${name} не може: ${no.join('; ')}.`
      : `${name} can: ${yes.join('; ')}. ${name} cannot: ${no.join('; ')}.`;
  });
  const admin = all.every((p) => can('ADMIN', p));
  return [
    ...lines,
    locale === 'uk'
      ? `${admin ? 'Адміністратор (власник) може все.' : ''} Переглядати все, друкувати етикетки, сканувати коди й питати асистента можуть усі ролі. У демо роль перемикають у «Переглянути як» на бічній панелі.`
      : `${admin ? 'The admin (the owner) can do everything.' : ''} Every role can view everything, print labels, scan codes and ask the assistant. In the demo, switch roles with "View as" in the sidebar.`,
  ].join('\n');
}

/** The rules behind the stock operations' refusals (src/lib/stock.ts), in plain words. */
const STOCK_RULES = {
  en: [
    'A pick is refused when a lot of the same variant that expires earlier is still in stock in this warehouse: pick that lot first (FEFO, first expired, first out). The message names the lot and its cell.',
    'An expired lot cannot be picked at all: move it to quarantine or write it off with an adjustment.',
    'You cannot pick or move more than the cell holds for that lot.',
    'A move is refused if the target cell has no room left, or if its storage condition differs: cold-chain (2-8 °C) products only go into fridge cells, room-temperature products only into room cells.',
    'A move cannot go to a cell in another warehouse: between warehouses, stock travels on a transfer.',
    'An adjustment needs a reason, and only storekeepers and the admin can change stock; accountants can only view it.',
  ].join('\n'),
  uk: [
    'Відбір відхиляється, якщо на цьому складі ще є серія того самого варіанта з ранішим терміном придатності: спершу відберіть її (FEFO - першим спливає, першим виходить). Повідомлення називає цю серію і її комірку.',
    'Прострочену серію відібрати не можна взагалі: перемістіть її в карантин або спишіть коригуванням.',
    'Не можна відібрати чи перемістити більше, ніж є в комірці цієї серії.',
    'Переміщення відхиляється, якщо в цільовій комірці немає місця або інші умови зберігання: товари холодового ланцюга (2-8 °C) - лише в холодильні комірки, товари кімнатної температури - лише в звичайні.',
    'Перемістити в комірку іншого складу не можна: між складами товар їде за документом переміщення.',
    'Коригування потребує причини, а змінювати залишки можуть лише комірники й адміністратор; бухгалтер їх лише переглядає.',
  ].join('\n'),
};

/** Every passage, both languages. */
export const helpCorpus = (): HelpPassage[] => [
  ...passages('en', en),
  ...passages('uk', uk as Messages),
];

/** Cosine similarity; the vectors come normalized, so this is a dot product with a guard. */
export function similarity(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
