'use client';

import { useLayoutEffect, useRef } from 'react';
import { useLocale } from 'next-intl';

const DURATION = 900;
/** After this long, the server-rendered number has been on screen: don't reset it to 0. */
const LATE_HYDRATION_MS = 700;
/** When the first CountUp on this page load mounted (hydration). */
let firstMountAt = 0;

/**
 * A whole number that counts up to its value when it first appears, and from
 * the old value to the new one when it changes (live updates). The first
 * count starts when the number scrolls into view. The server
 * renders the final value, held invisible by CSS for up to LATE_HYDRATION_MS
 * (.count-hold) so it never shows and then resets to 0; without JavaScript it
 * simply appears after that. The animation writes to the DOM directly (no
 * re-render per frame). Screen readers get the final value only.
 */
export function CountUp({ value }: { value: number }) {
  const locale = useLocale();
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);

  // Layout effect: on in-app navigation the 0 is set before the first paint.
  useLayoutEffect(() => {
    const el = ref.current;
    const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    const now = performance.now();
    if (!firstMountAt) firstMountAt = now;
    const lateHydration = now - firstMountAt < 100 && firstMountAt > LATE_HYDRATION_MS;
    // `shown` is the number on screen right now, so an interrupted animation
    // (or React running the effect twice in dev) resumes from there.
    const from = shown.current;
    if (
      !el ||
      from === value ||
      lateHydration ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      if (el) {
        el.textContent = format.format(value);
        el.style.animation = 'none';
      }
      shown.current = value;
      return;
    }
    let frame = 0;
    const run = () => {
      el.textContent = format.format(from);
      el.style.animation = 'none'; // end the CSS hold: the count starts now
      const start = performance.now();
      const tick = (time: number) => {
        const t = Math.min(1, (time - start) / DURATION);
        const eased = 1 - (1 - t) ** 3;
        shown.current = Math.round(from + (value - from) * eased);
        el.textContent = format.format(shown.current);
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    // A live update changes a number already on screen: count at once. The
    // first count waits until the number scrolls into view.
    if (from !== 0) {
      run();
      return () => cancelAnimationFrame(frame);
    }
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      io.disconnect();
      run();
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value, locale]);

  const final = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
  return (
    <>
      <span ref={ref} aria-hidden className="count-hold tabular-nums">
        {final}
      </span>
      <span className="sr-only">{final}</span>
    </>
  );
}
