import './globals.css';
import Link from 'next/link';
import { Toaster } from 'sonner';
import { Warehouse } from 'lucide-react';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { AppNav } from '@/components/AppNav';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { MobileMenu } from '@/components/MobileMenu';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const t = await getTranslations('App');

  const brand = (
    <Link href="/" className="flex items-center gap-2.5 font-semibold">
      <span className="inline-flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Warehouse aria-hidden className="size-4" />
      </span>
      <span className="leading-tight">
        {t('name')}
        <span className="block text-xs font-normal text-muted-foreground">{t('tagline')}</span>
      </span>
    </Link>
  );

  return (
    <html lang={locale}>
      <body className="min-h-dvh antialiased">
        <NextIntlClientProvider>
          <a
            href="#main"
            className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm shadow focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
          >
            {t('skip')}
          </a>
          <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
            {/* Sidebar (lg and up): dark slate, using the .dark theme tokens */}
            <aside className="dark sticky top-0 hidden h-dvh flex-col gap-8 overflow-y-auto bg-sidebar p-4 text-foreground lg:flex">
              {brand}
              <div className="flex-1">
                <AppNav />
              </div>
              <div>
                <LanguageSwitcher />
              </div>
            </aside>

            {/* Top bar (below lg) */}
            <header className="dark sticky top-0 z-40 flex h-14 items-center justify-between gap-3 bg-sidebar px-4 text-foreground lg:hidden">
              <div className="flex min-w-0 items-center gap-2">
                <MobileMenu brand={brand} />
                <Link href="/" className="truncate font-semibold">
                  {t('name')}
                </Link>
              </div>
              <LanguageSwitcher />
            </header>

            <main id="main" tabIndex={-1} className="min-w-0 py-2 outline-none lg:py-4">
              {children}
            </main>
          </div>
          <Toaster richColors position="top-right" />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
