import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export default async function LotNotFound() {
  const t = await getTranslations('LotPage');
  return (
    <div className="container space-y-3 py-10">
      <h1 className="text-2xl font-semibold">{t('notFoundTitle')}</h1>
      <p className="text-sm text-muted-foreground">{t('notFoundText')}</p>
      <Link href="/movements" className="text-sm underline-offset-2 hover:underline">
        {t('searchMovements')}
      </Link>
    </div>
  );
}
