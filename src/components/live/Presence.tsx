'use client';

import { useTranslations } from 'next-intl';
import { colorFor, initials } from '@/lib/visitors';
import { cn } from '@/lib/utils';
import { useLive, type Visitor } from './LiveProvider';

function Avatar({
  v,
  name,
  label,
  ring,
}: {
  v: Visitor;
  /** Whose initials to show. */
  name: string;
  /** Hover text. */
  label: string;
  ring?: boolean;
}) {
  return (
    <span
      title={label}
      aria-hidden
      style={{ backgroundColor: colorFor(v.visitorId) }}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-full text-[11px] font-semibold text-white',
        ring && 'ring-2 ring-sidebar',
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Sidebar / drawer: who's online right now, and whether live updates are on. */
export function OnlineNow() {
  const live = useLive();
  const t = useTranslations('Live');
  const tn = useTranslations('Nav');
  if (!live) return null;
  const { online, me, active, displayName } = live;
  const pageName = (path: string) => {
    const section = path.split('/')[1] || 'dashboard';
    return tn.has(section as never) ? tn(section as never) : path;
  };
  const shown = online.slice(0, 6);
  const label = (v: Visitor) =>
    v.visitorId === me
      ? `${t('you')} (${displayName(v)})`
      : `${displayName(v)} · ${pageName(v.path)}`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{t('onlineNow', { count: online.length })}</span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className={cn('size-2 rounded-full', active ? 'bg-emerald-400' : 'bg-zinc-500')}
          />
          {active ? t('live') : t('paused')}
        </span>
      </div>
      {online.length > 0 && (
        <div className="flex items-center">
          <div className="flex -space-x-1.5">
            {shown.map((v) => (
              <Avatar key={v.visitorId} v={v} name={displayName(v)} label={label(v)} ring />
            ))}
          </div>
          {online.length > shown.length && (
            <span className="ml-2 text-xs text-muted-foreground">
              +{online.length - shown.length}
            </span>
          )}
        </div>
      )}
      {/* The same list for screen readers. */}
      <ul className="sr-only">
        {online.map((v) => (
          <li key={v.visitorId}>{label(v)}</li>
        ))}
      </ul>
      {!active && <p className="text-xs text-muted-foreground">{t('pausedHint')}</p>}
    </div>
  );
}

/** Bottom corner: "Otter is also on this page". */
export function HereNow() {
  const live = useLive();
  const t = useTranslations('Live');
  if (!live || live.here.length === 0) return null;
  const names = live.here.map((v) => live.displayName(v));
  return (
    <div
      role="status"
      className="fixed right-20 bottom-5 z-30 flex items-center gap-2 rounded-full border bg-background/95 py-1 pr-3 pl-1 text-sm shadow-md backdrop-blur print:hidden"
    >
      <span className="flex -space-x-1.5">
        {live.here.slice(0, 3).map((v) => (
          <Avatar key={v.visitorId} v={v} name={live.displayName(v)} label={live.displayName(v)} />
        ))}
      </span>
      {t('alsoHere', { names: names.join(', '), count: names.length })}
    </div>
  );
}
