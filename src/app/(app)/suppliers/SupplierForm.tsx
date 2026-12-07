'use client';

import { useActionState, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ActionState } from '@/app/(app)/products/actions';
import { createSupplier, updateSupplier } from './actions';

type Supplier = {
  id: number;
  name: string;
  nameUk: string | null;
  contact: string | null;
  notes: string | null;
};
const initial: ActionState = { ok: false, message: '' };

/**
 * Create form (no `supplier`) or edit form (with `supplier`). In the "Add a
 * supplier" dialog it's one column, with Cancel, and closes on success.
 */
export function SupplierForm({
  supplier,
  inDialog,
}: {
  supplier?: Supplier;
  inDialog?: { onDone: () => void };
}) {
  const t = useTranslations('Suppliers');
  const tc = useTranslations('Common');
  const formRef = useRef<HTMLFormElement>(null);
  const action = supplier ? updateSupplier : createSupplier;

  // React to the result inside the action: no effect needed.
  const [state, formAction, pending] = useActionState(
    async (prev: ActionState, formData: FormData) => {
      const result = await action(prev, formData);
      if (result.ok) {
        toast.success(result.message);
        if (!supplier) formRef.current?.reset();
        inDialog?.onDone();
      } else {
        toast.error(result.message);
      }
      return result;
    },
    initial,
  );

  return (
    <form
      ref={formRef}
      action={formAction}
      className={inDialog ? 'grid gap-4' : 'grid gap-4 md:grid-cols-2'}
    >
      {supplier && <input type="hidden" name="id" value={supplier.id} />}
      <div className="grid gap-2">
        <Label htmlFor="supplier-name">{t('name')}</Label>
        <Input
          id="supplier-name"
          name="name"
          required
          maxLength={120}
          defaultValue={supplier?.name}
          placeholder={t('namePlaceholder')}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="supplier-name-uk">{t('nameUk')}</Label>
        <Input
          id="supplier-name-uk"
          name="nameUk"
          lang="uk"
          maxLength={120}
          defaultValue={supplier?.nameUk ?? ''}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="supplier-contact">{t('contact')}</Label>
        <Input
          id="supplier-contact"
          name="contact"
          maxLength={200}
          defaultValue={supplier?.contact ?? ''}
          placeholder={t('contactPlaceholder')}
        />
      </div>
      {supplier && (
        <div className="grid gap-2 md:col-span-2">
          <Label htmlFor="supplier-notes">{t('notes')}</Label>
          <textarea
            id="supplier-notes"
            name="notes"
            maxLength={1000}
            rows={3}
            defaultValue={supplier.notes ?? ''}
            className="rounded-md border bg-transparent px-3 py-2 text-sm"
          />
        </div>
      )}
      <div
        className={
          inDialog
            ? 'flex flex-row-reverse flex-wrap items-center gap-2 pt-1'
            : 'flex items-center gap-3 md:col-span-2'
        }
      >
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {supplier ? (pending ? tc('saving') : tc('save')) : pending ? t('adding') : t('add')}
        </Button>
        {inDialog && (
          <Button type="button" variant="ghost" onClick={inDialog.onDone}>
            {tc('cancel')}
          </Button>
        )}
        {!state.ok && state.message && (
          <p role="alert" className="text-sm text-rose-600">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
