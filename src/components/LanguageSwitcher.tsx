'use client';

import { useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { setLocale } from '@/i18n/actions';
import { locales, type Locale } from '@/i18n/config';
import { cn } from '@/lib/utils';

const LABELS: Record<Locale, { short: string; full: string }> = {
  en: { short: 'EN', full: 'English' },
  uk: { short: 'УКР', full: 'Українська' },
};

export function LanguageSwitcher() {
  const t = useTranslations('App');
  const current = useLocale();
  const [pending, startTransition] = useTransition();

  return (
    <div
      role="group"
      aria-label={t('language')}
      aria-busy={pending}
      className="inline-flex rounded-md border p-0.5 text-sm"
    >
      {locales.map((locale) => {
        const active = locale === current;
        return (
          <button
            key={locale}
            type="button"
            lang={locale}
            title={LABELS[locale].full}
            aria-pressed={active}
            disabled={pending}
            // The server action sets the cookie; Next then re-renders the page in the new language.
            onClick={() => !active && startTransition(() => setLocale(locale))}
            className={cn(
              'rounded px-2.5 py-1 font-medium transition-colors disabled:opacity-60',
              active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-hover hover:text-foreground',
            )}
          >
            {LABELS[locale].short}
          </button>
        );
      })}
    </div>
  );
}
