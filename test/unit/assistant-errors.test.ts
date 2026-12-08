import { describe, expect, it } from 'vitest';
import { isDailyQuota } from '@/lib/assistant/errors';

describe('isDailyQuota', () => {
  it('spots the daily quota in a 429 body', () => {
    const body = JSON.stringify({
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
          },
        ],
      },
    });
    expect(isDailyQuota(body)).toBe(true);
    expect(isDailyQuota('{"error":{"code":"quota_exceeded"}}')).toBe(true);
  });

  it('leaves per-minute limits alone', () => {
    expect(isDailyQuota('{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}')).toBe(
      false,
    );
    expect(isDailyQuota('{"error":{"code":"rate_limit_exceeded"}}')).toBe(false);
  });
});
