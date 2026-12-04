'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/**
 * Asks before a step that can't simply be undone (posting a receipt, shipping
 * a transfer), and says what it does. A real dialog rather than the browser's
 * confirm(), so it can explain. "Back" has the focus: Enter doesn't confirm.
 */
export function ConfirmDialog({
  open,
  title,
  summary,
  points,
  confirmLabel,
  backLabel,
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  summary?: string;
  /** What will happen, one consequence per item. */
  points?: string[];
  confirmLabel: string;
  backLabel: string;
  /** Deleting or cancelling: the confirm button is red. */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId();
  useEffect(() => {
    const d = dialog.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      onClose={onCancel}
      aria-labelledby={`${uid}-title`}
      aria-describedby={summary ? `${uid}-summary` : undefined}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/50"
    >
      <div className="space-y-4 p-5">
        <h2 id={`${uid}-title`} className="text-lg font-semibold">
          {title}
        </h2>
        {summary && (
          <p id={`${uid}-summary`} className="text-sm">
            {summary}
          </p>
        )}
        {points && points.length > 0 && (
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            {points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onCancel} autoFocus>
            {backLabel}
          </Button>
          <Button type="button" variant={danger ? 'destructive' : 'default'} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

type Ask = {
  title: string;
  summary?: string;
  points?: string[];
  /** Defaults to "Delete" (and a red button) for `danger`, else "OK". */
  confirmLabel?: string;
  backLabel?: string;
  danger?: boolean;
};

/**
 * `const [dialog, ask] = useConfirm()`; render `dialog`, then
 * `if (!(await ask({ title }))) return;` where the browser's confirm() was.
 */
export function useConfirm() {
  const t = useTranslations('Common');
  const [pending, setPending] = useState<(Ask & { resolve: (ok: boolean) => void }) | null>(null);
  const ask = (options: Ask) =>
    new Promise<boolean>((resolve) => setPending({ ...options, resolve }));
  const finish = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };
  const dialog = pending ? (
    <ConfirmDialog
      open
      title={pending.title}
      summary={pending.summary}
      points={pending.points}
      danger={pending.danger}
      confirmLabel={pending.confirmLabel ?? (pending.danger ? t('delete') : t('ok'))}
      backLabel={pending.backLabel ?? t('cancel')}
      onConfirm={() => finish(true)}
      onCancel={() => finish(false)}
    />
  ) : null;
  return [dialog, ask] as const;
}
