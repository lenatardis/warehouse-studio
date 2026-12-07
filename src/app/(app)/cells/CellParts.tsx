import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { CircleAlert, Snowflake, TriangleAlert } from 'lucide-react';
import { cellHref, FILL_STEP_CLASS, FILL_STEP_MAX, type FillStatus } from '@/lib/cells';
import { cn } from '@/lib/utils';
import type { CellView } from './data';
import { InfoTip } from '@/components/InfoTip';

/** Nearly-full / full flag: always icon + word, never colour alone. */
export async function StatusBadge({ status }: { status: FillStatus }) {
  if (status !== 'nearlyFull' && status !== 'full') return null;
  const t = await getTranslations('Cells');
  return (
    <span className="inline-flex items-center gap-1 rounded bg-warning px-1.5 py-0.5 text-[11px] leading-none font-semibold text-fill-ink">
      <TriangleAlert aria-hidden className="size-3" />
      {t(status)}
    </span>
  );
}

/** One cell of the map. `index` staggers its load-in; `showWarehouse` prefixes the code. */
export async function CellTile({
  cell,
  index = 0,
  showWarehouse = false,
}: {
  cell: CellView;
  index?: number;
  showWarehouse?: boolean;
}) {
  const [t, tu, format] = await Promise.all([
    getTranslations('Cells'),
    getTranslations('Units'),
    getFormatter(),
  ]);
  const unit = cell.uom ? ` ${tu(cell.uom)}` : '';
  const qty = format.number(cell.qty);
  const capacity = format.number(cell.capacity) + unit;
  const label = t('tileLabel', {
    code: cell.code,
    pct: cell.pct,
    qty,
    capacity,
    items: t('items', { count: cell.items }),
  });
  const extra = [
    cell.storage === 'COLD' ? t('coldCell') : '',
    cell.expired > 0 ? t('hasExpired', { qty: format.number(cell.expired) }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const full = extra ? `${label} · ${extra}` : label;

  return (
    <Link
      href={cellHref(cell.warehouse, cell.code)}
      aria-label={full}
      title={full}
      style={{ '--i': index } as React.CSSProperties}
      className={cn(
        'flex min-h-24 anim-pop flex-col justify-between gap-2 rounded-md border border-black/10 p-2.5 transition-shadow',
        'hover:ring-2 hover:ring-foreground/50 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none',
        FILL_STEP_CLASS[cell.step],
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-1">
        <span className="inline-flex items-center gap-1 font-mono text-xs">
          {cell.storage === 'COLD' && <Snowflake aria-hidden className="size-3" />}
          {showWarehouse && `${cell.warehouse} · `}
          {cell.code}
        </span>
        <span className="flex flex-wrap gap-1">
          {cell.expired > 0 && (
            <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-rose-900">
              <CircleAlert aria-hidden className="size-3" />
              {t('expiredShort')}
            </span>
          )}
          <StatusBadge status={cell.status} />
        </span>
      </div>
      <div>
        <div className="text-2xl leading-none font-semibold tabular-nums">{cell.pct}%</div>
        <div className="mt-1 text-xs tabular-nums">
          {qty} / {capacity}
        </div>
      </div>
    </Link>
  );
}

export async function FillLegend() {
  const [t, tt] = await Promise.all([getTranslations('Cells'), getTranslations('Tips')]);
  const steps = FILL_STEP_MAX.map((max, step) => ({
    step,
    label: step === 0 ? t('legendEmpty') : `${FILL_STEP_MAX[step - 1]! + 1}–${max}%`,
  }));

  return (
    <figure className="space-y-1.5">
      <figcaption className="flex items-center gap-1 text-xs text-muted-foreground">
        {t('legendTitle')}
        <InfoTip>{tt('legend')}</InfoTip>
      </figcaption>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
        {steps.map(({ step, label }) => (
          <span key={step} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className={cn('size-3.5 rounded-sm border border-black/15', FILL_STEP_CLASS[step])}
            />
            {label}
          </span>
        ))}
        <StatusBadge status="nearlyFull" />
        <span className="text-muted-foreground">≥ 85%</span>
      </div>
    </figure>
  );
}
