import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import type { CurrentUser } from './auth';
import { prisma } from './prisma';

/** Message keys under "Live.events"; params are filled into the message. */
export type ActivityKind =
  | 'picked'
  | 'moved'
  | 'adjusted'
  | 'receiptSaved'
  | 'receiptPosted'
  | 'receiptCancelled'
  | 'draftDeleted'
  | 'paymentAdded'
  | 'paymentDeleted'
  | 'transferSaved'
  | 'transferShipped'
  | 'transferReceived'
  | 'productChanged'
  | 'supplierChanged';

/** Display name in presence and notes: a demo visitor's animal, else the user's name. */
export const visitorName = (user: CurrentUser) => user.actor ?? user.name;

/**
 * Tell other open pages that something changed. Best effort: a failure here
 * never fails the action itself. Rows older than a day are pruned on the way.
 */
export async function recordActivity(
  user: CurrentUser,
  kind: ActivityKind,
  params: Record<string, string | number> = {},
) {
  try {
    await prisma.$transaction([
      prisma.activity.create({
        data: {
          visitorId: user.visitorId,
          name: visitorName(user),
          isDemo: user.isDemo,
          kind,
          params: params as Prisma.InputJsonObject,
        },
      }),
      prisma.activity.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - 24 * 3600_000) } },
      }),
    ]);
  } catch (e) {
    console.error('recordActivity failed', e);
  }
}
