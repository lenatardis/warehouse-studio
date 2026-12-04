'use client';

import { useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useConfirm } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { deleteVariantAction, saveVariantAction } from '../actions';

type Pair = { key: string; value: string };
type Row = Pair & { id: number };

const MAX_ROWS = 8;
let nextRowId = 1;
const toRows = (pairs: Pair[]): Row[] =>
  (pairs.length ? pairs : [{ key: '', value: '' }]).map((p) => ({ ...p, id: nextRowId++ }));

/** The key/value editor in a native <dialog>, shared by "Add variant" and "Edit". */
function AttributesDialog({
  dialog,
  productId,
  variantId,
  title,
  rows,
  setRows,
  keySuggestions,
}: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  productId: number;
  variantId?: number;
  title: React.ReactNode;
  rows: Row[];
  setRows: (rows: Row[]) => void;
  keySuggestions: string[];
}) {
  const t = useTranslations('Variants');
  const router = useRouter();
  const uid = useId();
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const update = (id: number, patch: Partial<Pair>) =>
    setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const submit = () => {
    setError('');
    startTransition(async () => {
      const result = await saveVariantAction({
        productId,
        variantId,
        pairs: rows.map(({ key, value }) => ({ key, value })),
      });
      if (result.ok) {
        toast.success(result.message);
        dialog.current?.close();
        router.refresh();
      } else {
        setError(result.message);
      }
    });
  };

  return (
    <dialog
      ref={dialog}
      onClose={() => setError('')}
      aria-labelledby={`${uid}-title`}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/40"
    >
      <form action={submit} className="space-y-4 p-5">
        <div className="space-y-1">
          <h2 id={`${uid}-title`} className="text-lg font-semibold">
            {title}
          </h2>
          <p id={`${uid}-hint`} className="text-sm text-muted-foreground">
            {t('hint')}
          </p>
        </div>

        <datalist id={`${uid}-keys`}>
          {keySuggestions.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>

        <table className="w-full text-sm" aria-describedby={`${uid}-hint`}>
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="pr-2 pb-1 font-normal">{t('key')}</th>
              <th className="pr-2 pb-1 font-normal">{t('value')}</th>
              <th className="pb-1 font-normal">
                <span className="sr-only">{t('remove')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id}>
                <td className="pr-2 pb-2">
                  <Input
                    value={r.key}
                    onChange={(e) => update(r.id, { key: e.target.value })}
                    list={`${uid}-keys`}
                    maxLength={30}
                    placeholder={i === 0 ? t('keyPlaceholder') : undefined}
                    aria-label={t('keyN', { n: i + 1 })}
                    autoFocus={i === 0}
                  />
                </td>
                <td className="pr-2 pb-2">
                  <Input
                    value={r.value}
                    onChange={(e) => update(r.id, { value: e.target.value })}
                    maxLength={60}
                    placeholder={i === 0 && !r.key ? t('valuePlaceholder') : undefined}
                    aria-label={t('valueN', { n: i + 1 })}
                  />
                </td>
                <td className="pb-2">
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-9 px-2.5"
                    disabled={rows.length === 1}
                    onClick={() => setRows(rows.filter((x) => x.id !== r.id))}
                    aria-label={t('removeN', { n: i + 1 })}
                  >
                    ✕
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <Button
          type="button"
          variant="outline"
          className="h-8 px-2.5 text-xs"
          disabled={rows.length >= MAX_ROWS}
          onClick={() => setRows([...rows, ...toRows([{ key: '', value: '' }])])}
        >
          {t('addAttribute')}
        </Button>

        {error && (
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>
            {t('close')}
          </Button>
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? t('saving') : t('save')}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/** "Add variant" button + dialog. */
export function VariantDialog({
  productId,
  sku,
  keySuggestions,
}: {
  productId: number;
  sku: string;
  keySuggestions: string[];
}) {
  const t = useTranslations('Variants');
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Row[]>([]);

  const open = () => {
    // Start from the attribute names this product already uses.
    setRows(toRows(keySuggestions.slice(0, MAX_ROWS).map((key) => ({ key, value: '' }))));
    dialog.current?.showModal();
  };

  return (
    <>
      <Button type="button" onClick={open}>
        {t('add')}
      </Button>
      <AttributesDialog
        dialog={dialog}
        productId={productId}
        title={
          <>
            {t('addTitle')} · <span className="font-mono">{sku}</span>
          </>
        }
        rows={rows}
        setRows={setRows}
        keySuggestions={keySuggestions}
      />
    </>
  );
}

/** Edit / Delete buttons for one variant row. */
export function VariantActions({
  productId,
  sku,
  variantId,
  label,
  pairs,
  keySuggestions,
  blockedReason,
}: {
  productId: number;
  sku: string;
  variantId: number;
  label: string;
  pairs: Pair[];
  keySuggestions: string[];
  /** Why it can't be deleted (stock, history…), or null. The server checks again. */
  blockedReason: string | null;
}) {
  const t = useTranslations('Variants');
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [deleting, startDelete] = useTransition();

  const edit = () => {
    setRows(toRows(pairs));
    dialog.current?.showModal();
  };

  const [confirmDialog, ask] = useConfirm();
  const remove = async () => {
    if (blockedReason) {
      toast.error(blockedReason);
      return;
    }
    if (!(await ask({ title: t('confirmDelete', { label }), danger: true }))) return;
    startDelete(async () => {
      const result = await deleteVariantAction(productId, variantId);
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  };

  return (
    <>
      {confirmDialog}
      <div className="flex justify-end gap-1">
        <Button
          type="button"
          variant="outline"
          className="h-8 px-2.5 text-xs"
          onClick={edit}
          aria-label={`${t('edit')}: ${label}`}
        >
          {t('edit')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-8 px-2.5 text-xs"
          onClick={remove}
          disabled={deleting}
          aria-busy={deleting}
          aria-label={`${t('delete')}: ${label}`}
        >
          {t('delete')}
        </Button>
      </div>
      <AttributesDialog
        dialog={dialog}
        productId={productId}
        variantId={variantId}
        title={
          <>
            {t('editTitle')} · <span className="font-mono">{sku}</span>
          </>
        }
        rows={rows}
        setRows={setRows}
        keySuggestions={keySuggestions}
      />
    </>
  );
}
