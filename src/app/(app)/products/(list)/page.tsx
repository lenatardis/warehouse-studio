import { userCan } from '@/lib/auth';
import Link from 'next/link';
import { Package, SearchX } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { AddProductForm } from '../AddProductForm';
import { ProductItem } from '../ProductItem';
import { SearchControls } from '../SearchControl';

type Q = Record<string, string | string[] | undefined>;
const PAGE_SIZE = 10;

const SearchSchema = z.object({
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['createdAt', 'name', 'sku']).default('createdAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
});

export default async function Page({ searchParams }: { searchParams: Promise<Q> }) {
  const t = await getTranslations('Products');
  const sp = SearchSchema.parse(await searchParams);
  const q = sp.q ?? '';
  const { sort, dir, page } = sp;

  const where = q
    ? {
        OR: [
          { sku: { contains: q, mode: 'insensitive' as const } },
          { name: { contains: q, mode: 'insensitive' as const } },
        ],
      }
    : {};

  const editable = await userCan('catalog');
  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      orderBy: { [sort]: dir },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const qs = (p: number) => {
    const s = new URLSearchParams();
    if (q) s.set('q', q);
    if (sort !== 'createdAt') s.set('sort', sort);
    if (dir !== 'desc') s.set('dir', dir);
    s.set('page', String(p));
    return `/products?${s.toString()}`;
  };

  return (
    <div className="container space-y-6">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>

      <SearchControls />
      {editable && <AddProductForm />}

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
        <ul className="divide-y">
          {products.map((p) => (
            <ProductItem key={p.id} p={p} editable={editable} />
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
              className="flex h-9 items-center rounded-md border bg-background px-3 data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50"
            >
              <span>{t('prev')}</span>
            </Link>
            <Link
              href={page < totalPages ? qs(page + 1) : '#'}
              aria-disabled={page >= totalPages}
              data-disabled={page >= totalPages}
              tabIndex={page >= totalPages ? -1 : 0}
              className="flex h-9 items-center rounded-md border bg-background px-3 data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50"
            >
              <span>{t('next')}</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
