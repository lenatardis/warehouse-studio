'use client';

import { useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Menu, X } from 'lucide-react';
import { AppNav } from './AppNav';

/** Below the lg breakpoint: a menu button that opens the navigation as a drawer. */
export function MobileMenu({ brand, footer }: { brand: React.ReactNode; footer: React.ReactNode }) {
  const t = useTranslations('Nav');
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="-ml-2 inline-flex size-10 items-center justify-center rounded-md hover:bg-white/10"
        aria-label={t('open')}
        aria-haspopup="dialog"
      >
        <Menu aria-hidden className="size-5" />
      </button>

      <dialog
        ref={dialog}
        aria-label={t('label')}
        // A click on the backdrop (the dialog element itself, outside the panel) closes it.
        onClick={(e) => e.target === e.currentTarget && close()}
        className="dark m-0 h-dvh max-h-none w-72 max-w-[85vw] bg-sidebar p-0 text-foreground backdrop:bg-black/50"
      >
        <div className="flex h-full flex-col gap-6 p-4">
          <div className="flex items-center justify-between">
            {brand}
            <button
              type="button"
              onClick={close}
              className="inline-flex size-10 items-center justify-center rounded-md hover:bg-white/10"
              aria-label={t('close')}
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <div className="flex-1">
            <AppNav onNavigate={close} />
          </div>
          {footer}
        </div>
      </dialog>
    </>
  );
}
