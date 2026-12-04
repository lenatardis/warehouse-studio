'use client';

import { useConfirm } from '@/components/ConfirmDialog';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { addPaymentAction, deletePaymentAction } from './actions';

/** "Record a payment" form under a posted receipt's payments. */
export function PaymentForm({
  receiptId,
  owed,
  today,
  currency,
}: {
  receiptId: number;
  /** What's still owed, e.g. "125.40": the default amount. */
  owed: string;
  today: string;
  currency: string;
}) {
  const t = useTranslations('Payments');
  const router = useRouter();
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const submit = (formData: FormData) => {
    setError('');
    startTransition(async () => {
      const result = await addPaymentAction(receiptId, {
        date: String(formData.get('date') ?? ''),
        amount: String(formData.get('amount') ?? ''),
        note: String(formData.get('note') ?? ''),
      });
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else {
        setError(result.message);
      }
    });
  };

  return (
    <form action={submit} className="grid gap-3 sm:grid-cols-[10rem_10rem_1fr_auto] sm:items-end">
      <div className="grid gap-1.5">
        <Label htmlFor="pay-date">{t('date')}</Label>
        <Input id="pay-date" name="date" type="date" defaultValue={today} required />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="pay-amount">{t('amount', { currency })}</Label>
        <Input
          id="pay-amount"
          name="amount"
          inputMode="decimal"
          defaultValue={owed}
          key={owed}
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="pay-note">{t('note')}</Label>
        <Input id="pay-note" name="note" maxLength={200} placeholder={t('notePlaceholder')} />
      </div>
      <Button type="submit" disabled={pending} aria-busy={pending}>
        {pending ? t('saving') : t('add')}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-rose-700 sm:col-span-4">
          {error}
        </p>
      )}
    </form>
  );
}

export function DeletePaymentButton({
  receiptId,
  paymentId,
  label,
}: {
  receiptId: number;
  paymentId: number;
  label: string;
}) {
  const t = useTranslations('Payments');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmDialog, ask] = useConfirm();
  return (
    <>
      {confirmDialog}
      <button
        type="button"
        disabled={pending}
        title={t('delete')}
        aria-label={`${t('delete')}: ${label}`}
        onClick={async () => {
          if (!(await ask({ title: t('confirmDelete', { payment: label }), danger: true }))) return;
          startTransition(async () => {
            const result = await deletePaymentAction(receiptId, paymentId);
            if (result.ok) {
              toast.success(result.message);
              router.refresh();
            } else toast.error(result.message);
          });
        }}
        className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground disabled:opacity-50"
      >
        <Trash2 aria-hidden className="size-4" />
      </button>
    </>
  );
}
