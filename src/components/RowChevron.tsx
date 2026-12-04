import { ChevronRight } from 'lucide-react';

/**
 * The trailing cell of a clickable row (row-link): a chevron that turns teal
 * when the row is hovered. Pair it with an empty <th /> in the header.
 */
export function RowChevron({ as: Tag = 'td' }: { as?: 'td' | 'span' }) {
  return (
    <Tag
      aria-hidden
      className={
        Tag === 'td'
          ? 'w-8 py-2 text-right text-muted-foreground/60 print:hidden'
          : 'shrink-0 self-center text-muted-foreground/60 print:hidden'
      }
    >
      <ChevronRight className="inline size-4 transition-colors group-hover:text-primary" />
    </Tag>
  );
}
