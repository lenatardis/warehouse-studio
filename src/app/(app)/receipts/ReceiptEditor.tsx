'use client';

import { useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { Currency } from '@/generated/prisma/enums';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { centsToNumber, isDecimal, lineTotalCents, toBaseCents, toCents } from '@/lib/money';
import { suggestCells } from '@/lib/cells';
import { exceedsShelfLife, latestExpiry } from '@/lib/register/checks';
import { CSV_TEMPLATE, importReceiptLines, type CsvProblem } from '@/lib/csv-import';
import { useLive } from '@/components/live/LiveProvider';
import { ConfirmDialog, useConfirm } from '@/components/ConfirmDialog';
import type { EditorOptions } from './data';

/** Today in Kyiv as YYYY-MM-DD (expiry dates compare as strings). */
const todayInKyiv = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());
import {
  deleteDraftAction,
  nbuRateAction,
  postReceiptAction,
  saveReceipt,
  type ReceiptInput,
} from './actions';
import { InfoTip } from '@/components/InfoTip';

type Line = ReceiptInput['lines'][number] & { key: string };
export type EditorValue = Omit<ReceiptInput, 'id' | 'lines'> & { lines: Line[] };

const FIELD = 'h-9 w-full rounded-md border bg-background px-2 text-sm';
let nextKey = 0;
const newLine = (): Line => ({
  key: `l${nextKey++}`,
  variantId: '',
  cellId: '',
  qty: '',
  unitPrice: '',
  lotNumber: '',
  expiresAt: '',
});

/** A line as the server action takes it (without the React key). */
const toInput = (l: Line): ReceiptInput['lines'][number] => ({
  variantId: l.variantId,
  cellId: l.cellId,
  qty: l.qty,
  unitPrice: l.unitPrice,
  lotNumber: l.lotNumber,
  expiresAt: l.expiresAt,
});

/** Comparable snapshot: what would be saved (ignores React keys). */
const snapshot = (v: EditorValue) => JSON.stringify({ ...v, lines: v.lines.map(toInput) });

const validQty = (qty: string) => /^\d+$/.test(qty.trim()) && Number(qty) >= 1;
const validLot = (lot: string) => /^[A-Z0-9][A-Z0-9\-/.]{0,29}$/.test(lot.trim().toUpperCase());

