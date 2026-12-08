import {
  BadgeCheck,
  Bot,
  CalendarClock,
  PackagePlus,
  QrCode,
  ShieldCheck,
  Warehouse,
} from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { DemoNotice } from '@/components/DemoNotice';
import { LoginForms } from './LoginForms';

export async function generateMetadata() {
  const t = await getTranslations('Login');
  return { title: t('title') };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const [{ next }, t, ta] = await Promise.all([
    searchParams,
    getTranslations('Login'),
    getTranslations('App'),
  ]);
  const points = [
    { icon: PackagePlus, text: t('point1') },
    { icon: CalendarClock, text: t('point2') },
    { icon: ShieldCheck, text: t('point3') },
    { icon: BadgeCheck, text: t('point4') },
    { icon: QrCode, text: t('point5') },
    { icon: Bot, text: t('point6') },
  ];

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <section className="dark flex flex-col justify-between gap-8 bg-sidebar p-6 text-foreground sm:px-10 sm:py-8">
        <div className="flex items-center gap-2.5 font-semibold">
          <span className="inline-flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Warehouse aria-hidden className="size-4" />
          </span>
          <span className="leading-tight">
            {ta('name')}
            <span className="block text-xs font-normal text-muted-foreground">{ta('tagline')}</span>
          </span>
        </div>
        <div className="max-w-lg space-y-5">
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            {t('headline')}
          </h1>
          <p className="text-[0.95rem] text-foreground/90">{t('lead')}</p>
          <ul className="space-y-2.5 text-sm text-muted-foreground">
            {points.map(({ icon: Icon, text }) => (
              <li key={text} className="flex gap-3">
                <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        <div className="hidden lg:block">
          <LanguageSwitcher />
        </div>
      </section>

      <main className="flex flex-col items-center justify-center gap-8 bg-canvas p-6 sm:p-10">
        <div className="w-full max-w-sm space-y-8">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold">{t('title')}</h2>
            <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
          </div>
          <LoginForms next={typeof next === 'string' ? next : undefined} />
          <DemoNotice />
        </div>
        <div className="lg:hidden">
          <LanguageSwitcher />
        </div>
      </main>
    </div>
  );
}
