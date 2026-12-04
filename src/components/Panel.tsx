import { cn } from '@/lib/utils';

/**
 * A white block on the tinted page: one piece of content (a form, a table,
 * a chart) with an optional title bar (slate band, from .panel in globals.css) and actions on the right.
 */
export function Panel({
  title,
  description,
  actions,
  className,
  children,
  id,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
  /** The title's id, for aria-labelledby on the section. */
  id?: string;
}) {
  const titleId = id ?? undefined;
  return (
    <section aria-labelledby={title ? titleId : undefined} className={cn('panel', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="space-y-1">
            {title && (
              <h2 id={titleId} className="text-base font-semibold">
                {title}
              </h2>
            )}
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 text-sm">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
