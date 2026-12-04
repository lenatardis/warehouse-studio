import { getFormatter, getTranslations } from 'next-intl/server';
import { cn } from '@/lib/utils';
import type { WeekActivity } from './data';

const PLOT_HEIGHT = 160; // px

/** A round axis maximum at or above `max`: 1, 2, 5 × 10ⁿ. */
function niceMax(max: number): number {
  if (max <= 0) return 4;
  const pow = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 5, 10].find((s) => s * pow >= max) ?? 10;
  return step * pow;
}

const KINDS = ['received', 'picked', 'moved', 'transferred', 'adjusted', 'reversed'] as const;

/**
 * Operations per week, as columns (one series, so one hue and no legend).
 * Pure server-rendered HTML: each column is a focusable hit area as tall as
 * the plot, and its tooltip opens on hover or keyboard focus via CSS.
 */
export async function ActivityChart({ weeks }: { weeks: WeekActivity[] }) {
  const [t, format] = await Promise.all([getTranslations('Dashboard'), getFormatter()]);
  const max = niceMax(Math.max(...weeks.map((w) => w.total)));
  const day = (iso: string) =>
    format.dateTime(new Date(`${iso}T12:00:00Z`), {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  const weekEnd = (iso: string) => {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 6);
    return d.toISOString().slice(0, 10);
  };
  const last = weeks.length - 1;
  const total = weeks.reduce((s, w) => s + w.total, 0);

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {t('activitySubtitle', { weeks: weeks.length, total: format.number(total) })}
      </p>

      <div className="grid grid-cols-[2.5rem_1fr] gap-2">
        {/* y axis: 0, half, max */}
        <div
          className="relative text-right text-xs text-muted-foreground tabular-nums"
          style={{ height: PLOT_HEIGHT }}
        >
          {[max, max / 2, 0].map((v, i) => (
            <span
              key={v}
              className="absolute right-0 -translate-y-1/2"
              style={{ top: `${i * 50}%` }}
            >
              {format.number(v)}
            </span>
          ))}
        </div>

        <div>
          <div className="relative" style={{ height: PLOT_HEIGHT }}>
            {/* recessive gridlines; the baseline is solid */}
            <div className="absolute inset-x-0 top-0 border-t border-dashed border-border" />
            <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
            <div className="absolute inset-x-0 bottom-0 border-t border-foreground/30" />

            <ol className="relative flex h-full items-end gap-0.5" aria-label={t('activityTitle')}>
              {weeks.map((w, i) => {
                const label = t('weekRange', { from: day(w.week), to: day(weekEnd(w.week)) });
                return (
                  <li
                    key={w.week}
                    tabIndex={0}
                    className="group relative flex h-full flex-1 items-end justify-center outline-none"
                    aria-label={`${label}: ${t('operations', { count: w.total })}`}
                  >
                    {/* the bar; its tooltip sits right above its top */}
                    <div
                      className="relative w-full max-w-10"
                      style={{
                        height: `${(w.total / max) * 100}%`,
                        minHeight: w.total > 0 ? 2 : 0,
                      }}
                    >
                      <div
                        style={{ '--i': i } as React.CSSProperties}
                        className={cn(
                          'h-full w-full anim-grow-y rounded-t bg-primary transition-opacity group-hover:opacity-80 group-focus-visible:ring-2 group-focus-visible:ring-ring',
                          i === last && 'bg-primary/60',
                        )}
                      />
                      <div
                        role="tooltip"
                        className={cn(
                          'pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max max-w-56 rounded-md border bg-background p-2 text-xs shadow-md group-hover:block group-focus-visible:block',
                          i < 2 ? 'left-0' : i > last - 2 ? 'right-0' : 'left-1/2 -translate-x-1/2',
                        )}
                      >
                        <div className="font-medium">
                          {label}
                          {i === last && (
                            <span className="font-normal text-muted-foreground">
                              {' '}
                              · {t('soFar')}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 font-semibold tabular-nums">
                          {t('operations', { count: w.total })}
                        </div>
                        <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-3 text-muted-foreground tabular-nums">
                          {KINDS.filter((k) => w[k] > 0).map((k) => (
                            <div key={k} className="contents">
                              <dt>{t(`kinds.${k}`)}</dt>
                              <dd className="text-right text-foreground">{format.number(w[k])}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* x axis: the current week, then every other week (every 4th on phones) */}
          <div className="mt-1 flex gap-0.5 text-xs text-muted-foreground" aria-hidden>
            {weeks.map((w, i) => {
              const back = last - i;
              return (
                <span
                  key={w.week}
                  className={cn(
                    'flex min-w-0 flex-1 justify-center whitespace-nowrap',
                    i === last && 'justify-end',
                  )}
                >
                  {i === last ? (
                    t('thisWeek')
                  ) : back % 2 === 0 ? (
                    <span className={cn(back % 4 !== 0 && 'hidden sm:inline')}>{day(w.week)}</span>
                  ) : null}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          {t('showTable')}
        </summary>
        <div className="relative mt-2 overflow-x-auto">
          <table className="w-full min-w-[32rem] tabular-nums">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-1.5 pr-4 font-normal">{t('colWeek')}</th>
                {KINDS.map((k) => (
                  <th key={k} className="py-1.5 pr-4 text-right font-normal">
                    {t(`kinds.${k}`)}
                  </th>
                ))}
                <th className="py-1.5 text-right font-normal">{t('colTotal')}</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.week} className="border-b last:border-0">
                  <td className="py-1.5 pr-4 whitespace-nowrap">
                    {t('weekRange', { from: day(w.week), to: day(weekEnd(w.week)) })}
                  </td>
                  {KINDS.map((k) => (
                    <td key={k} className="py-1.5 pr-4 text-right">
                      {format.number(w[k])}
                    </td>
                  ))}
                  <td className="py-1.5 text-right font-medium">{format.number(w.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
