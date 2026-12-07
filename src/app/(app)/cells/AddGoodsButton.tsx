'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { PackagePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ConfirmDialog';

/**
 * New goods only come into a cell through a receipt. The button says so, then
 * opens a new receipt with this cell already on its first line.
 */
export function AddGoodsButton({ cellId }: { cellId: number }) {
  const t = useTranslations('CellPage');
  const router = useRouter();
  const [dialog, ask] = useConfirm();

  const onClick = async () => {
    const ok = await ask({
      title: t('addGoodsTitle'),
      summary: t('addGoodsSummary'),
      confirmLabel: t('addGoodsConfirm'),
    });
    if (ok) router.push(`/receipts/new?cell=${cellId}`);
  };

  return (
    <>
      <Button type="button" onClick={() => void onClick()}>
        <PackagePlus aria-hidden className="size-4" />
        {t('addGoods')}
      </Button>
      {dialog}
    </>
  );
}
