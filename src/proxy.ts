import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/lib/auth';

/**
 * Everything except the login page needs a signed-in user. The session is
 * validated (not just "a cookie exists"); server actions also check it
 * themselves, because they need to know who acts.
 */
export async function proxy(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers });
  const onLogin = request.nextUrl.pathname === '/login';

  if (!session && !onLogin) {
    const url = new URL('/login', request.url);
    const back = request.nextUrl.pathname + request.nextUrl.search;
    if (back !== '/') url.searchParams.set('next', back);
    return NextResponse.redirect(url);
  }
  if (session && onLogin) return NextResponse.redirect(new URL('/', request.url));
  return NextResponse.next();
}

export const config = {
  // Skip the auth API itself, Next's assets and files with an extension (favicon etc.).
  matcher: ['/((?!api/auth|_next/static|_next/image|.*\\.[a-z0-9]+$).*)'],
};
