'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

/** How often an open, active page checks in. */
const POLL_MS = 5_000;
/** No mouse, keyboard or touch for this long: stop checking until the person is back. */
const IDLE_MS = 3 * 60_000;

export type Visitor = { visitorId: string; name: string; isDemo: boolean; path: string };
type LiveEvent = {
  id: number;
  name: string;
  isDemo: boolean;
  kind: string;
  params: Record<string, string | number>;
};
type LiveState = {
  me: string | null;
  online: Visitor[];
  /** Other people on the same page as you. */
  here: Visitor[];
  /** False while the tab is hidden or idle (no checks, no updates). */
  active: boolean;
  /** "Otter" for a demo visitor (translated), the user's name otherwise. */
  displayName: (v: { name: string; isDemo: boolean }) => string;
};

const LiveContext = createContext<LiveState | null>(null);
export const useLive = () => useContext(LiveContext);

/**
 * Live updates and presence for every signed-in page. While the tab is
 * visible and someone has used it in the last few minutes, it checks in with
 * /api/live every few seconds: "I'm here, on this page". When someone else
 * changed something, the page's data refreshes in place and a short note says
 * who did what. Hidden or idle tabs stop checking (and so stop keeping the
 * database awake) until the person is back.
 */
export function LiveProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations('Live');
  const ta = useTranslations('Animals');
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<string | null>(null);
  const [online, setOnline] = useState<Visitor[]>([]);
  const [active, setActive] = useState(true);
  const latest = useRef<number | undefined>(undefined);
  const lastInput = useRef(0);
  const inFlight = useRef(false);

  const displayName = useCallback(
    (v: { name: string; isDemo: boolean }) =>
      v.isDemo && ta.has(v.name as never) ? ta(v.name as never) : v.name,
    [ta],
  );

  const check = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch('/api/live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: pathname, since: latest.current }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        me: string;
        online: Visitor[];
        latest: number;
        events: LiveEvent[];
      };
      setMe(data.me);
      setOnline(data.online);
      if (data.events.length > 0) {
        // Someone else changed something: refresh this page's data in place.
        router.refresh();
        for (const e of data.events.slice(-3)) {
          const who = displayName(e);
          const key = `events.${e.kind}`;
          toast.message(
            t.has(key as never)
              ? t(key as never, { who, ...e.params } as never)
              : t('events.other', { who }),
          );
        }
        if (data.events.length > 3)
          toast.message(t('moreChanges', { count: data.events.length - 3 }));
      }
      latest.current = Math.max(latest.current ?? 0, data.latest);
    } catch {
      // Offline, or a deploy in progress: try again on the next tick.
    } finally {
      inFlight.current = false;
    }
  }, [pathname, router, t, displayName]);

  // Is the person actually here? Tab visible and recent input.
  useEffect(() => {
    lastInput.current = Date.now();
    const onInput = () => {
      const wasIdle = Date.now() - lastInput.current > IDLE_MS;
      lastInput.current = Date.now();
      if (wasIdle && document.visibilityState === 'visible') {
        setActive(true);
        void check();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        lastInput.current = Date.now();
        setActive(true);
        void check();
      } else setActive(false);
    };
    const inputs = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart'] as const;
    for (const e of inputs) window.addEventListener(e, onInput, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      for (const e of inputs) window.removeEventListener(e, onInput);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [check]);

  // The polling loop, with an immediate check on every page change.
  useEffect(() => {
    void check();
    const timer = window.setInterval(() => {
      const visible = document.visibilityState === 'visible';
      const recent = Date.now() - lastInput.current < IDLE_MS;
      setActive(visible && recent);
      if (visible && recent) void check();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [check]);

  const here = online.filter((v) => v.visitorId !== me && v.path === pathname);
  return (
    <LiveContext.Provider value={{ me, online, here, active, displayName }}>
      {children}
    </LiveContext.Provider>
  );
}
