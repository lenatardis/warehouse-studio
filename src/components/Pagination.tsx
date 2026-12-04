import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { pageItems } from '@/lib/pagination';
import { cn } from '@/lib/utils';

const ITEM =
  'inline-flex h-9 min-w-9 items-center justify-center rounded-md border px-2 text-sm tabular-nums transition-colors';
const IDLE =
  'border-input bg-secondary text-secondary-foreground hover:border-primary/40 hover:bg-hover hover:text-primary';
const OFF = 'pointer-events-none border-input bg-secondary text-secondary-foreground opacity-40';

/**
 * Numbered pagination, centred: ‹ 1 … 4 5 6 … 12 ›, with `info` (e.g.
 * "Page 5 / 12") underneath. Plain links, so every page has its own URL.
 */
export async function Pagination({
  page,
  totalPages,
  href,
  info,
}: {
  page: number;
  totalPages: number;
  href: (page: number) => string;
  info?: React.ReactNode;
}) {
  const t = await getTranslations('Pagination');
  const arrow = (to: number, label: string, icon: React.ReactNode) =>
    to < 1 || to > totalPages ? (
      <span aria-disabled className={cn(ITEM, OFF)}>
        {icon}
        <span className="sr-only">{label}</span>
      </span>
    ) : (
      <Link href={href(to)} rel={to < page ? 'prev' : 'next'} className={cn(ITEM, IDLE)}>
        {icon}
        <span className="sr-only">{label}</span>
      </Link>
    );

  return (
    <div className="flex flex-col items-center gap-2 pt-2">
      {totalPages > 1 && (
        <nav aria-label={t('label')}>
          <ul className="flex flex-wrap items-center gap-1">
            <li>{arrow(page - 1, t('prev'), <ChevronLeft aria-hidden className="size-4" />)}</li>
            {pageItems(page, totalPages).map((item, i) => (
              <li key={item === 'gap' ? `gap-${i}` : item}>
                {item === 'gap' ? (
                  <span aria-hidden className="inline-flex h-9 w-6 items-end justify-center pb-2">
                    …
                  </span>
                ) : item === page ? (
                  <span
                    aria-current="page"
                    aria-label={t('page', { page: item })}
                    className={cn(
                      ITEM,
                      'border-primary bg-primary font-semibold text-primary-foreground',
                    )}
                  >
                    {item}
                  </span>
                ) : (
                  <Link
                    href={href(item)}
                    aria-label={t('page', { page: item })}
                    className={cn(ITEM, IDLE)}
                  >
                    {item}
                  </Link>
                )}
              </li>
            ))}
            <li>{arrow(page + 1, t('next'), <ChevronRight aria-hidden className="size-4" />)}</li>
          </ul>
        </nav>
      )}
      {info && <span className="text-sm text-muted-foreground">{info}</span>}
    </div>
  );
}
