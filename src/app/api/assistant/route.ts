import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getLocale } from 'next-intl/server';
import { env } from '@/env';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getScope } from '@/lib/warehouses';
import { getOrigin } from '@/lib/origin';
import { askAssistant, assistantEnabled } from '@/lib/assistant/chat';
import { takeQuestion } from '@/lib/assistant/limits';

/** Several Gemini rounds can take a while; the client gives up sooner. */
export const maxDuration = 60;

const MAX_BODY = 20_000;

const Body = z.object({
  /** The conversation so far, the newest question last. */
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1)
    .max(12)
    .refine(
      (m) => m.at(-1)?.role === 'user' && m.at(-1)!.text.length <= 500,
      'last must be a short question',
    ),
});

const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** A visitor's network address, hashed (never stored in the clear). */
function addressKey(request: Request) {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip');
  if (!ip) return null;
  return `ip:${createHash('sha256').update(`${env.BETTER_AUTH_SECRET}:${ip}`).digest('hex').slice(0, 32)}`;
}

/**
 * The warehouse assistant (bottom-right chat). Signed-in visitors only,
 * same-origin JSON only, limited per visitor / address / day, read-only.
 */
export async function POST(request: Request) {
  if (!assistantEnabled()) return json({ error: 'off' }, 404);
  // Same site only: a page elsewhere can't use a visitor's session to ask.
  const origin = request.headers.get('origin');
  if (!origin || origin !== (await getOrigin())) return json({ error: 'forbidden' }, 403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return json({ error: 'bad request' }, 415);
  }
  const user = await getCurrentUser();
  if (!user) return json({ error: 'signed out' }, 401);

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: 'too large' }, 413);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json({ error: 'bad request' }, 400);
  }
  const parsed = Body.safeParse(data);
  if (!parsed.success) return json({ error: 'bad request' }, 400);

  const limit = await takeQuestion(prisma, {
    visitor: `v:${user.visitorId}`,
    address: addressKey(request),
  });
  if (!limit.ok) return json({ error: 'limit', reason: limit.reason }, 429);

  const [locale, scope] = await Promise.all([getLocale(), getScope()]);
  const result = await askAssistant(parsed.data.messages, locale, scope);
  // Google's daily quota reads like our own daily limit to the visitor.
  if (!result.ok && result.error === 'daily') return json({ error: 'limit', reason: 'daily' }, 429);
  if (!result.ok) return json({ error: result.error }, result.error === 'busy' ? 503 : 502);
  return json({ text: result.text, links: result.links, navigate: result.navigate });
}
