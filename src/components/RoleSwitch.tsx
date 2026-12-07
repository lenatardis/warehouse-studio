'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { setDemoRole } from '@/app/(app)/role-actions';
import { DEMO_ROLES, type DemoRole } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import { InfoTip } from '@/components/InfoTip';

/** Demo account: "View as Storekeeper / Accountant". */
export function RoleSwitch({ current }: { current: string }) {
  const t = useTranslations('Roles');
  const tt = useTranslations('Tips');
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1">
        <div id="view-as" className="text-xs text-muted-foreground">
          {t('viewAs')}
        </div>
        <InfoTip>{tt('roles')}</InfoTip>
      </div>
      <div
        role="group"
        aria-labelledby="view-as"
        aria-busy={pending}
        className="inline-flex w-full rounded-md border p-0.5 text-sm"
      >
        {DEMO_ROLES.map((role: DemoRole) => {
          const active = role === current;
          return (
            <button
              key={role}
              type="button"
              aria-pressed={active}
              disabled={pending}
              onClick={() => !active && startTransition(() => setDemoRole(role))}
              className={cn(
                'flex-1 rounded px-2 py-1 font-medium transition-colors disabled:opacity-60',
                active
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-white/10 hover:text-foreground',
              )}
            >
              {t(role)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
