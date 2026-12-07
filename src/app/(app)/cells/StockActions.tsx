'use client';

import { useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { stockAction } from './actions';
import { ScanLine } from 'lucide-react';
import { ScanDialog } from '@/components/scan/ScanDialog';
import { parseScan } from '@/lib/scan-codes';
import { InfoTip } from '@/components/InfoTip';

type Op = 'pick' | 'move' | 'adjust';
const FIELD = 'h-9 w-full rounded-md border bg-background px-2 text-sm';

export function StockActions({
  lotId,
  cellId,
  cellCode,
  warehouse,
  sku,
  name,
  label,
  available,
  unit,
  cells,
}: {
  lotId: number;
  cellId: number;
  cellCode: string;
  /** The cell's warehouse code: a scanned target cell must be in it too. */
  warehouse: string;
  sku: string;
  /** The product's name, where the page doesn't already show it. */
  name?: string;
  /** Variant attributes and lot, shown in the dialog title. */
  label: string;
  available: number;
  unit: string;
  /** Other cells with the same storage condition and their free room, for Move. */
  cells: { id: number; code: string; free: number }[];
}) {
  const t = useTranslations('Stock');
  const tt = useTranslations('Tips');
  const format = useFormatter();
  const router = useRouter();
  const uid = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [op, setOp] = useState<Op>('pick');
  const [error, setError] = useState('');
  const [direction, setDirection] = useState<'add' | 'remove'>('remove');
  const [pending, startTransition] = useTransition();
  const [toCell, setToCell] = useState('');
  const [scanning, setScanning] = useState(false);
  const ts = useTranslations('Scan');

  /** A scanned shelf label → the Move target, if it's a cell this stock may go to. */
  const scanTarget = (text: string) => {
    const target = parseScan(text);
    if (target?.kind !== 'cell') return ts('notACell');
    const cell = cells.find((c) => c.code === target.code);
    if (target.warehouse !== warehouse || !cell) return ts('cellNotAllowed', { cell: target.code });
    setToCell(String(cell.id));
    return null;
  };

  const open = (next: Op) => {
    setOp(next);
    setError('');
    setToCell('');
    dialog.current?.showModal();
  };

  const submit = (formData: FormData) => {
    const get = (k: string) => String(formData.get(k) ?? '');
    setError('');
    startTransition(async () => {
      const base = { lotId, cellId, qty: get('qty'), note: get('note') };
      const result = await stockAction(
        op === 'pick'
          ? { op, ...base }
          : op === 'move'
            ? { op, ...base, toCellId: get('toCellId') }
            : { op, ...base, direction },
      );
      if (result.ok) {
        toast.success(result.message);
        dialog.current?.close();
        router.refresh();
      } else {
        setError(result.message);
      }
    });
  };

  const titles: Record<Op, string> = { pick: t('pick'), move: t('move'), adjust: t('adjust') };

  return (
    <>
      <div className="flex justify-end gap-1">
        {(['pick', 'move', 'adjust'] as const).map((o) => (
          <Button
            key={o}
            type="button"
            variant="outline"
            className="h-8 px-2.5 text-xs"
            onClick={() => open(o)}
            aria-label={`${titles[o]}: ${t('actionsFor', { sku, cell: cellCode })} · ${label}`}
          >
            {titles[o]}
          </Button>
        ))}
      </div>

      <dialog
        ref={dialog}
        aria-labelledby={`${uid}-title`}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/40"
      >
        {/* key: a fresh form (empty fields) every time the operation changes */}
        <form key={op} action={submit} className="space-y-4 p-5">
          <div className="space-y-1">
            <h2 id={`${uid}-title`} className="text-lg font-semibold">
              {titles[op]} · <span className="font-mono">{sku}</span>
              {name && ` - ${name}`}
            </h2>
            <p className="text-sm text-muted-foreground">
              {label} · {cellCode} ·{' '}
              {t('available', { qty: `${format.number(available)} ${unit}` })}
            </p>
          </div>

          {op === 'adjust' && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t('change')}</legend>
              <div className="flex gap-4 text-sm">
                {(['remove', 'add'] as const).map((d) => (
                  <label key={d} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="direction"
                      checked={direction === d}
                      onChange={() => setDirection(d)}
                    />
                    {t(d)}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="grid gap-2">
            <Label htmlFor={`${uid}-qty`}>
              {t('qty')}, {unit}
            </Label>
            <Input
              id={`${uid}-qty`}
              name="qty"
              type="number"
              inputMode="numeric"
              min={1}
              max={op === 'adjust' && direction === 'add' ? undefined : available}
              step={1}
              required
              autoFocus
            />
          </div>

          {op === 'move' && (
            <div className="grid gap-2">
              <div className="flex h-3.5 items-center gap-1">
                <Label htmlFor={`${uid}-to`}>{t('toCell')}</Label>
                <InfoTip inline>{tt('moveTo')}</InfoTip>
              </div>
              <div className="flex gap-2">
                <select
                  id={`${uid}-to`}
                  name="toCellId"
                  required
                  className={FIELD}
                  value={toCell}
                  onChange={(e) => setToCell(e.target.value)}
                >
                  <option value="" disabled>
                    {t('chooseCell')}
                  </option>
                  {cells.map((c) => (
                    <option key={c.id} value={c.id} disabled={c.free <= 0}>
                      {t('cellFree', { code: c.code, free: format.number(Math.max(0, c.free)) })}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setScanning(true)}
                  aria-label={ts('scanCell')}
                  title={ts('scanCell')}
                >
                  <ScanLine aria-hidden className="size-4" />
                </Button>
              </div>
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor={`${uid}-note`}>
              {op === 'pick' ? t('orderNo') : op === 'move' ? t('moveNote') : t('reason')}
            </Label>
            <Input
              id={`${uid}-note`}
              name="note"
              maxLength={200}
              required={op === 'adjust'}
              list={op === 'adjust' ? `${uid}-reasons` : undefined}
              aria-describedby={op === 'adjust' ? `${uid}-note-hint` : undefined}
            />
            {op === 'adjust' && (
              <>
                <datalist id={`${uid}-reasons`}>
                  {(['r1', 'r2', 'r3'] as const)
                    .map((k) => t(`suggestions.${direction}.${k}`))
                    .map((r) => (
                      <option key={r} value={r} />
                    ))}
                </datalist>
                <p id={`${uid}-note-hint`} className="text-xs text-muted-foreground">
                  {t('reasonHint')}
                </p>
              </>
            )}
          </div>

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
              {pending
                ? t('working')
                : op === 'pick'
                  ? t('submitPick')
                  : op === 'move'
                    ? t('submitMove')
                    : t('submitAdjust')}
            </Button>
          </div>
        </form>
      </dialog>
      <ScanDialog
        open={scanning}
        title={ts('scanCell')}
        onClose={() => setScanning(false)}
        onCode={scanTarget}
      />
    </>
  );
}
