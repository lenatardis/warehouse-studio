'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ConfirmDialog';
import { cancelReceiptAction } from './actions';

export function CancelReceiptButton({ id, number }: { id: number; number: string }) {
  const t = useTranslations('Receipt');
  const router = useRouter();
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const [confirmDialog, ask] = useConfirm();
  const cancel = async () => {
    const ok = await ask({
      title: t('cancelDialog.title', { number }),
      points: (['stock', 'picked', 'payments', 'kept'] as const).map((k) => t(`cancelDialog.${k}`)),
      danger: true,
      confirmLabel: t('cancelDialog.confirm'),
      backLabel: t('cancelDialog.back'),
    });
    if (!ok) return;
    setError('');
    startTransition(async () => {
      const result = await cancelReceiptAction(id);
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else {
        setError(result.message);
      }
    });
  };

  return (
    <div className="space-y-2">
      {confirmDialog}
      <Button
        type="button"
        variant="destructive"
        onClick={cancel}
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? t('cancelling') : t('cancel')}
      </Button>
      {error && (
        <p role="alert" className="max-w-2xl text-sm text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
