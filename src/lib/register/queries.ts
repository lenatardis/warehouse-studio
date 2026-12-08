/**
 * Product filters for the State Register checks (same rules as checks.ts,
 * written as database conditions).
 */
import type { Prisma } from '@/generated/prisma/client';

/** A variant's registration disagrees with the Rx flag, or has ended / been withdrawn. */
export const registerIssue = (today: Date): Prisma.ProductWhereInput => ({
  OR: [
    { rx: false, variants: { some: { register: { dispensing: { in: ['RX', 'HOSPITAL'] } } } } },
    { rx: true, variants: { some: { register: { dispensing: 'OTC' } } } },
    {
      variants: {
        some: {
          register: { OR: [{ validUntil: { lt: today } }, { terminatedOn: { lt: today } }] },
        },
      },
    },
  ],
});

/** Medicines with a variant that isn't linked to its registration. */
export const registerUnlinked: Prisma.ProductWhereInput = {
  category: 'MEDICINES',
  variants: { some: { regNumber: null } },
};
