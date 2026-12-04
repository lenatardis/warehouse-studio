import { useTranslations } from 'next-intl';
import type { PaymentStatus } from '@/lib/payables';
import { cn } from '@/lib/utils';

const STYLE: Record<PaymentStatus, string> = {
  UNPAID: 'border-amber-300 bg-amber-50 text-amber-900',
  PARTLY_PAID: 'border-sky-300 bg-sky-50 text-sky-900',
  PAID: 'border-emerald-300 bg-emerald-50 text-emerald-900',
};

/** Payment state of a posted receipt; always spelled out, the colour only repeats it. */
export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const t = useTranslations('Payments.status');
  return (
    <span
      className={cn(
        'inline-flex min-w-[8.25rem] items-center justify-center rounded border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
        STYLE[status],
      )}
    >
      {t(status)}
    </span>
  );
}
