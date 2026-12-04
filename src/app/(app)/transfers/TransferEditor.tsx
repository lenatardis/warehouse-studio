'use client';

import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { ConfirmDialog, useConfirm } from '@/components/ConfirmDialog';
import type { TransferOptions } from './data';
import {
  deleteTransferAction,
  saveTransfer,
  shipTransferAction,
  type TransferInput,
} from './actions';

const FIELD = 'h-9 w-full rounded-md border bg-background px-2 text-sm';
type Line = { key: string; stock: string; qty: string };
export type TransferValue = {
  fromWarehouseId: string;
  toWarehouseId: string;
  comment: string;
  lines: Line[];
};

let nextKey = 0;
const newLine = (): Line => ({ key: `t${nextKey++}`, stock: '', qty: '' });
const snapshot = (v: TransferValue) =>
  JSON.stringify({ ...v, lines: v.lines.map(({ stock, qty }) => ({ stock, qty })) });

/** The draft editor: which lots leave which cells, and how many. */
export function TransferEditor({
  id,
  initial,
  options,
}: {
  /** Undefined for a new transfer. */
  id?: number;
  initial: TransferValue;
  options: TransferOptions;
}) {
  const t = useTranslations('Transfers');
  const tu = useTranslations('Units');
  const format = useFormatter();
  const router = useRouter();
  const uid = useId();
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(() => snapshot(initial));
  const [notice, setNotice] = useState('');
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<'save' | 'ship' | 'delete' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const dirty = snapshot(value) !== saved;

  const stockByKey = new Map(options.stock.map((s) => [s.key, s]));
  const available = options.stock.filter((s) => String(s.warehouseId) === value.fromWarehouseId);
  // Several lines can take from the same lot in the same cell: what's left for each.
  const taken = new Map<string, number>();
  for (const l of value.lines)
    if (l.stock && /^\d+$/.test(l.qty))
      taken.set(l.stock, (taken.get(l.stock) ?? 0) + Number(l.qty));

  const set = (patch: Partial<TransferValue>) => {
    setNotice('');
    setValue((v) => ({ ...v, ...patch }));
  };
  const setLine = (key: string, patch: Partial<Line>) =>
    set({ lines: value.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });
  const setFrom = (fromWarehouseId: string) =>
    // Lines are stock of the source warehouse: changing it starts them over.
    set({
      fromWarehouseId,
      toWarehouseId:
        value.toWarehouseId === fromWarehouseId
          ? String(options.warehouses.find((w) => String(w.id) !== fromWarehouseId)?.id ?? '')
          : value.toWarehouseId,
      lines: [newLine()],
    });

  const toInput = (): TransferInput => ({
    fromWarehouseId: value.fromWarehouseId,
    toWarehouseId: value.toWarehouseId,
    comment: value.comment,
    lines: value.lines
      .filter((l) => l.stock || l.qty)
      .map((l) => {
        const s = stockByKey.get(l.stock);
        return { lotId: String(s?.lotId ?? ''), fromCellId: String(s?.cellId ?? ''), qty: l.qty };
      }),
  });

  const save = () => {
    if (!dirty) return toast.info(t('noChanges'));
    setBusy('save');
    startTransition(async () => {
      const r = await saveTransfer(toInput(), id);
      setBusy(null);
      if (!r.ok) return setNotice(r.message);
      toast.success(r.message);
      if (id === undefined && r.id) router.push(`/transfers/${r.id}`);
      else {
        setSaved(snapshot(value));
        router.refresh();
      }
    });
  };

  const warehouseName = (wid: string) =>
    options.warehouses.find((w) => String(w.id) === wid)?.name ?? '-';
  const filledLines = value.lines.filter((l) => l.stock && /^\d+$/.test(l.qty));

  /** Ship: ask first (see ConfirmDialog); lines over what a cell holds are flagged here. */
  const ship = () => {
    if (filledLines.length === 0) return setNotice(t('errors.noLines'));
    if ([...taken].some(([key, qty]) => qty > (stockByKey.get(key)?.qty ?? 0)))
      return setNotice(t('fixQuantities'));
    setNotice('');
    setConfirming(true);
  };

  /** Confirmed: save first if needed (a new or changed transfer), then ship. */
  const confirmShip = () => {
    setConfirming(false);
    setBusy('ship');
    startTransition(async () => {
      let shipId = id;
      if (id === undefined || dirty) {
        const saved = await saveTransfer(toInput(), id);
        if (!saved.ok || !saved.id) {
          setBusy(null);
          return setNotice(saved.message);
        }
        shipId = saved.id;
        setSaved(snapshot(value));
      }
      const r = await shipTransferAction(shipId!);
      setBusy(null);
      if (r.ok) {
        toast.success(r.message);
        if (id === undefined) router.push(`/transfers/${shipId}`);
        else router.refresh();
      } else if (id === undefined) {
        // Saved as a draft but not shipped: open the draft and say why.
        toast.error(r.message, { duration: 10_000 });
        router.push(`/transfers/${shipId}`);
      } else setNotice(r.message);
    });
  };

  const [confirmDialog, ask] = useConfirm();
  const remove = async () => {
    if (id === undefined || !(await ask({ title: t('confirmDelete'), danger: true }))) return;
    setBusy('delete');
    startTransition(async () => {
      const r = await deleteTransferAction(id); // redirects on success
      setBusy(null);
      if (!r.ok) setNotice(r.message);
    });
  };

  const field = (name: string) => `${uid}-${name}`;
  const day = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: 'UTC' });

  return (
    <div className="space-y-8">
      <section className="grid panel gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid gap-2">
          <Label htmlFor={field('from')}>{t('from')}</Label>
          <select
            id={field('from')}
            className={FIELD}
            value={value.fromWarehouseId}
            onChange={(e) => setFrom(e.target.value)}
          >
            {options.warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor={field('to')}>{t('to')}</Label>
          <select
            id={field('to')}
            className={FIELD}
            value={value.toWarehouseId}
            onChange={(e) => set({ toWarehouseId: e.target.value })}
          >
            {options.warehouses
              .filter((w) => String(w.id) !== value.fromWarehouseId)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
          </select>
        </div>
        <div className="grid gap-2 sm:col-span-2 lg:col-span-1">
          <Label htmlFor={field('comment')}>{t('comment')}</Label>
          <Input
            id={field('comment')}
            value={value.comment}
            maxLength={500}
            onChange={(e) => set({ comment: e.target.value })}
          />
        </div>
      </section>

      <section className="panel space-y-3">
        <h2 className="text-lg font-semibold">{t('lines')}</h2>
        <p className="text-sm text-muted-foreground">{t('linesHint')}</p>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="w-8 py-2 pr-2 font-normal">#</th>
                <th className="py-2 pr-2 font-normal">{t('colStock')}</th>
                <th className="w-36 py-2 pr-2 font-normal">{t('colQty')}</th>
                <th className="w-10 py-2" />
              </tr>
            </thead>
            <tbody>
              {value.lines.map((l, i) => {
                const n = i + 1;
                const s = stockByKey.get(l.stock);
                const over = s ? (taken.get(l.stock) ?? 0) - s.qty : 0;
                return (
                  <tr key={l.key} className="border-b align-top last:border-0">
                    <td className="py-2 pt-4 pr-2 text-muted-foreground tabular-nums">{n}</td>
                    <td className="py-2 pr-2">
                      <select
                        aria-label={`${t('colStock')} ${n}`}
                        className={FIELD}
                        value={l.stock}
                        onChange={(e) => setLine(l.key, { stock: e.target.value })}
                      >
                        <option value="">{t('chooseStock')}</option>
                        {available.map((o) => (
                          <option key={o.key} value={o.key}>
                            {t('stockOption', {
                              sku: o.sku,
                              variant: o.variant,
                              lot: o.lot,
                              date: day(o.expiresAt),
                              cell: o.cell,
                              qty: `${format.number(o.qty)} ${tu(o.uom)}`,
                            })}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      <div className="flex items-center gap-1">
                        <Input
                          aria-label={`${t('colQty')} ${n}`}
                          inputMode="numeric"
                          value={l.qty}
                          aria-invalid={over > 0}
                          className={cn('text-right tabular-nums', over > 0 && 'border-rose-500')}
                          onChange={(e) => setLine(l.key, { qty: e.target.value.trim() })}
                        />
                        {s && <span className="text-xs text-muted-foreground">{tu(s.uom)}</span>}
                      </div>
                      {over > 0 && (
                        <p className="mt-1 text-xs text-rose-600">
                          {t('overAvailable', { qty: format.number(s!.qty) })}
                        </p>
                      )}
                    </td>
                    <td className="py-2 pt-3">
                      <button
                        type="button"
                        onClick={() => set({ lines: value.lines.filter((x) => x.key !== l.key) })}
                        aria-label={t('removeLine', { n })}
                        title={t('removeLine', { n })}
                        className="rounded p-1.5 text-muted-foreground hover:bg-hover hover:text-foreground"
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => set({ lines: [...value.lines, newLine()] })}
        >
          {t('addLine')}
        </Button>
      </section>

      <div className="space-y-3 border-t pt-4">
        {notice && (
          <p role="alert" className="text-sm text-rose-700">
            {notice}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={save} disabled={pending} aria-busy={busy === 'save'}>
            {busy === 'save' ? t('saving') : t('save')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={ship}
            disabled={pending}
            aria-busy={busy === 'ship'}
          >
            {busy === 'ship' ? t('shipping') : t('ship')}
          </Button>
          {id !== undefined && (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={remove}
                disabled={pending}
                aria-busy={busy === 'delete'}
                className="ml-auto text-rose-700"
              >
                {t('deleteDraft')}
              </Button>
            </>
          )}
        </div>
      </div>
      {confirmDialog}
      <ConfirmDialog
        open={confirming}
        onCancel={() => setConfirming(false)}
        onConfirm={confirmShip}
        title={t('shipDialog.title')}
        summary={t('shipDialog.summary', {
          from: warehouseName(value.fromWarehouseId),
          to: warehouseName(value.toWarehouseId),
          lines: filledLines.length,
          qty: format.number(filledLines.reduce((sum, l) => sum + Number(l.qty), 0)),
        })}
        points={(['leave', 'transit', 'receive', 'readOnly'] as const).map((k) =>
          t(`shipDialog.${k}`, { to: warehouseName(value.toWarehouseId) }),
        )}
        confirmLabel={t('shipDialog.confirm')}
        backLabel={t('shipDialog.back')}
      />
    </div>
  );
}
