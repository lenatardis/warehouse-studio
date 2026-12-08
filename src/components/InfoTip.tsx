'use client';

import { useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { useTranslations } from 'next-intl';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A small "i" next to something whose rule isn't obvious. Opens on click or
 * tap (not hover only, so it works on phones); Escape or a click outside closes it.
 * Inside a native modal <dialog> (the mobile drawer, forms) the tip is portaled
 * into that dialog, since anything on <body> sits under the dialog's top layer.
 */
export function InfoTip({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations('Common');
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const onOpenChange = (next: boolean) => {
    if (next) setContainer(trigger.current?.closest('dialog') ?? null);
    setOpen(next);
  };
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        ref={trigger}
        type="button"
        aria-label={t('moreInfo')}
        className={cn(
          'inline-flex size-5 shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground transition-colors hover:bg-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:text-primary print:hidden',
          className,
        )}
      >
        <Info aria-hidden className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal container={container ?? undefined}>
        <Popover.Content
          sideOffset={6}
          collisionPadding={12}
          className="z-50 max-w-[min(20rem,calc(100vw-1.5rem))] rounded-lg border bg-popover p-3 text-sm font-normal text-popover-foreground shadow-lg"
        >
          {children}
          <Popover.Arrow className="fill-popover" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
