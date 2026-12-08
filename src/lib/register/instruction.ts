/**
 * Fetch an official instruction for use from the State Expert Centre's site
 * and turn it into clean HTML. Only URLs that come from the register table
 * are ever passed in, and only that one host is accepted.
 */
import 'server-only';
import { instructionHtml } from './mht';

const HOST = 'www.drlz.com.ua';
const MAX_BYTES = 10_000_000;

export async function loadInstruction(url: string): Promise<string | null> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return null;
  }
  if (target.hostname !== HOST) return null;
  target.protocol = 'https:'; // the register lists http links; the site redirects to https
  try {
    const res = await fetch(target, {
      signal: AbortSignal.timeout(20_000),
      // Instructions rarely change: keep a fetched copy for a week.
      next: { revalidate: 7 * 24 * 3600 },
    });
    if (!res.ok) return null;
    const size = Number(res.headers.get('content-length') ?? 0);
    if (size > MAX_BYTES) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) return null;
    return instructionHtml(bytes)?.trim() || null;
  } catch (e) {
    console.error('instruction fetch failed', target.href, e instanceof Error ? e.message : e);
    return null;
  }
}
