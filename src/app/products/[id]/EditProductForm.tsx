'use client';

import { useActionState, useEffect } from 'react';
import { updateProduct, deleteProduct, type ActionState } from '../actions';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

const initial: ActionState = { ok: false, message: '' };

export function EditProductForm({ id, sku, name }: { id: number; sku: string; name: string }) {
  const t = useTranslations('Common');
  const tp = useTranslations('Products');
  const [state, formAction, pending] = useActionState(updateProduct, initial);

  useEffect(() => {
    if (!state.message) return;
    if (state.ok) toast.success(state.message);
    else toast.error(state.message);
  }, [state]);

  return (
    <div className="space-y-4">
      <form action={formAction} className="grid max-w-xl gap-4">
        <input type="hidden" name="id" value={id} />

        <div className="grid gap-2">
          <Label htmlFor="sku">{t('sku')}</Label>
          <Input id="sku" name="sku" defaultValue={sku} />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="name">{t('name')}</Label>
          <Input id="name" name="name" defaultValue={name} />
        </div>

        <div className="flex gap-2">
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? t('saving') : t('save')}
          </Button>

          <Button
            variant="destructive"
            formAction={deleteProduct.bind(null, id)}
            onClick={(e) => {
              if (!confirm(tp('confirmDelete'))) e.preventDefault();
            }}
          >
            {t('delete')}
          </Button>
        </div>

        {!!state.message && (
          <p className={`text-sm ${state.ok ? 'text-emerald-600' : 'text-rose-600'}`}>
            {state.message}
          </p>
        )}
      </form>
    </div>
  );
}
