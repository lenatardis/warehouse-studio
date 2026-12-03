import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import { DEMO_USER } from '@/lib/demo';
import { DEMO_VISITOR_COOKIE, newVisitorCookie, parseVisitorCookie } from '@/lib/visitors';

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

  const response = NextResponse.next();
  // Each demo browser gets its own animal name (see src/lib/visitors.ts).
  if (
    session?.user.email === DEMO_USER.email &&
    !parseVisitorCookie(request.cookies.get(DEMO_VISITOR_COOKIE)?.value)
  ) {
    const value = newVisitorCookie();
    // Visible to this request's server code too, not only to the next one.
    request.cookies.set(DEMO_VISITOR_COOKIE, value);
    const next = NextResponse.next({ request: { headers: request.headers } });
    next.cookies.set(DEMO_VISITOR_COOKIE, value, {
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
      sameSite: 'lax',
      httpOnly: true,
    });
    return next;
  }
  return response;
}

export const config = {
  // Skip the auth API itself, Next's assets and files with an extension (favicon etc.).
  matcher: ['/((?!api/auth|_next/static|_next/image|.*\\.[a-z0-9]+$).*)'],
};
