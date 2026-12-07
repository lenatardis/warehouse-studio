'use client';

import { useActionState, useId, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createProduct, type ActionState } from './actions';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Category } from '@/generated/prisma/enums';

const initial: ActionState = { ok: false, message: '' };

/**
 * "Add a product": a button that opens the form in a dialog, so the products
 * page reads as a catalogue first. A new product opens on its own page,
 * where its variants are added.
 */
export function AddProductButton() {
  const t = useTranslations('AddProduct');
  const tc = useTranslations('Common');
  const tcat = useTranslations('Category');
  const router = useRouter();
  const uid = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(
    async (prev: ActionState, formData: FormData) => {
      const result = await createProduct(prev, formData);
      if (result.ok) {
        toast.success(result.message);
        dialog.current?.close();
        formRef.current?.reset();
        if (result.id) router.push(`/products/${result.id}`);
      }
      return result;
    },
    initial,
  );
  const field = (name: string) => `${uid}-${name}`;

  return (
    <>
      <Button type="button" onClick={() => dialog.current?.showModal()}>
        <Plus aria-hidden className="size-4" />
        {t('open')}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={field('title')}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/40"
      >
        <form ref={formRef} action={formAction} className="space-y-4 p-5">
          <div className="space-y-1">
            <h2 id={field('title')} className="text-lg font-semibold">
              {t('title')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('hint')}</p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={field('sku')}>{tc('sku')}</Label>
            <Input id={field('sku')} name="sku" placeholder="MED-133" />
          </div>

          <div className="grid gap-2">
            <Label htmlFor={field('name')}>{tc('name')}</Label>
            <Input id={field('name')} name="name" placeholder={t('namePlaceholder')} />
          </div>

          <div className="grid gap-2">
            <Label htmlFor={field('category')}>{t('category')}</Label>
            <select
              id={field('category')}
              name="category"
              defaultValue="MEDICINES"
              className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
            >
              {Object.values(Category).map((c) => (
                <option key={c} value={c}>
                  {tcat(c)}
                </option>
              ))}
            </select>
          </div>

          {!state.ok && !!state.message && (
            <p role="alert" className="text-sm text-rose-600">
              {state.message}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>
              {tc('cancel')}
            </Button>
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {pending ? t('submitting') : t('submit')}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
