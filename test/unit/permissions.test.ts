import { describe, expect, it } from 'vitest';
import { can } from '@/lib/permissions';

describe('permissions', () => {
  it('storekeepers handle goods, accountants handle money, admins do both', () => {
    expect(can('STOREKEEPER', 'stock')).toBe(true);
    expect(can('STOREKEEPER', 'receipts')).toBe(true);
    expect(can('STOREKEEPER', 'payments')).toBe(false);
    expect(can('STOREKEEPER', 'cancelReceipt')).toBe(false);
    expect(can('ACCOUNTANT', 'payments')).toBe(true);
    expect(can('ACCOUNTANT', 'stock')).toBe(false);
    expect(can('ACCOUNTANT', 'receipts')).toBe(false);
    expect(can('ACCOUNTANT', 'catalog')).toBe(false);
    for (const p of [
      'stock',
      'receipts',
      'catalog',
      'payments',
      'cancelReceipt',
      'suppliers',
    ] as const)
      expect(can('ADMIN', p)).toBe(true);
  });
});
