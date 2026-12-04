import Link from 'next/link';
import { RowChevron } from '@/components/RowChevron';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { CircleAlert, Clock, TriangleAlert } from 'lucide-react';
import { EXPIRING_SOON_DAYS } from '@/lib/lots';
import { LotLabel } from '@/components/Badges';
import { cellHref } from '@/lib/cells';
import { localName } from '@/lib/localized';
import { getScope } from '@/lib/warehouses';
import { FILL_STEP_CLASS, fillStep } from '@/lib/cells';
import { cn } from '@/lib/utils';
import { centsToNumber } from '@/lib/money';
import { formatAttributes } from '@/lib/variants';
import { ActivityChart } from './_dashboard/ActivityChart';
import { LOW_STOCK, loadDashboard } from './_dashboard/data';

/** Fill colour of a meter: the cell map's scale, without its label colours. */
const meterClass = (pct: number) => FILL_STEP_CLASS[fillStep(pct, 100)].split(' ')[0];

function Meter({ pct, label, className }: { pct: number; label: string; className?: string }) {
  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
      className={cn('overflow-hidden rounded-full border bg-muted', className)}
    >
      <div className={cn('h-full rounded-full', meterClass(pct))} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Tile({
  label,
  children,
  href,
}: {
  label: string;
  children: React.ReactNode;
  href?: string;
}) {
  const body = (
    <>
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{children}</div>
    </>
  );
  const box = 'block rounded-xl border bg-card p-4 shadow-sm';
  return href ? (
    <Link href={href} className={cn(box, 'transition-colors hover:bg-hover')}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

function SectionTitle({
  id,
  children,
  link,
}: {
  id: string;
  children: React.ReactNode;
  link?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id={id} className="text-lg font-semibold">
        {children}
      </h2>
      {link && <div className="text-sm">{link}</div>}
    </div>
  );
}

const moreLink = 'text-muted-foreground hover:text-primary';

export default async function Dashboard() {
  const [scope, locale] = await Promise.all([getScope(), getLocale()]);
  const [d, t, tu, tr, format] = await Promise.all([
    loadDashboard(scope),
    getTranslations('Dashboard'),
    getTranslations('Units'),
    getTranslations('Reason'),
    getFormatter(),
  ]);
  const n = (x: number) => format.number(x);

  return (
    <div className="container space-y-10">
      <h1 className="text-2xl font-semibold">
        {t('title')}
        <span className="text-muted-foreground">
          {' · '}
          {scope.current ? scope.current.name : t('allWarehouses')}
        </span>
      </h1>

      {/* Headline + KPI row */}
      <section
        aria-label={t('overview')}
        className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
      >
        <Link
          href="/cells"
          className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 shadow-sm transition-colors hover:bg-hover"
        >
          <div>
            <div className="text-sm text-muted-foreground">{t('fillLabel')}</div>
            <div className="mt-1 text-5xl font-semibold">{d.fill}%</div>
          </div>
          <Meter pct={d.fill} label={t('fillLabel')} className="h-3" />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>{t('cells', { count: d.cells })}</span>
            {d.nearlyFull > 0 && (
              <span className="inline-flex items-center gap-1 rounded bg-warning px-1.5 py-0.5 text-xs font-semibold text-fill-ink">
                <TriangleAlert aria-hidden className="size-3" />
                {t('nearlyFull', { count: d.nearlyFull })}
              </span>
            )}
            <span>{t('emptyCells', { count: d.emptyCells })}</span>
          </div>
        </Link>

        <div className="grid grid-cols-2 gap-4">
          <Tile label={t('inTransit')} href="/transfers?status=SHIPPED">
            {n(d.inTransit.qty)}{' '}
            <span className="text-base font-normal text-muted-foreground">
              {t('transfersCount', { count: d.shipped })}
            </span>
          </Tile>
          <Tile label={t('owed')} href="/suppliers">
            {format.number(centsToNumber(d.owedBaseCents), {
              minimumFractionDigits: 0,
              maximumFractionDigits: 0,
            })}{' '}
            <span className="text-base font-normal text-muted-foreground">UAH</span>
          </Tile>
          <Tile label={t('inStock')}>
            <span className="flex flex-wrap gap-x-4">
              {d.stock.length === 0
                ? '0'
                : d.stock.map((s) => (
                    <span key={s.uom}>
                      {n(s.qty)}{' '}
                      <span className="text-base font-normal text-muted-foreground">
                        {tu(s.uom)}
                      </span>
                    </span>
                  ))}
            </span>
          </Tile>
          <Tile label={t('drafts')} href="/receipts?status=DRAFT">
            {n(d.drafts)}
          </Tile>
          <Tile label={t('expiringTile', { days: EXPIRING_SOON_DAYS })} href="#expiry">
            <span className="inline-flex items-center gap-2">
              {d.soonCount > 0 && <Clock aria-hidden className="size-5 text-amber-600" />}
              {n(d.soonCount)}{' '}
              <span className="text-base font-normal text-muted-foreground">
                {t('lots', { count: d.soonCount })}
              </span>
            </span>
          </Tile>
          <Tile label={t('expiredTile')} href="#expiry">
            <span
              className={cn(
                'inline-flex items-center gap-2',
                d.expiredCount > 0 && 'text-rose-700',
              )}
            >
              {d.expiredCount > 0 && <CircleAlert aria-hidden className="size-5" />}
              {n(d.expiredCount)}{' '}
              <span className="text-base font-normal text-muted-foreground">
                {t('lots', { count: d.expiredCount })}
              </span>
            </span>
          </Tile>
        </div>
      </section>

      {/* All warehouses: one row each */}
      {!scope.current && (
        <section aria-labelledby="by-warehouse" className="space-y-3 panel">
          <SectionTitle id="by-warehouse">{t('byWarehouse')}</SectionTitle>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="py-2 pr-4 font-normal">{t('colWarehouse')}</th>
                  <th className="w-1/3 py-2 pr-4 font-normal">{t('fillLabel')}</th>
                  <th className="py-2 pr-4 text-right font-normal">{t('inStock')}</th>
                  <th className="py-2 text-right font-normal">{t('expiredTile')}</th>
                </tr>
              </thead>
              <tbody>
                {d.warehouses.map((w) => (
                  <tr key={w.code} className="border-b last:border-0">
                    <td className="py-2 pr-4">
                      <span className="font-medium">{w.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {w.city} · {t('cells', { count: w.cells })}
                      </span>
                    </td>
                    <td className="py-2 pr-4">
                      <div className="flex items-center gap-3">
                        <Meter
                          pct={w.fill}
                          label={`${w.name}: ${t('fillLabel')}`}
                          className="h-2 flex-1"
                        />
                        <span className="w-10 text-right tabular-nums">{w.fill}%</span>
                      </div>
                    </td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap tabular-nums">
                      {w.stock.map((s) => `${n(s.qty)} ${tu(s.uom)}`).join(' · ') || '0'}
                    </td>
                    <td
                      className={cn(
                        'py-2 text-right tabular-nums',
                        w.expired > 0 && 'font-medium text-rose-700',
                      )}
                    >
                      {t('lotsCount', { count: w.expired })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Expiry: the pharmacy's first question every morning */}
      <section aria-labelledby="expiry" className="scroll-mt-20 space-y-3 panel">
        <SectionTitle id="expiry">
          {t('expiryTitle')}{' '}
          <span className="text-sm font-normal text-muted-foreground">
            {t('expirySubtitle', { days: EXPIRING_SOON_DAYS })}
          </span>
        </SectionTitle>
        {d.expiring.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('expiryEmpty')}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="py-2 pr-4 font-normal">{t('colProduct')}</th>
                  <th className="py-2 pr-4 font-normal">{t('colLot')}</th>
                  <th className="py-2 pr-4 font-normal">{t('colCell')}</th>
                  <th className="py-2 text-right font-normal">{t('colQty')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.expiring.map((e) => (
                  <tr key={e.unitId} className="group row-link border-b last:border-0">
                    <td className="py-2 pr-4">
                      <Link href={`/products/${e.productId}`} className="row-target">
                        <span className="font-mono">{e.sku}</span> - {localName(e, locale)}
                      </Link>
                      <span className="text-muted-foreground">
                        {' '}
                        · {formatAttributes(e.attributes, locale)}
                      </span>
                    </td>
                    <td className="py-2 pr-4">
                      <LotLabel id={e.lotId} number={e.lot} expiresAt={e.expiresAt} />
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      <Link
                        href={cellHref(e.warehouse, e.cell)}
                        className="row-above font-mono link"
                      >
                        {!scope.current && `${e.warehouse} · `}
                        {e.cell}
                      </Link>
                    </td>
                    <td className="py-2 text-right whitespace-nowrap tabular-nums">
                      {n(e.qty)} {tu(e.uom)}
                    </td>
                    <RowChevron />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {d.expiringRows > d.expiring.length && (
          <p className="text-xs text-muted-foreground">
            {t('expiryMore', { count: d.expiringRows - d.expiring.length })}
          </p>
        )}
      </section>

      <div className="grid gap-10 lg:grid-cols-2">
        {/* Fill per aisle: a meter list */}
        <section aria-labelledby="aisles" className="space-y-3 panel">
          <SectionTitle
            id="aisles"
            link={
              <Link href="/cells" className={moreLink}>
                {t('openMap')}
              </Link>
            }
          >
            {t('aislesTitle')}
          </SectionTitle>
          <ul className="space-y-3 panel">
            {d.aisles.map((a) => (
              <li key={a.key} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-3 text-sm">
                <span>
                  {!scope.current && `${a.warehouse} · `}
                  {t('aisle', { aisle: a.aisle })}
                  <span className="block text-xs text-muted-foreground">
                    {t('cells', { count: a.cells })}
                  </span>
                </span>
                <Meter pct={a.fill} label={t('aisleFill', { aisle: a.aisle })} className="h-2" />
                <span className="text-right font-medium tabular-nums">{a.fill}%</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Low stock */}
        <section aria-labelledby="low" className="space-y-3 panel">
          <SectionTitle id="low">
            {t('lowTitle')}{' '}
            <span className="text-sm font-normal text-muted-foreground">
              {t('lowSubtitle', { count: d.lowStockCount, min: LOW_STOCK })}
            </span>
          </SectionTitle>
          {d.lowStock.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('lowEmpty')}</p>
          ) : (
            <ul className="-mx-3 divide-y text-sm">
              {d.lowStock.map((v) => (
                <li
                  key={v.variantId}
                  className="group row-link flex items-baseline justify-between gap-3 rounded-md px-3 py-2"
                >
                  <Link href={`/products/${v.productId}`} className="row-target min-w-0 flex-1">
                    <span className="font-mono">{v.sku}</span> - {localName(v, locale)}
                    <span className="text-muted-foreground">
                      {' '}
                      · {formatAttributes(v.attributes, locale)}
                    </span>
                  </Link>
                  <span className="shrink-0 font-medium whitespace-nowrap tabular-nums">
                    {v.qty === 0 ? (
                      <span className="inline-flex items-center gap-1 text-rose-700">
                        <TriangleAlert aria-hidden className="size-3.5" />
                        {t('outOfStock')}
                      </span>
                    ) : (
                      `${n(v.qty)} ${tu(v.uom)}`
                    )}
                  </span>
                  <RowChevron as="span" />
                </li>
              ))}
            </ul>
          )}
          {d.lowStockCount > d.lowStock.length && (
            <p className="text-xs text-muted-foreground">
              {t('lowMore', { count: d.lowStockCount - d.lowStock.length })}
            </p>
          )}
        </section>
      </div>

      <section aria-labelledby="activity" className="space-y-3 panel">
        <SectionTitle
          id="activity"
          link={
            <Link href="/movements" className={moreLink}>
              {t('allMovements')}
            </Link>
          }
        >
          {t('activityTitle')}
        </SectionTitle>
        <ActivityChart weeks={d.activity} />
      </section>

      <section aria-labelledby="latest" className="space-y-3 panel">
        <SectionTitle id="latest">{t('latestTitle')}</SectionTitle>
        {d.latest.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('latestEmpty')}</p>
        ) : (
          <ul className="-mx-3 divide-y text-sm">
            {d.latest.map((m) => {
              const product = m.variant.product;
              const cellLink = (code: string) => (
                <Link href={cellHref(m.warehouse ?? '', code)} className="row-above font-mono link">
                  {code}
                </Link>
              );
              return (
                <li
                  key={m.id}
                  className="group row-link flex items-start justify-between gap-4 rounded-md px-3 py-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div>
                      <Link href={`/products/${product.id}`} className="row-target">
                        <span className="font-mono">{product.sku}</span> -{' '}
                        {localName(product, locale)}
                      </Link>
                      <span className="text-muted-foreground">
                        {' '}
                        · {formatAttributes(m.variant.attributes, locale)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                      <span className="tabular-nums">
                        {format.dateTime(m.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                      <span aria-hidden>·</span>
                      {m.receipt ? (
                        <Link href={`/receipts/${m.receipt.id}`} className="row-above link">
                          {tr(m.reason)} {m.receipt.number}
                        </Link>
                      ) : (
                        <span>{tr(m.reason)}</span>
                      )}
                      {m.cell && (
                        <>
                          <span aria-hidden>·</span>
                          <span>
                            {cellLink(m.cell)}
                            {m.toCell && (
                              <>
                                {' → '}
                                {cellLink(m.toCell)}
                              </>
                            )}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 font-medium whitespace-nowrap tabular-nums',
                      m.reason !== 'MOVE' && m.delta > 0 && 'text-emerald-700',
                    )}
                  >
                    {m.reason === 'MOVE' ? '' : m.delta > 0 ? '+' : '−'}
                    {n(Math.abs(m.delta))} {tu(product.uom)}
                  </span>
                  <RowChevron as="span" />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
