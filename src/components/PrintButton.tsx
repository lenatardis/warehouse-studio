'use client';

import { Printer } from 'lucide-react';
import { useTranslations } from 'next-intl';

/** Opens the browser's print dialog; the page's print styles do the rest. */
export function PrintButton() {
  const t = useTranslations('Common');
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary print:hidden"
    >
      <Printer aria-hidden className="size-4" />
      {t('print')}
    </button>
  );
}
