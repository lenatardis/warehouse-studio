'use client';

import Link from 'next/link';
import { ChevronDown, Lightbulb } from 'lucide-react';
import { HELP_COOKIE } from './cookie';

/**
 * "How this page works": collapsed by default. Opening or closing it is
 * remembered (a cookie), so the next pages show it the same way.
 */
export function HelpPanel({
  title,
  intro,
  steps,
  links,
  linksLabel,
  defaultOpen,
}: {
  title: string;
  intro: string;
  steps: string[];
  links: { href: string; label: string }[];
  linksLabel: string;
  defaultOpen: boolean;
}) {
  return (
    <details
      open={defaultOpen}
      onToggle={(e) => {
        const state = e.currentTarget.open ? 'open' : 'closed';
        // Only a preference: if the browser refuses cookies here, the panel still works.
        try {
          document.cookie = `${HELP_COOKIE}=${state}; path=/; max-age=31536000; samesite=lax`;
        } catch {}
      }}
      className="group rounded-lg border border-primary/15 bg-card/70 text-sm print:hidden"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-muted-foreground transition-colors hover:text-primary [&::-webkit-details-marker]:hidden">
        <Lightbulb aria-hidden className="size-4 shrink-0 text-primary" />
        <span className="font-medium">{title}</span>
        <ChevronDown
          aria-hidden
          className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="space-y-3 border-t border-primary/10 px-3 pt-3 pb-4 sm:pl-9">
        <p>{intro}</p>
        {steps.length > 0 && (
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground marker:text-primary">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        )}
        {links.length > 0 && (
          <p className="flex flex-wrap gap-x-3 gap-y-1">
            <span className="text-muted-foreground">{linksLabel}</span>
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="link">
                {l.label}
              </Link>
            ))}
          </p>
        )}
      </div>
    </details>
  );
}
