import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

/** Any URL that matches no route, and records without their own not-found page. */
export default async function NotFound() {
  const t = await getTranslations('PageNotFound');
  return (
    <div className="container max-w-xl space-y-3">
      <p className="font-mono text-sm text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="text-sm text-muted-foreground">{t('text')}</p>
      <Link
        href="/"
        className="inline-flex h-9 items-center rounded-md border bg-background px-3 text-sm"
      >
        {t('home')}
      </Link>
    </div>
  );
}
