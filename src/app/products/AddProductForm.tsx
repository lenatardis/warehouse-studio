'use client';

import { useActionState, useEffect, useRef } from 'react';
import { createProduct, type ActionState } from './actions';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

const initial: ActionState = { ok: false, message: '' };

export function AddProductForm() {
  const t = useTranslations('AddProduct');
  const tc = useTranslations('Common');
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
      className="grid items-end gap-4 md:grid-cols-[160px_1fr_auto]"
    >
      <div className="grid gap-2">
        <Label htmlFor="sku">{tc('sku')}</Label>
        <Input id="sku" name="sku" placeholder="SKU-001" />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="name">{tc('name')}</Label>
        <Input id="name" name="name" placeholder={t('namePlaceholder')} />
      </div>

      <Button type="submit" disabled={pending} aria-busy={pending} size="lg" className="shadow-sm">
        {pending ? t('submitting') : t('submit')}
      </Button>

      {!!state.message && (
        <p className={`text-sm md:col-span-3 ${state.ok ? 'text-emerald-600' : 'text-rose-600'}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