export function ReceiptEditor({
  id,
  version: loadedVersion,
  initial,
  options,
}: {
  /** Undefined for a new document. */
  id?: number;
  /** The draft's version as loaded (its `updatedAt`); undefined for a new document. */
  version?: string;
  initial: EditorValue;
  options: EditorOptions;
}) {
  const t = useTranslations('Receipt');
  const tt = useTranslations('Tips');
  const tlive = useTranslations('Live');
  const live = useLive();
  // Others with this same draft open right now (from presence).
  const coEditors = id !== undefined && live ? live.here.map((v) => live.displayName(v)) : [];
  const tu = useTranslations('Units');
  const format = useFormatter();
  const router = useRouter();
  const uid = useId();
  const [value, setValue] = useState(initial);
  // Sent with every save and post, so the server can tell if someone else
  // changed the draft in the meantime.
  const [version, setVersion] = useState(loadedVersion);
  const [csvProblems, setCsvProblems] = useState<CsvProblem[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useState(() => snapshot(initial));
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<'save' | 'post' | 'delete' | 'rate' | null>(null);
  const [confirming, setConfirming] = useState(false);

  const dirty = snapshot(value) !== saved;
  const cur = value.currency;
  const money = (cents: bigint, currency: string = cur) =>
    // narrowSymbol: Node and the browser spell some currencies differently
    // (UAH as "₴" vs "грн"), which would break hydration; the narrow symbol matches.
    format.number(centsToNumber(cents), {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
    });

  // ----- derived numbers -------------------------------------------------
  const lineCents = value.lines.map((l) =>
    validQty(l.qty) && isDecimal(l.unitPrice, 4)
      ? lineTotalCents(Number(l.qty), l.unitPrice)
      : null,
  );
  const linesTotal = lineCents.reduce<bigint>((s, c) => s + (c ?? 0n), 0n);
  const docCents = isDecimal(value.docTotal, 2) ? toCents(value.docTotal) : null;
  const rateOk =
    cur === 'UAH' || (isDecimal(value.exchangeRate, 6) && Number(value.exchangeRate) > 0);

  // Free room per cell after everything this document puts there.
  const incoming = new Map<string, number>();
  for (const l of value.lines)
    if (l.cellId && validQty(l.qty))
      incoming.set(l.cellId, (incoming.get(l.cellId) ?? 0) + Number(l.qty));
  const cellById = new Map(options.cells.map((c) => [String(c.id), c]));
  // Only the receiving warehouse's cells can take this delivery.
  const warehouseCells = options.cells.filter((c) => String(c.warehouseId) === value.warehouseId);
  const overBy = (cellId: string) => {
    const c = cellById.get(cellId);
    return c ? c.used + (incoming.get(cellId) ?? 0) - c.capacity : 0;
  };

  const uomOf = new Map(
    options.products.flatMap((p) => p.variants.map((v) => [String(v.id), p.uom] as const)),
  );
  const storageOf = new Map(
    options.products.flatMap((p) => p.variants.map((v) => [String(v.id), p.storage] as const)),
  );
  const variantById = new Map(
    options.products.flatMap((p) => p.variants.map((v) => [String(v.id), v] as const)),
  );
  const day = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: 'UTC' });
  const today = todayInKyiv();
  /** The expiry already on record for this lot number, if the lot is known. */
  const knownExpiry = (l: Line) =>
    options.lots[Number(l.variantId)]?.[l.lotNumber.trim().toUpperCase()];

  // ----- editing -----------------------------------------------------------
  const setHeader = <K extends keyof EditorValue>(key: K, v: EditorValue[K]) => {
    setNotice(null);
    setValue((prev) => ({ ...prev, [key]: v }));
  };
  const setCurrency = (currency: Currency) => {
    setNotice(null);
    setValue((prev) => ({
      ...prev,
      currency,
      exchangeRate: currency === 'UAH' ? '1' : (options.lastRates[currency] ?? ''),
    }));
  };
  const setSupplier = (supplierId: string) => {
    const usual = options.suppliers.find((s) => String(s.id) === supplierId)?.currency;
    // On a new document, switch to the currency this supplier usually invoices in.
    if (id === undefined && usual && usual !== value.currency) setCurrency(usual);
    setHeader('supplierId', supplierId);
  };
  const setLine = (key: string, patch: Partial<Line>) => {
    setNotice(null);
    setValue((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    }));
  };
  /** Lines from a CSV file: replaces blank lines, keeps the ones already filled in. */
  const importCsv = async (file: File) => {
    setNotice(null);
    // English variant labels (as files spell them), and only this warehouse's cells.
    const result = importReceiptLines(await file.text(), {
      products: options.products.map((p) => ({
        sku: p.sku,
        variants: p.variants.map((v) => ({ id: v.id, label: v.csvLabel })),
      })),
      cells: warehouseCells,
    });
    if (!result.ok) {
      setCsvProblems(result.problems);
      return;
    }
    setCsvProblems([]);
    setValue((prev) => ({
      ...prev,
      lines: [
        ...prev.lines.filter(
          (l) => l.variantId || l.cellId || l.qty || l.unitPrice || l.lotNumber || l.expiresAt,
        ),
        ...result.lines.map((l) => ({ ...l, key: `l${nextKey++}` })),
      ],
    }));
    toast.success(t('csv.imported', { count: result.lines.length }));
  };

  const csvProblemText = (p: CsvProblem) => {
    switch (p.code) {
      case 'MISSING_COLUMNS':
        return t('csv.missingColumns', { columns: p.columns.join(', ') });
      case 'EMPTY':
        return t('csv.empty');
      case 'TOO_MANY':
        return t('csv.tooMany', { max: p.max });
      case 'UNKNOWN_SKU':
        return t('csv.unknownSku', { sku: p.sku });
      case 'VARIANT_REQUIRED':
        return t('csv.variantRequired', { sku: p.sku });
      case 'UNKNOWN_VARIANT':
        return t('csv.unknownVariant', { sku: p.sku, variant: p.variant });
      case 'UNKNOWN_CELL':
        return t('csv.unknownCell', { cell: p.cell });
      case 'BAD_QTY':
        return t('csv.badQty', { qty: p.qty });
      case 'BAD_PRICE':
        return t('csv.badPrice', { price: p.price });
      case 'BAD_LOT':
        return t('csv.badLot', { lot: p.lot });
      case 'BAD_EXPIRY':
        return t('csv.badExpiry', { expires: p.expires });
    }
  };

  const addLine = () => setValue((prev) => ({ ...prev, lines: [...prev.lines, newLine()] }));
  const removeLine = (key: string) =>
    setValue((prev) => ({ ...prev, lines: prev.lines.filter((l) => l.key !== key) }));

  // ----- actions ------------------------------------------------------------
  const checkTotals = () => {
    if (docCents === null) return setNotice({ ok: false, text: t('errors.totalInvalid') });
    const diff = docCents - linesTotal;
    setNotice(
      diff === 0n
        ? { ok: true, text: t('totalsOk', { total: money(linesTotal) }) }
        : {
            ok: false,
            text: t('totalsMismatch', {
              doc: money(docCents),
              lines: money(linesTotal),
              diff: money(diff),
            }),
          },
    );
  };

  const applyNbuRate = () => {
    setBusy('rate');
    startTransition(async () => {
      const result = await nbuRateAction(value.currency, value.date);
      setBusy(null);
      if (result.ok) {
        setHeader('exchangeRate', result.rate);
        toast.success(t('nbuApplied', { rate: result.rate }));
      } else {
        setNotice({ ok: false, text: result.message });
      }
    });
  };

  const save = () => {
    if (!dirty) return toast.info(t('noChanges'));
    setBusy('save');
    startTransition(async () => {
      const { lines, ...header } = value;
      const result = await saveReceipt({ ...header, id, lines: lines.map(toInput) }, version);
      setBusy(null);
      if (!result.ok) {
        setNotice({ ok: false, text: result.message });
        return;
      }
      toast.success(result.message);
      if (id === undefined && result.id) {
        router.push(`/receipts/${result.id}`);
      } else {
        setSaved(snapshot(value));
        setVersion(result.version);
        router.refresh();
      }
    });
  };

  /** Post: check the totals here first, then ask for confirmation (see PostDialog). */
  const post = () => {
    if (docCents === null) return setNotice({ ok: false, text: t('errors.totalInvalid') });
    if (docCents !== linesTotal)
      return setNotice({
        ok: false,
        text: t('totalsMismatch', {
          doc: money(docCents),
          lines: money(linesTotal),
          diff: money(docCents - linesTotal),
        }),
      });
    setNotice(null);
    setConfirming(true);
  };

  /** Confirmed: save first if needed (a new or changed document), then post. */
  const confirmPost = () => {
    setConfirming(false);
    setBusy('post');
    startTransition(async () => {
      let postId = id;
      let postVersion = version;
      if (id === undefined || dirty) {
        const { lines, ...header } = value;
        const saved = await saveReceipt({ ...header, id, lines: lines.map(toInput) }, version);
        if (!saved.ok || !saved.id) {
          setBusy(null);
          return setNotice({ ok: false, text: saved.message });
        }
        postId = saved.id;
        postVersion = saved.version;
        setSaved(snapshot(value));
        setVersion(saved.version);
      }
      const result = await postReceiptAction(postId!, postVersion);
      setBusy(null);
      if (result.ok) {
        toast.success(result.message);
        if (id === undefined) router.push(`/receipts/${postId}`);
        else router.refresh();
      } else if (id === undefined) {
        // Saved as a draft but not posted: open the draft and say why.
        toast.error(result.message, { duration: 10_000 });
        router.push(`/receipts/${postId}`);
      } else {
        setNotice({ ok: false, text: result.message });
      }
    });
  };

  const [confirmDialog, ask] = useConfirm();
  const remove = async () => {
    if (id === undefined || !(await ask({ title: t('confirmDelete'), danger: true }))) return;
    setBusy('delete');
    startTransition(async () => {
      // Redirects to the list on success.
      const result = await deleteDraftAction(id);
      setBusy(null);
      if (!result.ok) setNotice({ ok: false, text: result.message });
    });
  };

  const field = (name: string) => `${uid}-${name}`;

  return (
    <div className="space-y-8">
      {coEditors.length > 0 && (
        <p
          role="status"
          className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          {tlive('editingToo', { names: coEditors.join(', '), count: coEditors.length })}
        </p>
      )}
      {/* ----- header ----- */}
      <section className="grid panel gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid content-start gap-2">
          <Label htmlFor={field('warehouse')}>{t('warehouse')}</Label>
          <select
            id={field('warehouse')}
            className={FIELD}
            value={value.warehouseId}
            onChange={(e) => setHeader('warehouseId', e.target.value)}
          >
            {options.warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor={field('supplier')}>{t('supplier')}</Label>
          <select
            id={field('supplier')}
            className={FIELD}
            value={value.supplierId}
            onChange={(e) => setSupplier(e.target.value)}
          >
            <option value="">{t('chooseSupplier')}</option>
            {options.suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor={field('number')}>{t('number')}</Label>
          <Input
            id={field('number')}
            value={value.number}
            maxLength={50}
            placeholder={t('numberHint')}
            onChange={(e) => setHeader('number', e.target.value)}
          />
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor={field('date')}>{t('date')}</Label>
          <Input
            id={field('date')}
            type="date"
            value={value.date}
            onChange={(e) => setHeader('date', e.target.value)}
          />
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor={field('currency')}>{t('currency')}</Label>
          <select
            id={field('currency')}
            className={FIELD}
            value={cur}
            onChange={(e) => setCurrency(e.target.value as Currency)}
          >
            {Object.values(Currency).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        {cur !== 'UAH' && (
          <div className="grid content-start gap-2">
            <div className="flex h-3.5 items-center gap-1">
              <Label htmlFor={field('rate')}>{t('rate', { currency: cur })}</Label>
              <InfoTip>{tt('rate', { currency: cur })}</InfoTip>
            </div>
            <Input
              id={field('rate')}
              inputMode="decimal"
              value={value.exchangeRate}
              aria-invalid={!rateOk}
              aria-describedby={field('rate-hint')}
              onChange={(e) => setHeader('exchangeRate', e.target.value.replace(',', '.'))}
            />
            <p id={field('rate-hint')} className="text-xs text-muted-foreground">
              {t('rateHint')} ·{' '}
              <button
                type="button"
                onClick={applyNbuRate}
                disabled={pending || !value.date}
                className="font-medium text-primary hover:text-primary/70 disabled:opacity-60"
              >
                {busy === 'rate' ? t('nbuLoading') : t('nbuUse')}
              </button>
            </p>
          </div>
        )}
        <div className="grid content-start gap-2">
          <div className="flex h-3.5 items-center gap-1">
            <Label htmlFor={field('total')}>{t('docTotal', { currency: cur })}</Label>
            <InfoTip>{tt('docTotal')}</InfoTip>
          </div>
          <Input
            id={field('total')}
            inputMode="decimal"
            value={value.docTotal}
            aria-invalid={value.docTotal !== '' && docCents === null}
            aria-describedby={field('total-hint')}
            onChange={(e) => setHeader('docTotal', e.target.value.replace(',', '.'))}
          />
          <p id={field('total-hint')} className="text-xs text-muted-foreground">
            {t('docTotalHint')}
          </p>
        </div>
        <div className="grid gap-2 sm:col-span-2 lg:col-span-3">
          <Label htmlFor={field('comment')}>{t('comment')}</Label>
          <Input
            id={field('comment')}
            value={value.comment}
            maxLength={500}
            onChange={(e) => setHeader('comment', e.target.value)}
          />
        </div>
      </section>

      {/* ----- lines ----- */}
      <section className="panel space-y-3">
        <h2 className="text-lg font-semibold">{t('lines')}</h2>
        {value.lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noLines')}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[64rem] text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="w-8 py-2 pr-2 font-normal">#</th>
                  <th className="py-2 pr-2 font-normal">{t('colVariant')}</th>
                  <th className="w-44 py-2 pr-2 font-normal">
                    <span className="inline-flex items-center gap-1">
                      {t('colCell')}
                      <InfoTip>{tt('cell')}</InfoTip>
                    </span>
                  </th>
                  <th className="w-40 py-2 pr-2 font-normal">
                    <span className="inline-flex items-center gap-1">
                      {t('colLot')}
                      <InfoTip>{tt('lot')}</InfoTip>
                    </span>
                  </th>
                  <th className="w-24 py-2 pr-2 font-normal">{t('colQty')}</th>
                  <th className="w-28 py-2 pr-2 font-normal">{t('colPrice')}</th>
                  <th className="w-28 py-2 pr-2 text-right font-normal">{t('colAmount')}</th>
                  <th className="w-10 py-2" />
                </tr>
              </thead>
              <tbody>
                {value.lines.map((l, i) => {
                  const over = l.cellId ? overBy(l.cellId) : 0;
                  // Cells that could take this whole line instead.
                  const suggestions =
                    over > 0 && cellById.get(l.cellId)
                      ? suggestCells(
                          warehouseCells.map((c) => ({
                            id: c.id,
                            code: c.code,
                            free: c.capacity - c.used - (incoming.get(String(c.id)) ?? 0),
                          })),
                          Number(l.qty),
                          cellById.get(l.cellId)!.code,
                        )
                      : [];
                  const uom = uomOf.get(l.variantId);
                  const storage = storageOf.get(l.variantId);
                  const cellStorage = cellById.get(l.cellId)?.storage;
                  const wrongStorage = !!storage && !!cellStorage && storage !== cellStorage;
                  const lineCell = cellById.get(l.cellId);
                  const otherWarehouse =
                    !!lineCell && String(lineCell.warehouseId) !== value.warehouseId;
                  const known = knownExpiry(l);
                  const expiryConflict = !!known && !!l.expiresAt && known !== l.expiresAt;
                  const expired = !!l.expiresAt && l.expiresAt < today;
                  // Checks against the State Register of Medicines: warnings, not refusals.
                  const variant = variantById.get(l.variantId);
                  const receivedOn = value.date || today;
                  const tooLong =
                    !!variant &&
                    !!l.expiresAt &&
                    !expired &&
                    exceedsShelfLife(l.expiresAt, receivedOn, variant.shelfLifeMonths);
                  const n = i + 1;
                  return (
                    <tr key={l.key} className="border-b align-top last:border-0">
                      <td className="py-2 pt-4 pr-2 text-muted-foreground tabular-nums">{n}</td>
                      <td className="py-2 pr-2">
                        <select
                          aria-label={`${t('colVariant')} ${n}`}
                          className={FIELD}
                          value={l.variantId}
                          onChange={(e) => setLine(l.key, { variantId: e.target.value })}
                        >
                          <option value="">{t('chooseVariant')}</option>
                          {options.products.map((p) => (
                            <optgroup key={p.sku} label={`${p.sku} - ${p.name}`}>
                              {p.variants.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {p.sku} · {v.label}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                        {variant?.registrationEnded && (
                          <p className="mt-1 text-xs text-amber-800">
                            {t('registrationEnded', { date: day(variant.registrationEnded) })}
                          </p>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <select
                          aria-label={`${t('colCell')} ${n}`}
                          aria-invalid={over > 0 || wrongStorage || otherWarehouse}
                          className={cn(
                            FIELD,
                            (over > 0 || wrongStorage || otherWarehouse) && 'border-rose-500',
                          )}
                          value={l.cellId}
                          onChange={(e) => setLine(l.key, { cellId: e.target.value })}
                        >
                          <option value="">{t('chooseCell')}</option>
                          {options.cells
                            // Only this warehouse's cells with the product's storage condition
                            // (and the one already chosen, so a wrong choice stays visible and
                            // flagged).
                            .filter(
                              (c) =>
                                String(c.id) === l.cellId ||
                                (String(c.warehouseId) === value.warehouseId &&
                                  (!storage || c.storage === storage)),
                            )
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {t(c.storage === 'COLD' ? 'cellOptionCold' : 'cellOption', {
                                  code: c.code,
                                  free: format.number(Math.max(0, c.capacity - c.used)),
                                })}
                              </option>
                            ))}
                        </select>
                        {otherWarehouse && (
                          <p className="mt-1 text-xs text-rose-600">{t('cellOtherWarehouse')}</p>
                        )}
                        {wrongStorage && (
                          <p className="mt-1 text-xs text-rose-600">
                            {t('wrongStorage', { storage })}
                          </p>
                        )}
                        {over > 0 && (
                          <div className="mt-1 space-y-1 text-xs">
                            <p className="text-rose-600">
                              {t('overCell', {
                                code: cellById.get(l.cellId)!.code,
                                over: format.number(over),
                              })}
                            </p>
                            {suggestions.length > 0 ? (
                              <p className="flex flex-wrap items-center gap-1 text-muted-foreground">
                                {t('roomIn')}
                                {suggestions.map((c) => (
                                  <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => setLine(l.key, { cellId: String(c.id) })}
                                    title={t('useCell', { code: c.code })}
                                    className="rounded border px-1.5 py-0.5 font-mono text-foreground hover:bg-hover"
                                  >
                                    {c.code}
                                  </button>
                                ))}
                              </p>
                            ) : (
                              <p className="text-muted-foreground">{t('noRoom')}</p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="space-y-1 py-2 pr-2">
                        <Input
                          aria-label={`${t('lotNumber')} ${n}`}
                          placeholder={t('lotNumber')}
                          value={l.lotNumber}
                          maxLength={30}
                          aria-invalid={l.lotNumber !== '' && !validLot(l.lotNumber)}
                          onChange={(e) => {
                            const lotNumber = e.target.value.toUpperCase();
                            const expiry = options.lots[Number(l.variantId)]?.[lotNumber.trim()];
                            // A known lot: take its expiry date from the records.
                            setLine(
                              l.key,
                              expiry ? { lotNumber, expiresAt: expiry } : { lotNumber },
                            );
                          }}
                          className="font-mono"
                        />
                        <Input
                          aria-label={`${t('expiresAt')} ${n}`}
                          title={t('expiresAt')}
                          type="date"
                          value={l.expiresAt}
                          aria-invalid={expired || expiryConflict}
                          onChange={(e) => setLine(l.key, { expiresAt: e.target.value })}
                          className={cn((expired || expiryConflict) && 'border-rose-500')}
                        />
                        {expired && <p className="text-xs text-rose-600">{t('lineExpired')}</p>}
                        {tooLong && variant.shelfLifeMonths !== null && (
                          <p className="text-xs text-amber-800">
                            {t('shelfLifeExceeded', {
                              life: variant.shelfLifeText ?? String(variant.shelfLifeMonths),
                              latest: day(latestExpiry(receivedOn, variant.shelfLifeMonths)),
                            })}
                          </p>
                        )}
                        {expiryConflict && (
                          <p className="text-xs text-rose-600">
                            {t('lotKnown', {
                              date: format.dateTime(new Date(known), {
                                dateStyle: 'medium',
                                timeZone: 'UTC',
                              }),
                            })}
                          </p>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-1">
                          <Input
                            aria-label={`${t('colQty')} ${n}`}
                            inputMode="numeric"
                            value={l.qty}
                            aria-invalid={l.qty !== '' && !validQty(l.qty)}
                            onChange={(e) => setLine(l.key, { qty: e.target.value })}
                            className="text-right tabular-nums"
                          />
                          {uom && <span className="text-xs text-muted-foreground">{tu(uom)}</span>}
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        <Input
                          aria-label={`${t('colPrice')} ${n}`}
                          inputMode="decimal"
                          value={l.unitPrice}
                          aria-invalid={l.unitPrice !== '' && !isDecimal(l.unitPrice, 4)}
                          onChange={(e) =>
                            setLine(l.key, { unitPrice: e.target.value.replace(',', '.') })
                          }
                          className="text-right tabular-nums"
                        />
                      </td>
                      <td className="py-2 pt-4 pr-2 text-right whitespace-nowrap tabular-nums">
                        {lineCents[i] !== null && lineCents[i] !== undefined
                          ? money(lineCents[i])
                          : '-'}
                      </td>
                      <td className="py-2 pt-3">
                        <button
                          type="button"
                          onClick={() => removeLine(l.key)}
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
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={addLine}>
            {t('addLine')}
          </Button>
          <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
            {t('csv.import')}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            aria-label={t('csv.import')}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void importCsv(file);
            }}
          />
          <a
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`}
            download="receipt-lines.csv"
            className="text-sm text-muted-foreground transition-colors hover:text-primary"
          >
            {t('csv.template')}
          </a>
          <p className="basis-full text-xs text-muted-foreground">{t('csv.templateHint')}</p>
        </div>
        {csvProblems.length > 0 && (
          <div role="alert" className="space-y-1 rounded-md border border-rose-300 p-3 text-sm">
            <p className="font-medium text-rose-700">{t('csv.failed')}</p>
            <ul className="list-disc space-y-0.5 pl-5 text-rose-700">
              {csvProblems.slice(0, 10).map((p, i) => (
                <li key={i}>
                  {t('csv.row', { row: p.row })}: {csvProblemText(p)}
                </li>
              ))}
            </ul>
            {csvProblems.length > 10 && (
              <p className="text-muted-foreground">
                {t('csv.more', { count: csvProblems.length - 10 })}
              </p>
            )}
          </div>
        )}
      </section>

      {/* ----- totals ----- */}
      <section className="ml-auto max-w-sm space-y-1.5 text-sm tabular-nums">
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">{t('linesTotal')}</span>
          <span>{money(linesTotal)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">{t('docTotalShort')}</span>
          <span>{docCents === null ? '-' : money(docCents)}</span>
        </div>
        {docCents !== null && docCents !== linesTotal && (
          <div className="flex justify-between gap-4 font-medium text-rose-700">
            <span>{t('difference')}</span>
            <span>{money(docCents - linesTotal)}</span>
          </div>
        )}
        {cur !== 'UAH' && rateOk && (
          <div className="flex justify-between gap-4 border-t pt-1.5">
            <span className="text-muted-foreground">{t('inBase')}</span>
            <span>{money(toBaseCents(linesTotal, value.exchangeRate), 'UAH')}</span>
          </div>
        )}
      </section>

      {/* ----- actions ----- */}
      <div className="space-y-3 border-t pt-4">
        {notice && (
          <p
            role={notice.ok ? 'status' : 'alert'}
            className={cn('text-sm', notice.ok ? 'text-emerald-700' : 'text-rose-700')}
          >
            {notice.text}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={save} disabled={pending} aria-busy={busy === 'save'}>
            {busy === 'save' ? t('saving') : t('save')}
          </Button>
          <Button type="button" variant="outline" onClick={checkTotals} disabled={pending}>
            {t('checkTotals')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={post}
            disabled={pending}
            aria-busy={busy === 'post'}
          >
            {busy === 'post' ? t('posting') : t('post')}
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
        onConfirm={confirmPost}
        title={t('postDialog.title')}
        points={(['stock', 'lots', 'readOnly', 'correct', 'payable'] as const).map((k) =>
          t(`postDialog.${k}`),
        )}
        confirmLabel={t('postDialog.confirm')}
        backLabel={t('postDialog.back')}
        summary={t('postDialog.summary', {
          number: value.number || '-',
          supplier: options.suppliers.find((x) => String(x.id) === value.supplierId)?.name ?? '-',
          warehouse:
            options.warehouses.find((w) => String(w.id) === value.warehouseId)?.name ?? '-',
          lines: value.lines.filter((l) => l.variantId).length,
          total: docCents === null ? '-' : money(docCents),
        })}
      />
    </div>
  );
}
