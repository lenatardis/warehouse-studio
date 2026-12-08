import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { CircleAlert, Download, Info } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { localName } from '@/lib/localized';
import { REG_NUMBER, REGISTER_SOURCE } from '@/lib/register/parse';
import { loadInstruction } from '@/lib/register/instruction';
import { Block } from '@/components/Skeleton';

/**
 * The official instruction for use of one registration, shown inside the app.
 * The State Expert Centre publishes them as .mht files that browsers download
 * instead of showing; this page fetches one, cleans it and shows the text as
 * published. URL: /instructions/UA/6313/02/02.
 */
export default async function InstructionPage({ params }: { params: Promise<{ reg: string[] }> }) {
  const { reg } = await params;
  const regNumber = reg.map(decodeURIComponent).join('/');
  if (!REG_NUMBER.test(regNumber)) notFound();

  const entry = await prisma.registerEntry.findUnique({
    where: { regNumber },
    select: {
      regNumber: true,
      tradeName: true,
      instructionUrl: true,
      variants: {
        take: 1,
        orderBy: { id: 'asc' },
        select: { product: { select: { id: true, sku: true, name: true, nameUk: true } } },
      },
    },
  });
  if (!entry?.instructionUrl) notFound();

  const [t, tc, locale] = await Promise.all([
    getTranslations('Instruction'),
    getTranslations('Common'),
    getLocale(),
  ]);
  const product = entry.variants[0]?.product;

  return (
    <div className="container space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{t('kicker')}</p>
          <h1 className="text-2xl font-semibold">
            {entry.tradeName}
            <span className="ml-2 font-mono text-base font-normal text-muted-foreground">
              {entry.regNumber}
            </span>
          </h1>
        </div>
        {product && (
          <Link
            href={`/products/${product.id}`}
            className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
          >
            {tc('back')}
            <span className="ml-1.5 font-mono">{product.sku}</span>
            <span className="sr-only"> {localName(product, locale)}</span>
          </Link>
        )}
      </div>

      <p className="flex items-start gap-2 rounded-lg border border-primary/15 bg-primary/5 px-4 py-3 text-sm">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>
          {t.rich('notice', {
            link: (chunks) => (
              <a
                href={REGISTER_SOURCE.page}
                target="_blank"
                rel="noopener noreferrer"
                className="link"
              >
                {chunks}
              </a>
            ),
          })}
        </span>
      </p>

      <section aria-label={t('kicker')} className="panel">
        <Suspense fallback={<InstructionSkeleton label={t('loading')} />}>
          <InstructionBody url={entry.instructionUrl} />
        </Suspense>
      </section>
    </div>
  );
}

async function InstructionBody({ url }: { url: string }) {
  const [t, html] = await Promise.all([getTranslations('Instruction'), loadInstruction(url)]);
  const original = (
    <a href={url} className="inline-flex items-center gap-1.5 link">
      <Download aria-hidden className="size-4" />
      {t('original')}
    </a>
  );
  if (!html) {
    return (
      <div className="space-y-2 text-sm">
        <p className="flex items-start gap-1.5 text-amber-900">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t('failed')}
        </p>
        <p>
          {original} <span className="text-muted-foreground">{t('originalNote')}</span>
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {/* Cleaned on the server (sanitize-html): text, headings, lists, tables, embedded pictures only. */}
      <div lang="uk" className="instruction-text" dangerouslySetInnerHTML={{ __html: html }} />
      <p className="border-t pt-3 text-sm">
        {original} <span className="text-muted-foreground">{t('originalNote')}</span>
      </p>
    </div>
  );
}

function InstructionSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label}</span>
      <Block className="h-6 w-56" />
      {Array.from({ length: 8 }).map((_, i) => (
        <Block key={i} className={i % 3 === 2 ? 'h-4 w-2/3' : 'h-4 w-full'} />
      ))}
    </div>
  );
}
