'use client';

import { useId, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SupplierForm } from './SupplierForm';

/** "Add a supplier": the form opens in a dialog, so the page reads as a list first. */
export function AddSupplierButton() {
  const t = useTranslations('Suppliers');
  const uid = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();

  return (
    <>
      <Button type="button" onClick={() => dialog.current?.showModal()}>
        <Plus aria-hidden className="size-4" />
        {t('add')}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={`${uid}-title`}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/40"
      >
        <div className="space-y-4 p-5">
          <div className="space-y-1">
            <h2 id={`${uid}-title`} className="text-lg font-semibold">
              {t('addTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('addHint')}</p>
          </div>
          <SupplierForm inDialog={{ onDone: close }} />
        </div>
      </dialog>
    </>
  );
}
