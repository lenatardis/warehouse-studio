'use client';

import * as Popover from '@radix-ui/react-popover';
import { useTranslations } from 'next-intl';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A small "i" next to something whose rule isn't obvious. Opens on click or
 * tap (not hover only, so it works on phones); Escape or a click outside closes it.
 */
export function InfoTip({
  children,
  className,
  inline = false,
}: {
  children: React.ReactNode;
  className?: string;
  /** Inside a native modal <dialog>: render in place, since a portal would sit under the modal. */
  inline?: boolean;
}) {
  const t = useTranslations('Common');
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        aria-label={t('moreInfo')}
        className={cn(
          'inline-flex size-5 shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground transition-colors hover:bg-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:text-primary print:hidden',
          className,
        )}
      >
        <Info aria-hidden className="size-3.5" />
      </Popover.Trigger>
      <MaybePortal inline={inline}>
        <Popover.Content
          sideOffset={6}
          collisionPadding={12}
          className="z-50 max-w-[min(20rem,calc(100vw-1.5rem))] rounded-lg border bg-popover p-3 text-sm font-normal text-popover-foreground shadow-lg"
        >
          {children}
          <Popover.Arrow className="fill-popover" />
        </Popover.Content>
      </MaybePortal>
    </Popover.Root>
  );
}

const MaybePortal = ({ inline, children }: { inline: boolean; children: React.ReactNode }) =>
  inline ? children : <Popover.Portal>{children}</Popover.Portal>;
