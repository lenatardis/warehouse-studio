import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { Snowflake } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth';
import { getOrigin } from '@/lib/origin';
import { cellLink } from '@/lib/scan-codes';
import { parseCellCode } from '@/lib/cells';
import { LabelSheets, Qr, sheetParams } from '../LabelSheets';

/**
 * Shelf labels: one per cell of a warehouse (`?warehouse=KYIV`), of one aisle
 * (`&aisle=A`) or a single cell (`&code=A-01-02`). The QR code opens the cell.
 */
export default async function CellLabelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const warehouseCode = str('warehouse');
  const aisle = str('aisle');
  const code = str('code');
  const { skip } = sheetParams(sp);

  const warehouse = warehouseCode
    ? await prisma.warehouse.findUnique({ where: { code: warehouseCode } })
    : null;
  if (!warehouse) notFound();
  const cells = await prisma.cell.findMany({
    where: {
      warehouseId: warehouse.id,
      ...(code ? { code } : aisle ? { code: { startsWith: `${aisle}-` } } : {}),
    },
    orderBy: { code: 'asc' },
    select: { code: true, storage: true },
  });
  const [t, tc, origin, locale] = await Promise.all([
    getTranslations('Labels'),
    getTranslations('Cells'),
    getOrigin(),
    getLocale(),
  ]);

  const labels = await Promise.all(
    cells.map(async (c) => {
      const { aisle: a, rack, shelf } = parseCellCode(c.code);
      return (
        <div key={c.code} className="flex h-full items-center gap-[3mm] p-[3mm] text-black">
          <Qr value={cellLink(origin, warehouse.code, c.code)} className="size-[29mm]" />
          <div className="min-w-0 space-y-[1mm]">
            <div className="font-mono text-[20pt] leading-none font-bold">{c.code}</div>
            <div className="text-[7pt] leading-tight">
              {tc('aisle', { aisle: a })} · {tc('rack', { rack })} · {tc('shelf', { shelf })}
            </div>
            <div className="text-[7pt] leading-tight">{localName(warehouse, locale)}</div>
            {c.storage === 'COLD' && (
              <div className="inline-flex items-center gap-[1mm] rounded-sm border border-black px-[1mm] text-[8pt] font-bold">
                <Snowflake aria-hidden className="size-[3mm]" />
                2–8 °C
              </div>
            )}
          </div>
        </div>
      );
    }),
  );

  const params: Record<string, string> = { warehouse: warehouse.code };
  if (aisle) params.aisle = aisle;
  if (code) params.code = code;
  return (
    <LabelSheets
      title={t('cellsTitle', { warehouse: localName(warehouse, locale) })}
      back={code ? `/cells/${warehouse.code}/${code}` : '/cells'}
      labels={labels}
      skip={skip}
      params={params}
    />
  );
}
