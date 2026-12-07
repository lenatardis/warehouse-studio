import { describe, expect, it } from 'vitest';
import { LIMITS, takeQuestion } from '@/lib/assistant/limits';
import { db, withCleanDatabase } from './helpers';

withCleanDatabase();

const keys = (visitor: string, address: string | null = 'ip:a') => ({
  visitor: `v:${visitor}`,
  address,
});

describe('assistant usage limits', () => {
  it('allows a visitor their hourly questions, then refuses', async () => {
    for (let i = 0; i < LIMITS.perVisitorPerHour; i++) {
      expect(await takeQuestion(db, keys('otter'))).toEqual({ ok: true });
    }
    expect(await takeQuestion(db, keys('otter'))).toEqual({ ok: false, reason: 'visitor' });
    // Another visitor from another network is unaffected.
    expect(await takeQuestion(db, keys('lynx', 'ip:b'))).toEqual({ ok: true });
  });

  it('allows the visitor again after an hour', async () => {
    const start = new Date('2026-12-07T10:00:00Z');
    for (let i = 0; i < LIMITS.perVisitorPerHour; i++) await takeQuestion(db, keys('otter'), start);
    const later = new Date(start.getTime() + 61 * 60_000);
    expect(await takeQuestion(db, keys('otter'), later)).toEqual({ ok: true });
  });

  it('limits one network address even when the visitor id changes', async () => {
    for (let i = 0; i < LIMITS.perAddressPerHour; i++) {
      expect((await takeQuestion(db, keys(`v${i}`, 'ip:script'))).ok).toBe(true);
    }
    expect(await takeQuestion(db, keys('fresh', 'ip:script'))).toEqual({
      ok: false,
      reason: 'address',
    });
  });

  it('stops everyone at the daily cap', async () => {
    const now = new Date();
    await db.assistantRequest.createMany({
      data: Array.from({ length: LIMITS.everyonePerDay }, (_, i) => ({
        key: `v:x${i}`,
        createdAt: now,
      })),
    });
    expect(await takeQuestion(db, keys('newcomer', null))).toEqual({ ok: false, reason: 'daily' });
  });

  it('refused questions are not recorded, and parallel requests cannot overshoot', async () => {
    const results = await Promise.all(
      Array.from({ length: LIMITS.perVisitorPerHour + 5 }, () => takeQuestion(db, keys('racer'))),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(LIMITS.perVisitorPerHour);
    expect(await db.assistantRequest.count({ where: { key: 'v:racer' } })).toBe(
      LIMITS.perVisitorPerHour,
    );
  });
});
