import Link from 'next/link';
import { Warehouse } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/auth';
import { UserMenu } from '@/components/UserMenu';
import { AppNav } from '@/components/AppNav';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { MobileMenu } from '@/components/MobileMenu';
import { LiveProvider } from '@/components/live/LiveProvider';
import { HereNow, OnlineNow } from '@/components/live/Presence';
import { DemoNotice } from '@/components/DemoNotice';
import { WarehouseSwitch } from '@/components/WarehouseSwitch';
import { ScanButton } from '@/components/scan/ScanButton';
import { getScope } from '@/lib/warehouses';
import { assistantEnabled } from '@/lib/assistant/chat';
import { AssistantWidget } from '@/components/assistant/AssistantWidget';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [user, t, scope] = await Promise.all([requireUser(), getTranslations('App'), getScope()]);
  const warehouseSwitch = (
    <WarehouseSwitch warehouses={scope.warehouses} current={scope.current?.code ?? 'ALL'} />
  );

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
    <LiveProvider>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm shadow focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t('skip')}
      </a>
      <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] print:block print:bg-white">
        {/* Sidebar (lg and up): dark slate, using the .dark theme tokens */}
        <aside className="dark sticky top-0 hidden h-dvh flex-col gap-8 overflow-y-auto bg-sidebar p-4 text-foreground lg:flex print:hidden!">
          {brand}
          <div className="flex-1 space-y-6">
            <div className="space-y-2">
              {warehouseSwitch}
              <ScanButton />
            </div>
            <AppNav />
          </div>
          <div className="space-y-3">
            <OnlineNow />
            <LanguageSwitcher />
            <UserMenu user={user} />
          </div>
        </aside>

        {/* Top bar (below lg) */}
        <header className="dark sticky top-0 z-40 flex h-14 items-center justify-between gap-3 bg-sidebar px-4 text-foreground lg:hidden print:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <MobileMenu
              brand={brand}
              footer={
                <div className="space-y-3">
                  {warehouseSwitch}
                  <OnlineNow />
                  <UserMenu user={user} />
                </div>
              }
            />
            <Link href="/" className="truncate font-semibold">
              {t('name')}
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <ScanButton compact />
            <LanguageSwitcher />
          </div>
        </header>

        <main id="main" tabIndex={-1} className="min-w-0 pt-2 pb-16 outline-none lg:pt-4">
          <div className="container pb-0 print:hidden">
            <DemoNotice />
          </div>
          {children}
        </main>
      </div>
      <HereNow />
      {assistantEnabled() && <AssistantWidget />}
    </LiveProvider>
  );
}
