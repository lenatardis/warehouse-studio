import { getTranslations } from 'next-intl/server';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Shown on every page: the medicine names are real, everything else is made
 * up, and nothing here is medical or commercial information.
 */
export async function DemoNotice({ className }: { className?: string }) {
  const t = await getTranslations('App');
  return (
    <p
      role="note"
      className={cn(
        'flex items-start gap-2 rounded-lg border border-primary/15 bg-primary/5 px-3 py-2 text-xs text-muted-foreground print:hidden',
        className,
      )}
    >
      <Info aria-hidden className="mt-px size-3.5 shrink-0 text-primary" />
      <span>{t('demoNotice')}</span>
    </p>
  );
}
