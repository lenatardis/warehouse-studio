import { useTranslations } from 'next-intl';
import { Truck } from 'lucide-react';
import type { TransferStatus } from '@/generated/prisma/enums';
import { cn } from '@/lib/utils';

const STYLE: Record<TransferStatus, string> = {
  DRAFT: 'border-dashed bg-background text-foreground',
  SHIPPED: 'border-transparent bg-amber-100 text-amber-900',
  RECEIVED: 'border-transparent bg-primary text-primary-foreground',
};

/** Status is always spelled out; the colour only repeats it. */
export function TransferStatusBadge({ status }: { status: TransferStatus }) {
  const t = useTranslations('Transfers.status');
  return (
    <span
      className={cn(
        'inline-flex min-w-[6.5rem] items-center justify-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
        STYLE[status],
      )}
    >
      {status === 'SHIPPED' && <Truck aria-hidden className="size-3" />}
      {t(status)}
    </span>
  );
}
