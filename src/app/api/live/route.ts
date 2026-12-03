import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { visitorName } from '@/lib/activity';
import { prisma } from '@/lib/prisma';

/** A visitor counts as online if their page checked in within this window. */
const ONLINE_MS = 30_000;

const Body = z.object({
  path: z.string().startsWith('/').max(200),
  /** The newest change this page has seen; omitted on the first check. */
  since: z.number().int().nonnegative().optional(),
});

/**
 * Polled by every open page (see LiveProvider): records "I'm here, on this
 * page", and answers with who else is online and what changed since `since`.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  const { path, since } = parsed.data;

  const name = visitorName(user);
  await prisma.presence.upsert({
    where: { visitorId: user.visitorId },
    create: { visitorId: user.visitorId, userId: user.id, name, isDemo: user.isDemo, path },
    update: { name, isDemo: user.isDemo, path },
  });

  const [online, latest, events] = await Promise.all([
    prisma.presence.findMany({
      where: { updatedAt: { gte: new Date(Date.now() - ONLINE_MS) } },
      orderBy: { updatedAt: 'asc' },
      select: { visitorId: true, name: true, isDemo: true, path: true },
    }),
    prisma.activity.findFirst({ orderBy: { id: 'desc' }, select: { id: true } }),
    since === undefined
      ? Promise.resolve([])
      : prisma.activity.findMany({
          where: { id: { gt: since }, visitorId: { not: user.visitorId } },
          orderBy: { id: 'asc' },
          take: 20,
          select: { id: true, name: true, isDemo: true, kind: true, params: true },
        }),
  ]);

  return NextResponse.json(
    { me: user.visitorId, online, latest: latest?.id ?? 0, events },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
