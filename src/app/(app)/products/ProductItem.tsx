'use client';

import { useActionState, useState } from 'react';
import { updateProduct, deleteProduct, type ActionState } from './actions';
import { toast } from 'sonner';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useConfirm } from '@/components/ConfirmDialog';
import { ChevronRight, CircleAlert, Pencil, Snowflake, Trash2 } from 'lucide-react';

type P = { id: number; sku: string; name: string; rx: boolean; storage: 'ROOM' | 'COLD' };
const initial: ActionState = { ok: false, message: '' };

export function ProductItem({
  p,
  label,
  category,
  editable,
  registerIssue = false,
}: {
  p: P;
  /** The name in the visitor's language. */
  label: string;
  /** Translated category name. */
  category: string;
  editable: boolean;
  /** Disagrees with the State Register of Medicines (see the product page). */
  registerIssue?: boolean;
}) {
  const ts = useTranslations('Storage');
  const tr = useTranslations('Register');
  const t = useTranslations('Common');
  const tp = useTranslations('Products');
  const [editing, setEditing] = useState(false);
  const [confirmDialog, ask] = useConfirm();
  // React to the result inside the action itself: no effect, no extra render.
  const [, formAction, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await updateProduct(prev, formData);
    if (result.ok) {
      toast.success(result.message);
      setEditing(false);
    } else {
      toast.error(result.message);
    }
    return result;
  }, initial);

  return (
    <li
      className={
        editing
          ? 'flex items-center justify-between gap-3 px-3 py-2'
          : 'group row-link flex items-center justify-between gap-3 rounded-md px-3 py-2'
      }
    >
      {editing ? (
        <form action={formAction} className="flex flex-1 items-end gap-3">
          <input type="hidden" name="id" value={p.id} />
          <div className="grid gap-1">
            <Label htmlFor={`sku-${p.id}`}>{t('sku')}</Label>
            <Input id={`sku-${p.id}`} name="sku" defaultValue={p.sku} className="md:w-40" />
          </div>
          <div className="grid flex-1 gap-1">
            <Label htmlFor={`name-${p.id}`}>{t('name')}</Label>
            <Input id={`name-${p.id}`} name="name" defaultValue={p.name} />
          </div>
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {t('save')}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
            {t('cancel')}
          </Button>
        </form>
      ) : (
        <>
          <div className="flex flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <Link href={`/products/${p.id}`} className="row-target">
              <span className="font-mono">{p.sku}</span> - {label}
            </Link>
            <span className="text-xs text-muted-foreground">{category}</span>
            {p.rx && (
              <span
                title={tp('rxLong')}
                className="rounded bg-violet-100 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-violet-900"
              >
                Rx
              </span>
            )}
            {registerIssue && (
              <span
                title={tr('listIssueLong')}
                className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-amber-900"
              >
                <CircleAlert aria-hidden className="size-3" />
                {tr('listIssue')}
              </span>
            )}
            {p.storage === 'COLD' && (
              <span
                title={ts('COLD_long')}
                className="inline-flex items-center gap-1 rounded bg-sky-100 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-sky-900"
              >
                <Snowflake aria-hidden className="size-3" />
                {ts('COLD')}
              </span>
            )}
          </div>
          <div className={editable ? 'row-above flex gap-1' : 'hidden'}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${t('edit')}: ${p.sku}`}
              title={t('edit')}
              className="text-muted-foreground hover:bg-hover hover:text-primary"
              onClick={() => setEditing(true)}
            >
              <Pencil aria-hidden className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${t('delete')}: ${p.sku}`}
              title={t('delete')}
              className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={async () => {
                if (!(await ask({ title: tp('confirmDelete'), danger: true }))) return;
                const result = await deleteProduct(p.id);
                if (result.ok) toast.success(result.message);
                else toast.error(result.message);
              }}
            >
              <Trash2 aria-hidden className="size-4" />
            </Button>
            {confirmDialog}
          </div>
          <ChevronRight
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-primary"
          />
        </>
      )}
    </li>
  );
}
