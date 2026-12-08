'use client';

import { useActionState, useEffect, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { updateProduct, deleteProduct, type ActionState } from '../actions';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Category, Storage, UnitOfMeasure } from '@/generated/prisma/enums';

const SELECT = 'h-9 rounded-md border bg-background px-2 text-sm';

const initial: ActionState = { ok: false, message: '' };

export function EditProductForm({
  id,
  sku,
  name,
  nameUk,
  category,
  storage,
  uom,
  rx,
  rxFromRegister,
}: {
  id: number;
  sku: string;
  name: string;
  nameUk: string;
  category: Category;
  storage: Storage;
  uom: UnitOfMeasure;
  rx: boolean;
  /** Set when the linked registrations agree: the box follows the register. */
  rxFromRegister: boolean | null;
}) {
  const t = useTranslations('Common');
  const tp = useTranslations('Products');
  const tpp = useTranslations('ProductPage');
  const tcat = useTranslations('Category');
  const tst = useTranslations('Storage');
  const tu = useTranslations('Units');
  const [state, formAction, pending] = useActionState(updateProduct, initial);
  const router = useRouter();
  const [deleting, startDelete] = useTransition();

  const [confirmDialog, ask] = useConfirm();
  const remove = async () => {
    if (!(await ask({ title: tp('confirmDelete'), danger: true }))) return;
    startDelete(async () => {
      const result = await deleteProduct(id);
      if (result.ok) {
        toast.success(result.message);
        router.push('/products');
      } else {
        toast.error(result.message);
      }
    });
  };

  useEffect(() => {
    if (!state.message) return;
    if (state.ok) toast.success(state.message);
    else toast.error(state.message);
  }, [state]);

  return (
    <div className="space-y-4">
      {confirmDialog}
      <form action={formAction} className="grid max-w-xl gap-4">
        <input type="hidden" name="id" value={id} />

        <div className="grid gap-2">
          <Label htmlFor="sku">{t('sku')}</Label>
          <Input id="sku" name="sku" defaultValue={sku} aria-describedby="sku-hint" />
          <p id="sku-hint" className="text-xs text-muted-foreground">
            {tpp('skuHint')}
          </p>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="name">{t('name')}</Label>
          <Input id="name" name="name" defaultValue={name} />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="nameUk">{tp('nameUk')}</Label>
          <Input id="nameUk" name="nameUk" defaultValue={nameUk} lang="uk" />
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_1.3fr_1fr]">
          <div className="grid gap-2">
            <Label htmlFor="category">{tp('category')}</Label>
            <select id="category" name="category" defaultValue={category} className={SELECT}>
              {Object.values(Category).map((c) => (
                <option key={c} value={c}>
                  {tcat(c)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="storage">{tp('storage')}</Label>
            <select id="storage" name="storage" defaultValue={storage} className={SELECT}>
              {Object.values(Storage).map((s) => (
                <option key={s} value={s}>
                  {tst(`${s}_long`)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="uom">{tp('uom')}</Label>
            <select id="uom" name="uom" defaultValue={uom} className={SELECT}>
              {Object.values(UnitOfMeasure).map((u) => (
                <option key={u} value={u}>
                  {tu(u)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-1">
          <label className="flex items-center gap-2 text-sm">
            {/* A disabled box isn't submitted: the server sets the register's value itself. */}
            <input
              key={String(rxFromRegister)}
              type="checkbox"
              name="rx"
              defaultChecked={rxFromRegister ?? rx}
              disabled={rxFromRegister !== null}
              aria-describedby="rx-hint"
              className="size-4"
            />
            {tp('rxLong')}
          </label>
          <p id="rx-hint" className="text-xs text-muted-foreground">
            {rxFromRegister === null ? tpp('rxManual') : tpp('rxFromRegister')}
            {rxFromRegister !== null && rxFromRegister !== rx && ` ${tpp('rxPending')}`}
          </p>
        </div>

        <div className="flex gap-2">
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? t('saving') : t('save')}
          </Button>

          <Button
            type="button"
            variant="destructive"
            onClick={remove}
            disabled={deleting}
            aria-busy={deleting}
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
