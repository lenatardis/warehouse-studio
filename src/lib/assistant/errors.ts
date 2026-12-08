/**
 * Google answers 429 for both its per-minute and its per-day limits. Only the
 * daily one is worth a different message: waiting a minute won't help, the
 * quota resets at midnight Pacific. The error text is the response body, which
 * names the quota (e.g. "GenerateRequestsPerDayPerProjectPerModel-FreeTier")
 * or carries the code "quota_exceeded".
 */
export const isDailyQuota = (message: string) => /PerDay|quota_exceeded/i.test(message);
