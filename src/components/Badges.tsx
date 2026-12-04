import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { CircleAlert, Clock, Snowflake } from 'lucide-react';
import type { Storage } from '@/generated/prisma/client';
import { daysLeft, expiryStatus } from '@/lib/lots';
import { cn } from '@/lib/utils';

const BADGE =
  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] leading-none font-semibold whitespace-nowrap';

/** Cold chain (2–8 °C) marker. Room temperature is the default and shows nothing. */
export async function StorageBadge({
  storage,
  className,
}: {
  storage: Storage;
  className?: string;
}) {
  if (storage !== 'COLD') return null;
  const t = await getTranslations('Storage');
  return (
    <span className={cn(BADGE, 'bg-sky-100 text-sky-900', className)} title={t('COLD_long')}>
      <Snowflake aria-hidden className="size-3" />
      {t('COLD')}
    </span>
  );
}

/** Prescription-only medicine. */
export async function RxBadge({ rx }: { rx: boolean }) {
  if (!rx) return null;
  const t = await getTranslations('Products');
  return (
    <span className={cn(BADGE, 'bg-violet-100 text-violet-900')} title={t('rxLong')}>
      Rx
    </span>
  );
}

/**
 * A lot number with its expiry date, flagged when expired or expiring soon.
 * Status is always icon + word, never colour alone.
 */
export async function LotLabel({
  number,
  expiresAt,
  id,
}: {
  number: string;
  expiresAt: Date;
  /** The lot's id: the number links to the lot's page. */
  id?: number;
}) {
  const [t, format] = await Promise.all([getTranslations('Lots'), getFormatter()]);
  const status = expiryStatus(expiresAt);
  const date = format.dateTime(expiresAt, { dateStyle: 'medium', timeZone: 'UTC' });
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {id ? (
        <Link href={`/lots/${id}`} className="font-mono text-xs underline-offset-2 hover:underline">
          {number}
        </Link>
      ) : (
        <span className="font-mono text-xs">{number}</span>
      )}
      <span className="text-xs text-muted-foreground tabular-nums">{t('until', { date })}</span>
      {status === 'expired' && (
        <span className={cn(BADGE, 'bg-rose-100 text-rose-900')}>
          <CircleAlert aria-hidden className="size-3" />
          {t('expired')}
        </span>
      )}
      {status === 'soon' && (
        <span className={cn(BADGE, 'bg-amber-100 text-amber-900')}>
          <Clock aria-hidden className="size-3" />
          {t('daysLeft', { days: daysLeft(expiresAt) })}
        </span>
      )}
    </span>
  );
}
