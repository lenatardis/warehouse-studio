/**
 * Which warehouse the pages show: one warehouse, or all of them together.
 * Everyone sees every warehouse; the choice is a per-browser cookie, like the
 * language.
 */
import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { prisma } from './prisma';

export const WAREHOUSE_COOKIE = 'warehouse';
/** Cookie value for "all warehouses together". */
export const ALL = 'ALL';

export type WarehouseInfo = { id: number; code: string; name: string; city: string };

export type Scope = {
  warehouses: WarehouseInfo[];
  /** The selected warehouse, or null for "all warehouses". */
  current: WarehouseInfo | null;
};

export const getScope = cache(async (): Promise<Scope> => {
  const [warehouses, jar] = await Promise.all([
    prisma.warehouse.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, code: true, name: true, city: true },
    }),
    cookies(),
  ]);
  const picked = jar.get(WAREHOUSE_COOKIE)?.value;
  if (picked === ALL) return { warehouses, current: null };
  // No choice yet (or a warehouse that no longer exists): the main one, the first.
  const current = warehouses.find((w) => w.code === picked) ?? warehouses[0] ?? null;
  return { warehouses, current };
});

/** A Prisma filter for cells in the current scope (no filter for "all"). */
export const cellScope = (scope: Scope) => (scope.current ? { warehouseId: scope.current.id } : {});
