import Link from 'next/link';
import QRCode from 'qrcode';
import { getTranslations } from 'next-intl/server';
import { PrintButton } from '@/components/PrintButton';

/** A4 sheet of 3 × 8 stickers, 70 × 37 mm each (the common European layout). */
export const PER_SHEET = 24;

/** A QR code as inline SVG, scaled to its box. Generated on the server from our own links. */
export async function Qr({ value, className }: { value: string; className?: string }) {
  const svg = await QRCode.toString(value, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  return (
    <div
      className={`shrink-0 [&>svg]:size-full ${className ?? ''}`}
      role="img"
      aria-label={value}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/**
 * Labels laid out on A4 sticker sheets, with a toolbar (hidden when printing)
 * to skip labels already used on a sheet and to print.
 */
export async function LabelSheets({
  title,
  back,
  labels,
  skip,
  params,
  copies,
}: {
  title: string;
  /** Where "Back" goes. */
  back: string;
  labels: React.ReactNode[];
  /** Blank positions at the start of the first sheet (already used stickers). */
  skip: number;
  /** The page's own query, kept when the toolbar changes skip/copies. */
  params: Record<string, string>;
  /** Shown when the page prints several copies of each label. */
  copies?: number;
}) {
  const t = await getTranslations('Labels');
  const slots: React.ReactNode[] = [...Array.from({ length: skip }, () => null), ...labels];
  const sheets = Array.from({ length: Math.max(1, Math.ceil(slots.length / PER_SHEET)) }, (_, i) =>
    slots.slice(i * PER_SHEET, (i + 1) * PER_SHEET),
  );

  return (
    <div className="min-h-dvh bg-muted/60 py-6 print:bg-white print:p-0">
      <style>{`@page { size: A4; margin: 0; }`}</style>
      <form className="mx-auto mb-6 flex w-[210mm] max-w-full flex-wrap items-end gap-3 rounded-lg border bg-background p-4 text-sm print:hidden">
        <div className="mr-auto space-y-1">
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-muted-foreground">
            {t('summary', { labels: labels.length, sheets: sheets.length })}
          </p>
        </div>
        {Object.entries(params).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <label className="grid gap-1">
          <span className="text-muted-foreground">{t('skip')}</span>
          <input
            type="number"
            name="skip"
            min={0}
            max={PER_SHEET - 1}
            defaultValue={skip}
            className="h-9 w-20 rounded-md border px-2"
          />
        </label>
        {copies !== undefined && (
          <label className="grid gap-1">
            <span className="text-muted-foreground">{t('copies')}</span>
            <input
              type="number"
              name="copies"
              min={1}
              max={PER_SHEET}
              defaultValue={copies}
              className="h-9 w-20 rounded-md border px-2"
            />
          </label>
        )}
        <button type="submit" className="h-9 rounded-md border px-3">
          {t('apply')}
        </button>
        <PrintButton />
        <Link
          href={back}
          className="inline-flex h-9 items-center px-2 transition-colors hover:text-primary"
        >
          {t('back')}
        </Link>
      </form>

      {sheets.map((sheet, i) => (
        <div
          key={i}
          className="mx-auto mb-6 grid h-[296mm] w-[210mm] grid-cols-[repeat(3,70mm)] grid-rows-[repeat(8,37mm)] bg-white shadow-md print:mb-0 print:shadow-none print:[&:not(:last-child)]:break-after-page"
        >
          {sheet.map((label, j) => (
            <div
              key={j}
              className="overflow-hidden outline-1 outline-black/10 outline-dashed print:outline-none"
            >
              {label}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** `?skip=` and `?copies=` from the URL, kept in range. */
export function sheetParams(sp: Record<string, string | string[] | undefined>) {
  const num = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(typeof v === 'string' ? v : NaN);
    return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  return {
    skip: num(sp.skip, 0, PER_SHEET - 1, 0),
    copies: num(sp.copies, 1, PER_SHEET, 1),
  };
}
