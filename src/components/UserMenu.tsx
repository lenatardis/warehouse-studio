import { LogOut, UserRound } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { logout } from '@/app/login/actions';
import type { CurrentUser } from '@/lib/auth';
import { RoleSwitch } from './RoleSwitch';

/** Who is signed in, and the sign-out button (bottom of the sidebar / drawer). */
export async function UserMenu({ user }: { user: CurrentUser }) {
  const { email } = user;
  const [t, tr, locale] = await Promise.all([
    getTranslations('Login'),
    getTranslations('Roles'),
    getLocale(),
  ]);
  // The shared demo account's name is part of the UI; everyone else's is theirs.
  const name = user.isDemo ? t('demoName') : localName(user, locale);
  return (
    <div className="space-y-3 border-t pt-3">
      {user.isDemo ? (
        <RoleSwitch current={user.role} />
      ) : (
        <p className="text-xs text-muted-foreground">{tr('yourRole', { role: tr(user.role) })}</p>
      )}
      <div className="flex items-center gap-2">
        <UserRound aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 text-sm leading-tight">
          <p className="truncate font-medium">{name}</p>
          <p className="truncate text-xs text-muted-foreground">{email}</p>
        </div>
        <form action={logout}>
          <button
            type="submit"
            title={t('signOut')}
            aria-label={t('signOut')}
            className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-white/10 hover:text-foreground"
          >
            <LogOut aria-hidden className="size-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
