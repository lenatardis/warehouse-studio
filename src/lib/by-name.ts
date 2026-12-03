import 'server-only';
import { getTranslations } from 'next-intl/server';

/**
 * Who did something, for logs: "Warehouse admin", or "Demo · Otter" for a
 * demo visitor (they share one account; `actor` tells them apart).
 */
export async function getByName() {
  const [t, ta] = await Promise.all([getTranslations('Live'), getTranslations('Animals')]);
  return (user: { name: string } | null | undefined, actor: string | null | undefined) => {
    if (actor) return t('demoBy', { animal: ta.has(actor as never) ? ta(actor as never) : actor });
    return user?.name ?? '—';
  };
}
