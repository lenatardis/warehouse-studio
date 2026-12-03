'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { login, loginAsDemo, type LoginState } from './actions';

const initial: LoginState = {};

export function LoginForms({ next }: { next?: string }) {
  const t = useTranslations('Login');
  const [demo, demoAction, demoPending] = useActionState(loginAsDemo, initial);
  const [state, loginAction, pending] = useActionState(login, initial);
  const busy = demoPending || pending;

  return (
    <div className="space-y-8">
      <form action={demoAction} className="space-y-3">
        {next && <input type="hidden" name="next" value={next} />}
        <Button type="submit" size="lg" className="h-12 w-full gap-2 text-base" disabled={busy}>
          {demoPending ? t('signingIn') : t('tryDemo')}
          <ArrowRight aria-hidden className="size-4" />
        </Button>
        <p className="text-center text-sm text-muted-foreground">{t('demoHint')}</p>
        {demo.error && (
          <p role="alert" className="text-sm text-destructive">
            {demo.error}
          </p>
        )}
      </form>

      <div className="flex items-center gap-3 text-xs text-muted-foreground uppercase">
        <span className="h-px flex-1 bg-border" />
        {t('or')}
        <span className="h-px flex-1 bg-border" />
      </div>

      <form action={loginAction} className="space-y-4" aria-describedby="login-error">
        {next && <input type="hidden" name="next" value={next} />}
        <div className="grid gap-2">
          <Label htmlFor="login-email">{t('email')}</Label>
          <Input
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            defaultValue={state.email}
            key={state.email}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="login-password">{t('password')}</Label>
          <Input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </div>
        <p id="login-error" role="alert" className="min-h-5 text-sm text-destructive">
          {state.error}
        </p>
        <Button type="submit" variant="outline" className="w-full" disabled={busy}>
          {pending ? t('signingIn') : t('signIn')}
        </Button>
      </form>
    </div>
  );
}
