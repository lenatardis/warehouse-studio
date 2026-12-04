'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import type { Storage } from '@/generated/prisma/enums';
import type { DestinationCell } from './data';
import { receiveTransferAction } from './actions';

type Line = {
  id: number;
  position: number;
  lotId: number;
  variantId: number;
  storage: Storage;
  qty: number;
  label: string;
  unit: string;
};

/**
 * A suggested cell for a line: next to the same lot, else next to the same
 * product, else the cell with the most room; always with the right storage
 * condition and room for the line.
 */
function suggest(line: Line, cells: DestinationCell[]) {
  const fits = cells.filter((c) => c.storage === line.storage && c.free >= line.qty);
  return (
    fits.find((c) => c.lots.includes(line.lotId)) ??
    fits.find((c) => c.variants.includes(line.variantId)) ??
    [...fits].sort((a, b) => b.free - a.free)[0]
  );
}

/** Receiving a shipped transfer: a destination cell per line, then one click. */
export function ReceiveForm({
  transferId,
  to,
  lines,
  cells,
}: {
  transferId: number;
  /** The destination warehouse's name. */
  to: string;
  lines: Line[];
  cells: DestinationCell[];
}) {
  const t = useTranslations('Transfers');
  const format = useFormatter();
  const router = useRouter();
  const [choice, setChoice] = useState<Record<number, string>>(() =>
    Object.fromEntries(lines.map((l) => [l.id, String(suggest(l, cells)?.id ?? '')])),
  );
  const [notice, setNotice] = useState('');
  const [pending, startTransition] = useTransition();

  const [confirming, setConfirming] = useState(false);

  /** Every line needs a cell before asking; then the dialog says what receiving does. */
  const receive = () => {
    const missing = lines.filter((l) => !choice[l.id]).map((l) => l.position);
    if (missing.length > 0)
      return setNotice(t('errors.cellRequired', { lines: missing.join(', ') }));
    setNotice('');
    setConfirming(true);
  };

  const confirmReceive = () => {
    setConfirming(false);
    startTransition(async () => {
      const picked = Object.fromEntries(
        Object.entries(choice)
          .filter(([, cell]) => cell)
          .map(([line, cell]) => [Number(line), Number(cell)]),
      );
      const r = await receiveTransferAction(transferId, picked);
      if (!r.ok) return setNotice(r.message);
      toast.success(r.message);
      router.refresh();
    });
  };

  return (
    <section className="panel space-y-3">
      <h2 className="text-lg font-semibold">{t('receiveTitle', { to })}</h2>
      <p className="text-sm text-muted-foreground">{t('receiveHint')}</p>
      <ul className="divide-y text-sm">
        {lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <span>
              <span className="text-muted-foreground tabular-nums">{l.position}. </span>
              {l.label} ·{' '}
              <span className="tabular-nums">
                {format.number(l.qty)} {l.unit}
              </span>
            </span>
            <select
              aria-label={t('toCellN', { n: l.position })}
              className="h-9 w-64 rounded-md border bg-background px-2 text-sm"
              value={choice[l.id] ?? ''}
              onChange={(e) => setChoice((c) => ({ ...c, [l.id]: e.target.value }))}
            >
              <option value="">{t('chooseCell')}</option>
              {cells
                .filter((c) => c.storage === l.storage)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {t(c.storage === 'COLD' ? 'cellOptionCold' : 'cellOption', {
                      code: c.code,
                      free: format.number(Math.max(0, c.free)),
                    })}
                  </option>
                ))}
            </select>
          </li>
        ))}
      </ul>
      {notice && (
        <p role="alert" className="text-sm text-rose-700">
          {notice}
        </p>
      )}
      <Button type="button" onClick={receive} disabled={pending} aria-busy={pending}>
        {pending ? t('receiving') : t('receive')}
      </Button>
      <ConfirmDialog
        open={confirming}
        onCancel={() => setConfirming(false)}
        onConfirm={confirmReceive}
        title={t('receiveDialog.title')}
        summary={t('receiveDialog.summary', {
          to,
          lines: lines.length,
          cells: [...new Set(Object.values(choice).filter(Boolean))]
            .map((id) => cells.find((c) => String(c.id) === id)?.code ?? '')
            .join(', '),
        })}
        points={(['stock', 'lots', 'closed'] as const).map((k) => t(`receiveDialog.${k}`))}
        confirmLabel={t('receiveDialog.confirm')}
        backLabel={t('receiveDialog.back')}
      />
    </section>
  );
}
