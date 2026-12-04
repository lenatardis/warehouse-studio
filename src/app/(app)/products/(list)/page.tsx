import { userCan } from '@/lib/auth';
import Link from 'next/link';
import { Package, SearchX } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { cn } from '@/lib/utils';
import { Category } from '@/generated/prisma/client';
import { AddProductForm } from '../AddProductForm';
import { Panel } from '@/components/Panel';
import { ProductItem } from '../ProductItem';
import { SearchControls } from '../SearchControl';

type Q = Record<string, string | string[] | undefined>;
const PAGE_SIZE = 10;

const SearchSchema = z.object({
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['createdAt', 'name', 'sku']).default('createdAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  cat: z.enum(Category).optional().catch(undefined),
});

export default async function Page({ searchParams }: { searchParams: Promise<Q> }) {
  const [t, tcat, locale] = await Promise.all([
    getTranslations('Products'),
    getTranslations('Category'),
    getLocale(),
  ]);
  const sp = SearchSchema.parse(await searchParams);
  const q = sp.q ?? '';
  const { sort, dir, page, cat } = sp;

  const where = {
    ...(cat ? { category: cat } : {}),
    ...(q
      ? {
          OR: [
            { sku: { contains: q, mode: 'insensitive' as const } },
            { name: { contains: q, mode: 'insensitive' as const } },
            { nameUk: { contains: q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };

  const editable = await userCan('catalog');
  const [total, products, counts] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      // Names sort in the language they're shown in.
      orderBy: { [sort === 'name' && locale === 'uk' ? 'nameUk' : sort]: dir },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        sku: true,
        name: true,
        nameUk: true,
        category: true,
        rx: true,
        storage: true,
      },
    }),
    prisma.product.groupBy({ by: ['category'], _count: { _all: true } }),
  ]);
  const countOf = new Map(counts.map((c) => [c.category, c._count._all]));
  const allCount = counts.reduce((s, c) => s + c._count._all, 0);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const qs = (p: number, category: Category | undefined = cat) => {
    const s = new URLSearchParams();
    if (q) s.set('q', q);
    if (category) s.set('cat', category);
    if (sort !== 'createdAt') s.set('sort', sort);
    if (dir !== 'desc') s.set('dir', dir);
    s.set('page', String(p));
    return `/products?${s.toString()}`;
  };

  return (
    <div className="container space-y-6">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>

      {editable && (
        <Panel title={t('addTitle')} description={t('addHint')} id="add-product">
          <AddProductForm />
        </Panel>
      )}

      <Panel title={t('catalogue')} id="catalogue" className="space-y-4">
        <SearchControls />
        <nav aria-label={t('categories')} className="flex flex-wrap gap-1.5">
          {[undefined, ...Object.values(Category)].map((c) => {
            const n = c ? (countOf.get(c) ?? 0) : allCount;
            if (c && n === 0) return null;
            return (
              <Link
                key={c ?? 'all'}
                href={qs(1, c)}
                aria-current={c === cat ? 'page' : undefined}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm',
                  c === cat
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'hover:bg-muted',
                )}
              >
                {c ? tcat(c) : t('allCategories')}
                <span className="text-xs tabular-nums opacity-70">{n}</span>
              </Link>
            );
          })}
        </nav>

        {products.length === 0 ? (
          q ? (
            <EmptyState
              icon={SearchX}
              title={t('emptySearch', { q })}
              action={{ href: '/products', label: t('clearSearch') }}
            />
          ) : (
            <EmptyState icon={Package} title={t('emptyNone')} text={t('emptyNoneText')} />
          )
        ) : (
          <ul className="-mx-3 divide-y">
            {products.map((p) => (
              <ProductItem
                key={p.id}
                p={p}
                label={localName(p, locale)}
                category={tcat(p.category)}
                editable={editable}
              />
            ))}
          </ul>
        )}

        {total > 0 && (
          <div className="flex items-center justify-between pt-2">
            <span className="text-sm text-muted-foreground">
              {t('pageInfo', { page, totalPages, total })}
            </span>
            <div className="flex gap-2">
              <Link
                href={page > 1 ? qs(page - 1) : '#'}
                aria-disabled={page <= 1}
                data-disabled={page <= 1}
                tabIndex={page <= 1 ? -1 : 0}
                className="flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50"
              >
                <span>{t('prev')}</span>
              </Link>
              <Link
                href={page < totalPages ? qs(page + 1) : '#'}
                aria-disabled={page >= totalPages}
                data-disabled={page >= totalPages}
                tabIndex={page >= totalPages ? -1 : 0}
                className="flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50"
              >
                <span>{t('next')}</span>
              </Link>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
