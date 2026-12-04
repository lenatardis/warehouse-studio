import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export default async function CellNotFound() {
  const t = await getTranslations('CellPage');
  return (
    <div className="container space-y-2">
      <h1 className="text-xl font-semibold">{t('notFoundTitle')}</h1>
      <p className="text-sm text-muted-foreground">{t('notFoundText')}</p>
      <Link
        href="/cells"
        className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
      >
        {t('back')}
      </Link>
    </div>
  );
}
