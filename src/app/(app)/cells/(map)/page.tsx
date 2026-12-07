import Link from 'next/link';
import { Printer } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { averageFill } from '@/lib/cells';
import { getScope } from '@/lib/warehouses';
import { StorageBadge } from '@/components/Badges';
import { CellTile, FillLegend, StatusBadge } from '../CellParts';
import { loadCells, type CellView } from '../data';
import {
  CELL_FILTERS,
  isActive,
  matchesCell,
  parseCellQuery,
  type CellFilter,
} from '@/lib/cell-search';
import { CellSearch } from './CellSearch';
import { PageHelp } from '@/components/help/PageHelp';

const uniqueSorted = (values: number[], dir: 1 | -1) =>
  [...new Set(values)].sort((a, b) => (a - b) * dir);

async function Aisle({ aisle, cells }: { aisle: string; cells: CellView[] }) {
  const t = await getTranslations('Cells');
  const id = `${cells[0]?.warehouse ?? ''}-${aisle}`;
  const racks = uniqueSorted(
    cells.map((c) => c.rack),
    1,
  );
  // Top shelf first, as you'd see the rack standing in front of it.
  const shelves = uniqueSorted(
    cells.map((c) => c.shelf),
    -1,
  );
  const byPosition = new Map(cells.map((c) => [`${c.rack}/${c.shelf}`, c]));
  const avg = averageFill(cells);
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <section aria-labelledby={`aisle-${id}`} className="panel space-y-3">
      <h2 id={`aisle-${id}`} className="flex items-baseline gap-3">
        <span className="text-lg font-semibold">{t('aisle', { aisle })}</span>
        <span className="text-sm text-muted-foreground">{t('aisleStats', { avg })}</span>
        {cells[0] && <StorageBadge storage={cells[0].storage} className="self-center" />}
        {cells[0] && (
          <Link
            href={`/labels/cells?warehouse=${cells[0].warehouse}&aisle=${aisle}`}
            className="ml-auto inline-flex items-center gap-1.5 self-center text-sm text-muted-foreground hover:text-primary"
          >
            <Printer aria-hidden className="size-3.5" />
            {t('printAisle')}
          </Link>
        )}
      </h2>
      {cells[0]?.storage === 'COLD' && (
        <p className="-mt-2 text-sm text-muted-foreground">{t('coldAisle')}</p>
      )}
      <div className="relative overflow-x-auto pb-1">
        <div
          className="grid min-w-[36rem] gap-2"
          style={{ gridTemplateColumns: `auto repeat(${racks.length}, minmax(0, 1fr))` }}
        >
          <span />
          {racks.map((rack) => (
            <span key={rack} className="text-center text-xs text-muted-foreground">
              {t('rack', { rack: pad(rack) })}
            </span>
          ))}
          {shelves.map((shelf, si) => (
            <Row key={shelf}>
              <span className="self-center pr-1 text-xs whitespace-nowrap text-muted-foreground">
                {t('shelf', { shelf: pad(shelf) })}
              </span>
              {racks.map((rack, ri) => {
                const cell = byPosition.get(`${rack}/${shelf}`);
                return cell ? (
                  <CellTile key={rack} cell={cell} index={si * racks.length + ri} />
                ) : (
                  <span key={rack} />
                );
              })}
            </Row>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Rows are only a grouping for React; the grid lays out their children directly. */
const Row = ({ children }: { children: React.ReactNode }) => <>{children}</>;

async function CellTable({ cells }: { cells: CellView[] }) {
  const [t, tu, tst, format] = await Promise.all([
    getTranslations('Cells'),
    getTranslations('Units'),
    getTranslations('Storage'),
    getFormatter(),
  ]);
  return (
    <details className="panel">
      <summary className="cursor-pointer text-sm font-medium">{t('showTable')}</summary>
      <div className="relative mt-4 overflow-x-auto">
        <table className="w-full min-w-[32rem] text-sm">
          <thead className="text-left text-muted-foreground">
            <tr className="border-b">
              <th className="py-2 pr-4 font-normal">{t('colCell')}</th>
              <th className="py-2 pr-4 font-normal">{t('colStorage')}</th>
              <th className="py-2 pr-4 text-right font-normal">{t('colFill')}</th>
              <th className="py-2 pr-4 text-right font-normal">{t('colQty')}</th>
              <th className="py-2 pr-4 text-right font-normal">{t('colCapacity')}</th>
              <th className="py-2 pr-4 text-right font-normal">{t('colItems')}</th>
              <th className="py-2 font-normal">{t('colStatus')}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {cells.map((c) => (
              <tr key={`${c.warehouse}/${c.code}`} className="border-b last:border-0">
                <td className="py-1.5 pr-4 font-mono">
                  {c.warehouse} · {c.code}
                </td>
                <td className="py-1.5 pr-4">{tst(c.storage)}</td>
                <td className="py-1.5 pr-4 text-right">{c.pct}%</td>
                <td className="py-1.5 pr-4 text-right">{format.number(c.qty)}</td>
                <td className="py-1.5 pr-4 text-right">
                  {format.number(c.capacity)}
                  {c.uom ? ` ${tu(c.uom)}` : ''}
                </td>
                <td className="py-1.5 pr-4 text-right">{c.items}</td>
                <td className="py-1.5">
                  {c.status === 'empty' ? (
                    t('legendEmpty')
                  ) : c.status === 'ok' ? (
                    t('statusOk')
                  ) : (
                    <StatusBadge status={c.status} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

export default async function CellsPage({ searchParams }: { searchParams: SearchParams }) {
  const scope = await getScope();
  const [t, cells, sp] = await Promise.all([
    getTranslations('Cells'),
    loadCells(scope.current?.id),
    searchParams,
  ]);

  // Find a cell: ?q= (a code, parsed leniently), ?aisle=, ?f= (status filter)
  const query = parseCellQuery(one(sp.q).slice(0, 40));
  const aisleParam = one(sp.aisle).toUpperCase();
  if (/^[A-Z]$/.test(aisleParam)) query.aisle = aisleParam;
  const f = one(sp.f);
  const filter = (CELL_FILTERS as readonly string[]).includes(f) ? (f as CellFilter) : undefined;
  const searching = isActive(query, filter);
  const found = searching ? cells.filter((c) => matchesCell(c, query, filter)) : [];
  const aisles = [...new Set(cells.map((c) => c.aisle))].sort();

  // Warehouse → aisle → cells. One warehouse shows its aisles; "all" shows
  // each warehouse under its own heading.
  const shown = scope.current ? [scope.current] : scope.warehouses;
  const groups = shown.map((w) => {
    const aisles = new Map<string, CellView[]>();
    for (const cell of cells.filter((c) => c.warehouse === w.code))
      aisles.set(cell.aisle, [...(aisles.get(cell.aisle) ?? []), cell]);
    return { warehouse: w, aisles };
  });

  const nearlyFull = cells.filter((c) => c.status === 'nearlyFull' || c.status === 'full').length;
  const empty = cells.filter((c) => c.status === 'empty').length;

  return (
    <div className="container space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">
            {t('title')}
            <span className="text-muted-foreground">
              {' · '}
              {scope.current ? scope.current.name : t('allWarehouses')}
            </span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('subtitle', { cells: cells.length, full: nearlyFull, empty })}
          </p>
        </div>
        <FillLegend />
      </div>
      <PageHelp page="cells" />

      <section aria-labelledby="find-cell" className="panel space-y-4">
        <h2 id="find-cell" className="text-lg font-semibold">
          {t('findTitle')}
        </h2>
        <CellSearch aisles={aisles} />
        {searching && (
          <div aria-live="polite" className="space-y-3 border-t pt-4">
            <p className="text-sm text-muted-foreground">
              {t('findFound', { count: found.length })}
            </p>
            {found.length > 0 && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2">
                {found.map((c, i) => (
                  <CellTile
                    key={`${c.warehouse}/${c.code}`}
                    cell={c}
                    index={Math.min(i, 12)}
                    showWarehouse={!scope.current}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {groups.map(({ warehouse, aisles }) => (
        <div key={warehouse.code} className="space-y-8">
          {!scope.current && (
            <h2 className="border-b pb-2 text-xl font-semibold">
              {warehouse.name}{' '}
              <span className="text-sm font-normal text-muted-foreground">{warehouse.city}</span>
            </h2>
          )}
          {[...aisles].map(([aisle, list]) => (
            <Aisle key={aisle} aisle={aisle} cells={list} />
          ))}
        </div>
      ))}

      <CellTable cells={cells} />
    </div>
  );
}
