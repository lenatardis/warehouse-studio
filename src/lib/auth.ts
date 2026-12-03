import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import { env } from '@/env';
import { prisma } from './prisma';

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

/** The signed-in user; sends anyone else to the login page. */
export async function requireUser() {
  const session = await getSession();
  if (!session) redirect('/login');
  return session.user;
}
