'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ArrowLeftRight,
  Grid3x3,
  LayoutDashboard,
  Package,
  PackagePlus,
  Truck,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const LINKS: {
  href: string;
  key: 'dashboard' | 'products' | 'cells' | 'movements' | 'receipts' | 'transfers' | 'suppliers';
  icon: LucideIcon;
}[] = [
  { href: '/', key: 'dashboard', icon: LayoutDashboard },
  { href: '/products', key: 'products', icon: Package },
  { href: '/cells', key: 'cells', icon: Grid3x3 },
  { href: '/movements', key: 'movements', icon: ArrowLeftRight },
  { href: '/receipts', key: 'receipts', icon: PackagePlus },
  { href: '/transfers', key: 'transfers', icon: Waypoints },
  { href: '/suppliers', key: 'suppliers', icon: Truck },
];

const isActive = (href: string, pathname: string) =>
  href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);

/** The main navigation, as a vertical list. Used in the sidebar and in the mobile menu. */
export function AppNav({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations('Nav');
  const pathname = usePathname();

  return (
    <nav aria-label={t('label')}>
      <ul className="space-y-0.5">
        {LINKS.map(({ href, key, icon: Icon }) => {
          const active = isActive(href, pathname);
          return (
            <li key={href}>
              <Link
                href={href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                  active
                    ? 'bg-white/10 font-medium text-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-primary'
                    : 'text-muted-foreground hover:bg-white/5 hover:text-foreground',
                )}
              >
                <Icon aria-hidden className={cn('size-4 shrink-0', active && 'text-primary')} />
                {t(key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
