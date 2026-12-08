'use client';

import { useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { useConfirm } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  attributeLabel,
  canonicalKey,
  FORM_VALUES,
  KNOWN_KEYS,
  localValue,
} from '@/lib/attribute-names';
import { deleteVariantAction, saveVariantAction } from '../actions';
import { RegisterPicker, type LinkedRegistration } from './RegisterPicker';

type Pair = { key: string; value: string };
/** `custom`: the name is typed (an attribute not in the list) rather than chosen. */
type Row = Pair & { id: number; custom: boolean };

const MAX_ROWS = 8;
const OTHER = '__other';
let nextRowId = 1;
/** Stored pairs → editable rows: canonical keys, values in the visitor's language. */
const toRows = (pairs: Pair[], locale: string): Row[] =>
  (pairs.length ? pairs : [{ key: '', value: '' }]).map((p) => ({
    key: p.key ? canonicalKey(p.key) : '',
    value: localValue(p.value, locale),
    id: nextRowId++,
    custom: false,
  }));

/** Attributes with an example value in the messages (Variants.examples). */
const EXAMPLES = ['strength', 'dose', 'form', 'volume', 'weight', 'size', 'pack', 'gauge'] as const;
const hasExample = (key: string): key is (typeof EXAMPLES)[number] =>
  (EXAMPLES as readonly string[]).includes(key);

const FIELD = 'h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm';

/** The key/value editor in a native <dialog>, shared by "Add variant" and "Edit". */
function AttributesDialog({
  dialog,
  productId,
  variantId,
  title,
  rows,
  setRows,
  keySuggestions,
  registration,
  setRegistration,
  registerHints,
}: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  productId: number;
  variantId?: number;
  title: React.ReactNode;
  rows: Row[];
  setRows: (rows: Row[]) => void;
  keySuggestions: string[];
  registration: LinkedRegistration;
  setRegistration: (r: LinkedRegistration) => void;
  registerHints: string[];
}) {
  const t = useTranslations('Variants');
  const router = useRouter();
  const uid = useId();
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const locale = useLocale();
  // Names this product already uses (canonical), offered after the standard ones.
  const keyOptions = keySuggestions.map(canonicalKey);

  const update = (id: number, patch: Partial<Row>) =>
    setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const submit = () => {
    setError('');
    startTransition(async () => {
      const result = await saveVariantAction({
        productId,
        variantId,
        pairs: rows.map(({ key, value }) => ({ key, value })),
        regNumber: registration?.regNumber ?? null,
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

        <datalist id={`${uid}-forms`}>
          {FORM_VALUES.map((v) => (
            <option key={v} value={localValue(v, locale)} />
          ))}
        </datalist>

        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 text-sm">
          <span id={`${uid}-key`} className="text-xs text-muted-foreground">
            {t('key')}
          </span>
          <span id={`${uid}-value`} className="text-xs text-muted-foreground">
            {t('value')}
          </span>
          <span />
          {rows.map((r, i) => {
            // Each attribute once per variant: names used by other rows are greyed out.
            const usedElsewhere = new Set(rows.filter((x) => x.id !== r.id).map((x) => x.key));
            const options = [...new Set([...KNOWN_KEYS, ...keyOptions, ...(r.key ? [r.key] : [])])];
            const example = hasExample(r.key) ? t(`examples.${r.key}`) : undefined;
            return (
              <div key={r.id} className="contents">
                {r.custom ? (
                  <Input
                    value={r.key}
                    onChange={(e) => update(r.id, { key: e.target.value })}
                    maxLength={30}
                    placeholder={t('customKey')}
                    aria-label={t('keyN', { n: i + 1 })}
                    autoFocus
                  />
                ) : (
                  <select
                    value={r.key}
                    onChange={(e) =>
                      e.target.value === OTHER
                        ? update(r.id, { key: '', custom: true })
                        : update(r.id, { key: e.target.value })
                    }
                    aria-label={t('keyN', { n: i + 1 })}
                    className={FIELD}
                  >
                    <option value="" disabled>
                      {t('chooseKey')}
                    </option>
                    {options.map((k) => (
                      <option key={k} value={k} disabled={usedElsewhere.has(k)}>
                        {attributeLabel(k, locale)}
                      </option>
                    ))}
                    <option value={OTHER}>{t('otherKey')}</option>
                  </select>
                )}
                <Input
                  value={r.value}
                  onChange={(e) => update(r.id, { value: e.target.value })}
                  maxLength={60}
                  list={r.key === 'form' ? `${uid}-forms` : undefined}
                  placeholder={example}
                  aria-label={t('valueN', { n: i + 1 })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9 px-2.5"
                  disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((x) => x.id !== r.id))}
                  aria-label={t('removeN', { n: i + 1 })}
                >
                  <X aria-hidden className="size-4" />
                </Button>
              </div>
            );
          })}
        </div>

        <Button
          type="button"
          variant="outline"
          className="h-8 px-2.5 text-xs"
          disabled={rows.length >= MAX_ROWS}
          onClick={() => setRows([...rows, ...toRows([{ key: '', value: '' }], locale)])}
        >
          {t('addAttribute')}
        </Button>

        <RegisterPicker
          value={registration}
          onChange={setRegistration}
          suggestions={registerHints}
        />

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
  registerHints,
}: {
  productId: number;
  sku: string;
  keySuggestions: string[];
  registerHints: string[];
}) {
  const t = useTranslations('Variants');
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [registration, setRegistration] = useState<LinkedRegistration>(null);

  const open = () => {
    setRegistration(null);
    // Start from the attribute names this product already uses.
    setRows(
      toRows(
        keySuggestions.slice(0, MAX_ROWS).map((key) => ({ key, value: '' })),
        locale,
      ),
    );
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
        registration={registration}
        setRegistration={setRegistration}
        registerHints={registerHints}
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
  linked,
  registerHints,
}: {
  productId: number;
  sku: string;
  variantId: number;
  label: string;
  pairs: Pair[];
  keySuggestions: string[];
  /** Its current registration in the State Register of Medicines. */
  linked: LinkedRegistration;
  /** Why it can't be deleted (stock, history…), or null. The server checks again. */
  blockedReason: string | null;
  registerHints: string[];
}) {
  const t = useTranslations('Variants');
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [registration, setRegistration] = useState<LinkedRegistration>(null);
  const [deleting, startDelete] = useTransition();

  const locale = useLocale();
  const edit = () => {
    setRows(toRows(pairs, locale));
    setRegistration(linked);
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
        registration={registration}
        setRegistration={setRegistration}
        registerHints={registerHints}
      />
    </>
  );
}
