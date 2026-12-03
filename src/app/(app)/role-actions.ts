'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { DEMO_ROLE_COOKIE, isDemoRole } from '@/lib/permissions';

/** Demo account only: which role to try the app as (kept per browser, in a cookie). */
export async function setDemoRole(role: string) {
  const user = await requireUser();
  if (!user.isDemo || !isDemoRole(role)) return;
  (await cookies()).set(DEMO_ROLE_COOKIE, role, {
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
    sameSite: 'lax',
    httpOnly: true,
  });
  revalidatePath('/', 'layout');
}
