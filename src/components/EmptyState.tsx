import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';

/**
 * What a list shows when it has nothing to show. It says which case this is
 * (nothing yet, or nothing matching the filters) and offers the next step.
 */
export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: LucideIcon;
  title: string;
  text?: string;
  action?: { href: string; label: string };
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
      <Icon aria-hidden className="size-6 text-muted-foreground" />
      <p className="font-medium">{title}</p>
      {text && <p className="max-w-sm text-sm text-muted-foreground">{text}</p>}
      {action && (
        <Link
          href={action.href}
          className="mt-2 inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}
