import './globals.css';
import Link from 'next/link';
import { Toaster } from 'sonner';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const t = await getTranslations('App');

  return (
    <html lang={locale}>
      <body className="min-h-dvh antialiased">
        <NextIntlClientProvider>
          <header className="border-b">
            <div className="container flex h-14 items-center justify-between">
              <Link href="/" className="font-semibold">
                {t('name')}
              </Link>
              <LanguageSwitcher />
            </div>
          </header>
          <main className="py-6">{children}</main>
          <Toaster richColors position="top-right" />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
