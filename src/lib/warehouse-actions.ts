'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { ALL, WAREHOUSE_COOKIE } from './warehouses';
import { prisma } from './prisma';

/** Switch the warehouse the pages show (a warehouse code, or "ALL"). */
export async function setWarehouse(code: string): Promise<void> {
  if (code !== ALL && !(await prisma.warehouse.findUnique({ where: { code } }))) return;
  (await cookies()).set(WAREHOUSE_COOKIE, code, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });
  revalidatePath('/', 'layout');
}
