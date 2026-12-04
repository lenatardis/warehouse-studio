import 'server-only';
import { getLocale, getTranslations } from 'next-intl/server';
import { localName } from './localized';

/**
 * Who did something, for logs: the user's name in the visitor's language, or "Demo · Otter" for a
 * demo visitor (they share one account; `actor` tells them apart).
 */
export async function getByName() {
  const [t, ta, locale] = await Promise.all([
    getTranslations('Live'),
    getTranslations('Animals'),
    getLocale(),
  ]);
  return (
    user: { name: string; nameUk?: string | null } | null | undefined,
    actor: string | null | undefined,
  ) => {
    if (actor) return t('demoBy', { animal: ta.has(actor as never) ? ta(actor as never) : actor });
    return user ? localName(user, locale) : '-';
  };
}
