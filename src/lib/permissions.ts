/**
 * Who may do what. Every server action checks this; the UI also hides what a
 * role can't use, but that's only for convenience.
 *
 * - Storekeeper: stock operations, receipts (entered from the delivery
 *   paperwork, prices included) and the product catalogue.
 * - Accountant: money after a delivery: payments, cancelling posted receipts,
 *   suppliers.
 * - Admin (the owner): everything.
 * Everyone can see everything.
 */
import type { Role } from '@/generated/prisma/enums';

export type Permission =
  'stock' | 'receipts' | 'catalog' | 'payments' | 'cancelReceipt' | 'suppliers';

const GRANTS: Record<Role, readonly Permission[]> = {
  ADMIN: ['stock', 'receipts', 'catalog', 'payments', 'cancelReceipt', 'suppliers'],
  STOREKEEPER: ['stock', 'receipts', 'catalog'],
  ACCOUNTANT: ['payments', 'cancelReceipt', 'suppliers'],
};

export const can = (role: Role, permission: Permission) => GRANTS[role].includes(permission);

/** Roles a demo visitor can switch between ("View as"). */
export const DEMO_ROLES = ['STOREKEEPER', 'ACCOUNTANT'] as const satisfies readonly Role[];
export type DemoRole = (typeof DEMO_ROLES)[number];
export const isDemoRole = (v: unknown): v is DemoRole =>
  typeof v === 'string' && (DEMO_ROLES as readonly string[]).includes(v);
export const DEMO_ROLE_COOKIE = 'demo-role';
