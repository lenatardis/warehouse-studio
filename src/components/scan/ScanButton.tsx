'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ScanLine } from 'lucide-react';
import { parseScan, scanPath } from '@/lib/scan-codes';
import { cn } from '@/lib/utils';
import { ScanDialog } from './ScanDialog';

/** Scan a shelf or lot label (or type its code) to open that cell or lot. */
export function ScanButton({ compact = false }: { compact?: boolean }) {
  const t = useTranslations('Scan');
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={compact ? t('button') : undefined}
        title={t('button')}
        className={cn(
          'inline-flex items-center gap-2 rounded-md border border-input text-sm text-foreground hover:bg-muted',
          compact ? 'size-9 justify-center' : 'h-9 w-full px-3',
        )}
      >
        <ScanLine aria-hidden className="size-4" />
        {!compact && t('button')}
      </button>
      <ScanDialog
        open={open}
        title={t('title')}
        onClose={() => setOpen(false)}
        onCode={(text) => {
          const target = parseScan(text);
          if (!target) return t('unknown', { code: text.trim().slice(0, 60) });
          router.push(scanPath(target));
          return null;
        }}
      />
    </>
  );
}
