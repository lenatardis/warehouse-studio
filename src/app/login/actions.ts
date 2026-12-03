'use server';

import { APIError } from 'better-auth/api';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { auth } from '@/lib/auth';
import { DEMO_USER } from '@/lib/demo';

export type LoginState = { error?: string; email?: string };

/** Only same-site paths, so `?next=` can't send anyone to another website. */
function safeNext(value: FormDataEntryValue | null) {
  const next = typeof value === 'string' ? value : '';
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/';
}

async function signIn(email: string, password: string) {
  await auth.api.signInEmail({ body: { email, password }, headers: await headers() });
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const t = await getTranslations('Login.errors');
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  if (!email || !password) return { error: t('required'), email };

  try {
    await signIn(email, password);
  } catch (e) {
    // Wrong email and wrong password get the same answer on purpose.
    if (e instanceof APIError && (e.status === 'UNAUTHORIZED' || e.status === 'BAD_REQUEST'))
      return { error: t('invalid'), email };
    if (e instanceof APIError && e.status === 'TOO_MANY_REQUESTS')
      return { error: t('tooMany'), email };
    console.error('login failed', e);
    return { error: t('failed'), email };
  }
  redirect(safeNext(formData.get('next')));
}

export async function loginAsDemo(_prev: LoginState, formData: FormData): Promise<LoginState> {
  try {
    await signIn(DEMO_USER.email, DEMO_USER.password);
  } catch (e) {
    console.error('demo login failed', e);
    const t = await getTranslations('Login.errors');
    return { error: t('demoUnavailable') };
  }
  redirect(safeNext(formData.get('next')));
}

export async function logout() {
  await auth.api.signOut({ headers: await headers() });
  redirect('/login');
}
