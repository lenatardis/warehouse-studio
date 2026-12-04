import { useTranslations } from 'next-intl';
import type { ReceiptStatus } from '@/generated/prisma/enums';
import { cn } from '@/lib/utils';

const STYLE: Record<ReceiptStatus, string> = {
  DRAFT: 'border-dashed bg-background text-foreground',
  POSTED: 'border-transparent bg-primary text-primary-foreground',
  CANCELLED: 'border-transparent bg-muted text-muted-foreground line-through',
};

/** Status is always spelled out; the colour only repeats it. */
export function ReceiptStatusBadge({ status }: { status: ReceiptStatus }) {
  const t = useTranslations('Status');
  return (
    <span
      className={cn(
        'inline-flex min-w-[5.75rem] items-center justify-center rounded border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
        STYLE[status],
      )}
    >
      {t(status)}
    </span>
  );
}
