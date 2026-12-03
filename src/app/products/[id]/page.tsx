import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { EditProductForm } from './EditProductForm';

export default async function ProductDetails({ params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const product = await prisma.product.findUnique({
    where: { id },
  });
  if (!product) notFound();

  const [t, tc, format] = await Promise.all([
    getTranslations('ProductPage'),
    getTranslations('Common'),
    getFormatter(),
  ]);
  const created = format.dateTime(product.createdAt, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="container space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('title', { id: product.id })}</h1>
        <Link
          href="/"
          className="inline-flex h-9 items-center rounded-md border bg-background px-3"
        >
          {tc('back')}
        </Link>
      </div>

      <div className="text-sm text-muted-foreground">
        {t.rich('created', {
          date: created,
          mono: (chunks) => <span className="font-mono">{chunks}</span>,
        })}
      </div>

      <EditProductForm id={product.id} sku={product.sku} name={product.name} />
    </div>
  );
}
