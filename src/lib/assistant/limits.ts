/**
 * Usage limits for the assistant, so the free Gemini quota can't be used up
 * by one visitor or a script: per visitor, per network address, and for
 * everyone per day. Counted in the database (serverless instances share no
 * memory), under one lock, so parallel requests can't slip past a limit.
 */
import type { PrismaClient } from '@/generated/prisma/client';

export const LIMITS = {
  perVisitorPerHour: 10,
  perAddressPerHour: 30,
  everyonePerDay: 200,
} as const;

export type LimitResult = { ok: true } | { ok: false; reason: 'visitor' | 'address' | 'daily' };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * Count this question against the limits and record it if it's allowed.
 * `keys` are "v:<visitor>" and "ip:<hashed address>".
 */
export async function takeQuestion(
  db: PrismaClient,
  keys: { visitor: string; address: string | null },
  now = new Date(),
): Promise<LimitResult> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('assistant-limits'))`;
    const hourAgo = new Date(now.getTime() - HOUR);
    const dayAgo = new Date(now.getTime() - DAY);
    const [visitor, address, everyone] = await Promise.all([
      tx.assistantRequest.count({ where: { key: keys.visitor, createdAt: { gt: hourAgo } } }),
      keys.address
        ? tx.assistantRequest.count({ where: { key: keys.address, createdAt: { gt: hourAgo } } })
        : Promise.resolve(0),
      // Each question is recorded under both keys; count visitor rows only.
      tx.assistantRequest.count({
        where: { key: { startsWith: 'v:' }, createdAt: { gt: dayAgo } },
      }),
    ]);
    if (everyone >= LIMITS.everyonePerDay) return { ok: false, reason: 'daily' } as const;
    if (visitor >= LIMITS.perVisitorPerHour) return { ok: false, reason: 'visitor' } as const;
    if (address >= LIMITS.perAddressPerHour) return { ok: false, reason: 'address' } as const;
    await tx.assistantRequest.createMany({
      data: [keys.visitor, ...(keys.address ? [keys.address] : [])].map((key) => ({
        key,
        createdAt: now,
      })),
    });
    // Old rows aren't needed for any limit.
    await tx.assistantRequest.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - 2 * DAY) } },
    });
    return { ok: true } as const;
  });
}
