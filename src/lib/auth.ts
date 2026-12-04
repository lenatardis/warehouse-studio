import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import { env } from '@/env';
import { prisma } from './prisma';
import { DEMO_USER } from './demo';
import type { Role } from '@/generated/prisma/enums';
import { can, DEMO_ROLE_COOKIE, isDemoRole, type Permission } from './permissions';
import { DEMO_VISITOR_COOKIE, parseVisitorCookie } from './visitors';

export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  // The app answers on its production domain, Vercel preview URLs and localhost;
  // the origin of each request is checked against this list.
  baseURL: {
    allowedHosts: ['warehousestudio.vercel.app', 'warehouse-studio-*.vercel.app', 'localhost:*'],
  },
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  emailAndPassword: {
    enabled: true,
    // Accounts are created by the seed only: the owner's and the demo one.
    disableSignUp: true,
  },
  session: {
    // Keep a signed copy of the session in a cookie for 5 minutes, so most
    // requests don't need a database round trip to check it.
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  plugins: [nextCookies()], // must stay last
});

/** The signed-in user's session, read once per request. */
export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

export type CurrentUser = {
  id: string;
  name: string;
  /** Ukrainian display name, if any. */
  nameUk: string | null;
  email: string;
  /** The role in effect: for the demo account, the one picked in "View as". */
  role: Role;
  isDemo: boolean;
  /** One per browser for demo visitors, the user id otherwise. */
  visitorId: string;
  /** A demo visitor's animal ("otter"), recorded with what they do; null otherwise. */
  actor: string | null;
};

/** The signed-in user with their role, once per request; null when signed out. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await getSession();
  if (!session) return null;
  const { id, name, email } = session.user;
  const isDemo = email === DEMO_USER.email;
  let role: Role;
  let visitorId = id;
  let actor: string | null = null;
  let nameUk: string | null = null;
  if (isDemo) {
    const jar = await cookies();
    const picked = jar.get(DEMO_ROLE_COOKIE)?.value;
    role = isDemoRole(picked) ? picked : 'STOREKEEPER';
    const visitor = parseVisitorCookie(jar.get(DEMO_VISITOR_COOKIE)?.value);
    if (visitor) {
      visitorId = visitor.id;
      actor = visitor.animal;
    }
  } else {
    const row = await prisma.user.findUnique({
      where: { id },
      select: { role: true, nameUk: true },
    });
    role = row?.role ?? 'STOREKEEPER';
    nameUk = row?.nameUk ?? null;
  }
  return { id, name, nameUk, email, role, isDemo, visitorId, actor };
});

/** The signed-in user; sends anyone else to the login page. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return user;
}

/** Whether the signed-in user may do this (for showing or hiding controls). */
export async function userCan(permission: Permission) {
  return can((await requireUser()).role, permission);
}

/**
 * For server actions: null if the user may do this, otherwise a message to
 * show ("Accountants can't do this…").
 */
export async function forbidden(user: CurrentUser, permission: Permission) {
  if (can(user.role, permission)) return null;
  const t = await getTranslations('Roles');
  return t('denied', { role: t(user.role) });
}
