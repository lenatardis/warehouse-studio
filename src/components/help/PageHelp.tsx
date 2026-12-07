import { cookies } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { HelpPanel } from './HelpPanel';
import { HELP_COOKIE } from './cookie';

/** Pages with a "How this page works" panel, and the pages each one links to. */
const PAGES = {
  dashboard: ['cells', 'receipts', 'movements'],
  cells: ['receipts', 'transfers'],
  cell: ['cells', 'movements'],
  products: ['receipts', 'cells'],
  product: ['products', 'movements'],
  receipts: ['suppliers', 'movements'],
  receipt: ['receipts', 'cells'],
  movements: ['receipts', 'transfers'],
  transfers: ['cells', 'movements'],
  transfer: ['transfers', 'cells'],
  suppliers: ['receipts'],
  lot: ['movements', 'products'],
} as const;

type Target = (typeof PAGES)[keyof typeof PAGES][number];
const HREF: Record<Target, string> = {
  cells: '/cells',
  receipts: '/receipts',
  movements: '/movements',
  transfers: '/transfers',
  products: '/products',
  suppliers: '/suppliers',
};

export type HelpPage = keyof typeof PAGES;

export async function PageHelp({ page }: { page: HelpPage }) {
  const [t, tn, jar] = await Promise.all([
    getTranslations('Help'),
    getTranslations('Nav'),
    cookies(),
  ]);
  return (
    <HelpPanel
      title={t('title')}
      intro={t(`${page}.intro`)}
      steps={t.raw(`${page}.steps`) as string[]}
      links={PAGES[page].map((p) => ({ href: HREF[p], label: tn(p) }))}
      linksLabel={t('related')}
      defaultOpen={jar.get(HELP_COOKIE)?.value === 'open'}
    />
  );
}
