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
        className="inline-flex h-9 items-center rounded-md border bg-background px-3"
      >
        {t('home')}
      </Link>
    </div>
  );
}
