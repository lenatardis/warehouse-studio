'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Bot, Eraser, LoaderCircle, Send, X } from 'lucide-react';
import { cn } from '@/lib/utils';

type Message = {
  role: 'user' | 'assistant';
  text: string;
  links?: { label: string; href: string }[];
  error?: boolean;
};

/** How much of the conversation goes back with each question. */
const HISTORY = 10;
const TIMEOUT_MS = 45_000;

/**
 * "Ask the warehouse": a round button in the bottom-right corner opens a chat
 * panel. Answers come from /api/assistant; the panel stays open while the
 * user moves between pages (it lives in the app layout).
 */
export function AssistantWidget() {
  const t = useTranslations('Assistant');
  const router = useRouter();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Keep the newest message in view (DOM only, no state).
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, pending]);

  const toggle = () => {
    setOpen((o) => !o);
    if (!open) requestAnimationFrame(() => inputRef.current?.focus());
  };

  const errorText = (status: number, reason?: string) => {
    if (status === 429) {
      return reason === 'daily' ? t('errors.daily') : t('errors.limit');
    }
    if (status === 401) return t('errors.signedOut');
    if (status === 503) return t('errors.busy');
    return t('errors.unavailable');
  };

  const ask = async (question: string) => {
    const text = question.trim().slice(0, 500);
    if (!text || pending) return;
    const next: Message[] = [...messages, { role: 'user', text }];
    setMessages(next);
    setInput('');
    setPending(true);
    const history = next
      .filter((m) => !m.error)
      .slice(-HISTORY)
      .map(({ role, text: body }) => ({ role, text: body.slice(0, 2000) }));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history }),
        signal: controller.signal,
      });
      const body: unknown = await res.json().catch(() => null);
      const data = (body ?? {}) as {
        text?: unknown;
        links?: unknown;
        navigate?: unknown;
        reason?: unknown;
      };
      if (!res.ok || typeof data.text !== 'string') {
        setMessages((m) => [
          ...m,
          {
            role: 'assistant',
            text: errorText(res.status, typeof data.reason === 'string' ? data.reason : undefined),
            error: true,
          },
        ]);
        return;
      }
      const links = Array.isArray(data.links)
        ? data.links.filter(
            (l): l is { label: string; href: string } =>
              typeof l?.label === 'string' &&
              typeof l?.href === 'string' &&
              // Only this site's own pages.
              l.href.startsWith('/') &&
              !l.href.startsWith('//'),
          )
        : [];
      setMessages((m) => [...m, { role: 'assistant', text: data.text as string, links }]);
      if (
        typeof data.navigate === 'string' &&
        data.navigate.startsWith('/') &&
        !data.navigate.startsWith('//')
      ) {
        router.push(data.navigate);
      }
    } catch {
      setMessages((m) => [...m, { role: 'assistant', text: t('errors.network'), error: true }]);
    } finally {
      clearTimeout(timer);
      setPending(false);
      inputRef.current?.focus();
    }
  };

  const suggestions = [t('suggestions.s1'), t('suggestions.s2'), t('suggestions.s3')];

  return (
    <div className="print:hidden">
      {open && (
        <section
          id={`${uid}-panel`}
          role="dialog"
          aria-labelledby={`${uid}-title`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          className="fixed right-4 bottom-20 z-40 flex h-[min(34rem,calc(100dvh-7rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border bg-card shadow-2xl"
        >
          <header className="flex items-start gap-2 border-b bg-primary/10 px-4 py-3">
            <Bot aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <h2 id={`${uid}-title`} className="font-semibold">
                {t('title')}
              </h2>
              <p className="text-xs text-muted-foreground">{t('subtitle')}</p>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                aria-label={t('clear')}
                title={t('clear')}
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-hover hover:text-primary"
              >
                <Eraser aria-hidden className="size-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('close')}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-hover hover:text-primary"
            >
              <X aria-hidden className="size-4" />
            </button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
            {messages.length === 0 && (
              <div className="space-y-3">
                <p className="text-muted-foreground">{t('intro')}</p>
                <div className="flex flex-col items-start gap-1.5">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void ask(s)}
                      className="rounded-full border px-3 py-1 text-left text-xs transition-colors hover:bg-hover hover:text-primary"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={cn('flex', m.role === 'user' && 'justify-end')}>
                <div
                  className={cn(
                    'max-w-[85%] space-y-2 rounded-lg px-3 py-2 whitespace-pre-wrap select-text',
                    m.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : m.error
                        ? 'border border-rose-300 text-rose-700'
                        : 'bg-muted',
                  )}
                >
                  <p>{m.text}</p>
                  {m.links && m.links.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {m.links.map((l) => (
                        <Link
                          key={l.href}
                          href={l.href}
                          className="rounded-full border border-primary/30 bg-card px-2 py-0.5 text-xs text-primary transition-colors hover:bg-hover"
                        >
                          {l.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {pending && (
              <p className="flex items-center gap-2 text-muted-foreground">
                <LoaderCircle aria-hidden className="size-4 animate-spin" />
                {t('thinking')}
              </p>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input);
            }}
            className="space-y-1.5 border-t p-3"
          >
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void ask(input);
                  }
                }}
                rows={2}
                maxLength={500}
                aria-label={t('placeholder')}
                placeholder={t('placeholder')}
                className="min-h-0 flex-1 resize-none rounded-md border bg-background px-2 py-1.5 text-sm"
              />
              <button
                type="submit"
                disabled={pending || !input.trim()}
                aria-label={t('send')}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
              >
                <Send aria-hidden className="size-4" />
              </button>
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground">{t('notice')}</p>
          </form>
        </section>
      )}

      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={open ? `${uid}-panel` : undefined}
        aria-label={open ? t('close') : t('open')}
        title={t('open')}
        className="fixed right-4 bottom-4 z-40 inline-flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        {open ? <X aria-hidden className="size-5" /> : <Bot aria-hidden className="size-6" />}
      </button>
    </div>
  );
}
