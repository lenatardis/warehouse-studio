'use client';

import { useEffect, useId, useRef } from 'react';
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
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  summary: string;
  /** What will happen, one consequence per item. */
  points: string[];
  confirmLabel: string;
  backLabel: string;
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
      aria-describedby={`${uid}-summary`}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/50"
    >
      <div className="space-y-4 p-5">
        <h2 id={`${uid}-title`} className="text-lg font-semibold">
          {title}
        </h2>
        <p id={`${uid}-summary`} className="text-sm">
          {summary}
        </p>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          {points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onCancel} autoFocus>
            {backLabel}
          </Button>
          <Button type="button" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
