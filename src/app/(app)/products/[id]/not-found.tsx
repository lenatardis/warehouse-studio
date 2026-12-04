import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export default async function NotFound() {
  const t = await getTranslations('NotFound');
  return (
    <div className="container space-y-2">
      <h1 className="text-xl font-semibold">{t('title')}</h1>
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      <Link
        href="/products"
        className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
      >
        {t('home')}
      </Link>
    </div>
  );
}
