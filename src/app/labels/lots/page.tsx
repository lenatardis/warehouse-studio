import { notFound } from 'next/navigation';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { Snowflake } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth';
import { getOrigin } from '@/lib/origin';
import { lotLink } from '@/lib/scan-codes';
import { formatAttributes } from '@/lib/variants';
import { LabelSheets, Qr, sheetParams } from '../LabelSheets';

type LotRef = { lotId: number };

/**
 * Lot labels for boxes and packs: one lot (`?lot=7`), every lot in a cell
 * (`?cell=12`) or every line of a receipt (`?receipt=3`), each `copies` times.
 * The QR code opens the lot: what it is, its expiry, where it is.
 */
export default async function LotLabelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const sp = await searchParams;
  const id = (k: string) => {
    const n = Number(typeof sp[k] === 'string' ? sp[k] : NaN);
    return Number.isInteger(n) && n > 0 ? n : undefined;
  };
  const { skip, copies } = sheetParams(sp);
  const [lotId, cellId, receiptId] = [id('lot'), id('cell'), id('receipt')];

  let refs: LotRef[] = [];
  let back = '/';
  let params: Record<string, string> = {};
  if (lotId) {
    refs = [{ lotId }];
    back = `/lots/${lotId}`;
    params = { lot: String(lotId) };
  } else if (cellId) {
    const cell = await prisma.cell.findUnique({
      where: { id: cellId },
      select: {
        code: true,
        warehouse: { select: { code: true } },
        units: { where: { qty: { gt: 0 } }, orderBy: { lotId: 'asc' }, select: { lotId: true } },
      },
    });
    if (!cell) notFound();
    refs = cell.units;
    back = `/cells/${cell.warehouse.code}/${cell.code}`;
    params = { cell: String(cellId) };
  } else if (receiptId) {
    // A posted receipt's lots, in line order (drafts have no lots yet).
    const lines = await prisma.receiptLine.findMany({
      where: { receiptId, receipt: { status: 'POSTED' } },
      orderBy: { position: 'asc' },
      select: { variantId: true, lotNumber: true },
    });
    const lots = await prisma.lot.findMany({
      where: { OR: lines.map((l) => ({ variantId: l.variantId, number: l.lotNumber })) },
      select: { id: true, variantId: true, number: true },
    });
    refs = lines.flatMap((l) => {
      const lot = lots.find((x) => x.variantId === l.variantId && x.number === l.lotNumber);
      return lot ? [{ lotId: lot.id }] : [];
    });
    back = `/receipts/${receiptId}`;
    params = { receipt: String(receiptId) };
  } else notFound();

  const found = await prisma.lot.findMany({
    where: { id: { in: refs.map((r) => r.lotId) } },
    select: {
      id: true,
      number: true,
      expiresAt: true,
      variant: {
        select: {
          attributes: true,
          product: { select: { sku: true, name: true, nameUk: true, rx: true, storage: true } },
        },
      },
    },
  });
  const byId = new Map(found.map((l) => [l.id, l]));
  const [t, format, origin, locale] = await Promise.all([
    getTranslations('Labels'),
    getFormatter(),
    getOrigin(),
    getLocale(),
  ]);

  const labels = await Promise.all(
    refs.flatMap((r) => {
      const lot = byId.get(r.lotId);
      if (!lot) return [];
      const p = lot.variant.product;
      // Packs print expiry as month/year; the full date is on the lot's page.
      const exp = format.dateTime(lot.expiresAt, {
        month: '2-digit',
        year: 'numeric',
        timeZone: 'UTC',
      });
      const label = async (copy: number) => (
        <div
          key={`${lot.id}-${copy}`}
          className="flex h-full items-center gap-[3mm] p-[3mm] text-black"
        >
          <Qr value={lotLink(origin, lot.id)} className="size-[27mm]" />
          <div className="min-w-0 space-y-[0.8mm] leading-tight">
            <div className="truncate font-mono text-[9pt] font-bold">{p.sku}</div>
            <div className="line-clamp-2 text-[6.5pt]">
              {localName(p, locale)} · {formatAttributes(lot.variant.attributes, locale)}
            </div>
            <div className="font-mono text-[8pt]">
              {t('lotShort')} <b>{lot.number}</b>
            </div>
            <div className="text-[9pt] font-bold">
              {t('expShort')} {exp}
            </div>
            <div className="flex gap-[1mm] text-[7pt] font-bold">
              {p.rx && <span className="rounded-sm border border-black px-[1mm]">Rx</span>}
              {p.storage === 'COLD' && (
                <span className="inline-flex items-center gap-[0.5mm] rounded-sm border border-black px-[1mm]">
                  <Snowflake aria-hidden className="size-[2.5mm]" />
                  2–8 °C
                </span>
              )}
            </div>
          </div>
        </div>
      );
      return Array.from({ length: copies }, (_, copy) => label(copy));
    }),
  );

  return (
    <LabelSheets
      title={t('lotsTitle')}
      back={back}
      labels={labels}
      skip={skip}
      params={params}
      copies={copies}
    />
  );
}
