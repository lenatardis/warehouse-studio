import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { FILL_STEP_CLASS } from '@/lib/cells';
import { cn } from '@/lib/utils';
import { StatusBadge } from '../CellParts';
import { toCellView } from '../data';

const REASONS = ['RECEIPT', 'RECEIPT_REVERSAL', 'PICK', 'MOVE', 'ADJUST'] as const;
const reasonKey = (reason: string | null) =>
  REASONS.find((r) => r === reason) ?? ('other' as const);

/** `{ package: "0805", tolerance: "1%" }` → `package 0805 · tolerance 1%` */
function formatAttributes(attributes: unknown) {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return '—';
  const parts = Object.entries(attributes).map(
    ([key, value]) => `${key.replace(/_/g, ' ')} ${String(value)}`,
  );
  return parts.length ? parts.join(' · ') : '—';
}

export default async function CellPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Z]-\d{2}-\d{2}$/.test(code)) notFound();

  const cell = await prisma.cell.findUnique({
    where: { code },
    select: {
      id: true,
      code: true,
      capacity: true,
      units: {
        where: { qty: { gt: 0 } },
        orderBy: { qty: 'desc' },
        select: {
          id: true,
          qty: true,
          variantId: true,
          variant: {
            select: {
              attributes: true,
              product: { select: { id: true, sku: true, name: true, uom: true } },
            },
          },
        },
      },
    },
  });
  if (!cell) notFound();

  const [movements, t, tc, tu, tr, format] = await Promise.all([
    prisma.movement.findMany({
      where: { unit: { cellId: cell.id } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 15,
      select: {
        id: true,
        delta: true,
        reason: true,
        createdAt: true,
        unit: {
          select: { variant: { select: { product: { select: { sku: true, uom: true } } } } },
        },
      },
    }),
    getTranslations('CellPage'),
    getTranslations('Cells'),
    getTranslations('Units'),
    getTranslations('Reason'),
    getFormatter(),
  ]);

  const view = toCellView(
    cell.code,
    cell.capacity,
    cell.units.map((u) => ({ qty: u.qty, variantId: u.variantId, uom: u.variant.product.uom })),
  );
  const unit = view.uom ? ` ${tu(view.uom)}` : '';

  return (
    <div className="container space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="flex items-center gap-3 text-2xl font-semibold">
            <span>
              {t.rich('title', {
                code: cell.code,
                mono: (chunks) => <span className="font-mono">{chunks}</span>,
              })}
            </span>
            <StatusBadge status={view.status} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('location', { aisle: view.aisle, rack: view.rack, shelf: view.shelf })}
          </p>
        </div>
        <Link
          href="/cells"
          className="inline-flex h-9 items-center rounded-md border bg-background px-3 text-sm"
        >
          {t('back')}
        </Link>
      </div>

      <div className="max-w-xl space-y-2">
        <p className="text-sm tabular-nums">
          {t('fill', {
            pct: view.pct,
            qty: format.number(view.qty),
            capacity: format.number(view.capacity) + unit,
          })}
        </p>
        <div
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(view.pct, 100)}
          aria-label={tc('legendTitle')}
          className="h-3 overflow-hidden rounded-full border bg-muted"
        >
          <div
            className={cn('h-full rounded-full', FILL_STEP_CLASS[view.step])}
            style={{ width: `${Math.min(view.pct, 100)}%` }}
          />
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('contents')}</h2>
        {cell.units.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('emptyCell')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-normal">{t('colProduct')}</th>
                <th className="py-2 pr-4 font-normal">{t('colVariant')}</th>
                <th className="py-2 text-right font-normal">{t('colQty')}</th>
              </tr>
            </thead>
            <tbody>
              {cell.units.map((u) => (
                <tr key={u.id} className="border-b last:border-0">
                  <td className="py-2 pr-4">
                    <Link href={`/products/${u.variant.product.id}`} className="hover:underline">
                      <span className="font-mono">{u.variant.product.sku}</span>
                      <span className="text-muted-foreground"> — {u.variant.product.name}</span>
                    </Link>
                  </td>
                  <td className="py-2 pr-4">{formatAttributes(u.variant.attributes)}</td>
                  <td className="py-2 text-right tabular-nums">
                    {format.number(u.qty)} {tu(u.variant.product.uom)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('recent')}</h2>
        {movements.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noMovements')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-normal">{t('colDate')}</th>
                <th className="py-2 pr-4 font-normal">{t('colProduct')}</th>
                <th className="py-2 pr-4 font-normal">{t('colReason')}</th>
                <th className="py-2 text-right font-normal">{t('colChange')}</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id} className="border-b last:border-0">
                  <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                    {format.dateTime(m.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
                  </td>
                  <td className="py-2 pr-4 font-mono">{m.unit.variant.product.sku}</td>
                  <td className="py-2 pr-4">{tr(reasonKey(m.reason))}</td>
                  <td
                    className={cn(
                      'py-2 text-right font-medium tabular-nums',
                      m.delta > 0 ? 'text-emerald-700' : 'text-foreground',
                    )}
                  >
                    {m.delta > 0 ? '+' : '−'}
                    {format.number(Math.abs(m.delta))} {tu(m.unit.variant.product.uom)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
