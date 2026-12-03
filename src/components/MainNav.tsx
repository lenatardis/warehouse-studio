'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/', key: 'dashboard', match: (p: string) => p === '/' },
  { href: '/products', key: 'products', match: (p: string) => p.startsWith('/products') },
  { href: '/cells', key: 'cells', match: (p: string) => p.startsWith('/cells') },
  { href: '/movements', key: 'movements', match: (p: string) => p.startsWith('/movements') },
  { href: '/receipts', key: 'receipts', match: (p: string) => p.startsWith('/receipts') },
  { href: '/suppliers', key: 'suppliers', match: (p: string) => p.startsWith('/suppliers') },
] as const;

export function MainNav() {
  const t = useTranslations('Nav');
  const pathname = usePathname();

  return (
    <nav className="-mx-1 flex min-w-0 gap-1 overflow-x-auto px-1 text-sm">
      {LINKS.map(({ href, key, match }) => {
        const active = match(pathname);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'rounded-md px-3 py-1.5 whitespace-nowrap transition-colors',
              active ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t(key)}
          </Link>
        );
      })}
    </nav>
  );
}
