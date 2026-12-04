'use client';

import { useActionState, useEffect, useRef } from 'react';
import { createProduct, type ActionState } from './actions';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Category } from '@/generated/prisma/enums';

const initial: ActionState = { ok: false, message: '' };

export function AddProductForm() {
  const t = useTranslations('AddProduct');
  const tc = useTranslations('Common');
  const tcat = useTranslations('Category');
  const [state, formAction, pending] = useActionState(createProduct, initial);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!state.message) return;
    if (state.ok) toast.success(state.message);
    else toast.error(state.message);
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="grid items-end gap-4 md:grid-cols-[10rem_minmax(0,22rem)_17rem_auto]"
    >
      <div className="grid gap-2">
        <Label htmlFor="sku">{tc('sku')}</Label>
        <Input id="sku" name="sku" placeholder="PARA-500-20" />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="name">{tc('name')}</Label>
        <Input id="name" name="name" placeholder={t('namePlaceholder')} />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="category">{t('category')}</Label>
        <select
          id="category"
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

      <Button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        size="lg"
        className="shadow-sm md:justify-self-start"
      >
        {pending ? t('submitting') : t('submit')}
      </Button>

      {!!state.message && (
        <p className={`text-sm md:col-span-4 ${state.ok ? 'text-emerald-600' : 'text-rose-600'}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
