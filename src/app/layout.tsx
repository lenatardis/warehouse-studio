import './globals.css';
import Link from 'next/link';
import { Toaster } from 'sonner';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { MainNav } from '@/components/MainNav';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const t = await getTranslations('App');

  return (
    <html lang={locale}>
      <body className="min-h-dvh antialiased">
        <NextIntlClientProvider>
          <header className="border-b">
            <div className="container flex h-14 items-center justify-between gap-3 py-0">
              <div className="flex min-w-0 items-center gap-2 sm:gap-6">
                <Link href="/" className="hidden font-semibold whitespace-nowrap sm:block">
                  {t('name')}
                </Link>
                <MainNav />
              </div>
              <LanguageSwitcher />
            </div>
          </header>
          <main>{children}</main>
          <Toaster richColors position="top-right" />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
