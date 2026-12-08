'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { applyRegisterRxAction } from '../actions';

/** "Use the register's value" for the product's Rx flag. */
export function ApplyRegisterRx({ productId }: { productId: number }) {
  const t = useTranslations('Register');
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-busy={pending}
      onClick={() =>
        start(async () => {
          const r = await applyRegisterRxAction(productId);
          if (r.ok) {
            toast.success(r.message);
            router.refresh();
          } else toast.error(r.message);
        })
      }
      className="ml-1 rounded border border-amber-300 bg-background px-2 py-0.5 text-xs font-medium text-amber-900 hover:bg-amber-50"
    >
      {t('applyRx')}
    </button>
  );
}
