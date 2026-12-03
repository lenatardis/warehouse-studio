import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { defaultLocale, isLocale, LOCALE_COOKIE } from './config';
import { TIME_ZONE } from '@/lib/dates';

export default getRequestConfig(async () => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  // Only known locales reach the dynamic import below.
  const locale = isLocale(value) ? value : defaultLocale;

  return {
    locale,
    // One fixed zone for server and browser, so dates render identically on both.
    timeZone: TIME_ZONE,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
