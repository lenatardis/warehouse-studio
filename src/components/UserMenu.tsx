import { LogOut, UserRound } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { logout } from '@/app/login/actions';

/** Who is signed in, and the sign-out button (bottom of the sidebar / drawer). */
export async function UserMenu({ name, email }: { name: string; email: string }) {
  const t = await getTranslations('Login');
  return (
    <div className="flex items-center gap-2 border-t pt-3">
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
  );
}
