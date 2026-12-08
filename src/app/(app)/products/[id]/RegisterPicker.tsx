'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useDebouncedCallback } from 'use-debounce';
import { Search, X } from 'lucide-react';
import { searchRegisterAction, type RegisterMatch } from '../actions';

export type LinkedRegistration = { regNumber: string; tradeName: string } | null;

/**
 * Link a variant to its registration certificate: search the State Register
 * of Medicines by name or UA/… number, pick one. The server checks the number again.
 */
export function RegisterPicker({
  value,
  onChange,
  suggestions = [],
}: {
  value: LinkedRegistration;
  onChange: (v: LinkedRegistration) => void;
  /** Words from the product's names to search with one click (e.g. Нурофен, ibuprofen). */
  suggestions?: string[];
}) {
  const t = useTranslations('Register');
  const uid = useId();
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<RegisterMatch[] | null>(null);
  const [pending, startTransition] = useTransition();

  const search = useDebouncedCallback((q: string) => {
    if (q.trim().length < 2) {
      setMatches(null);
      return;
    }
    startTransition(async () => setMatches(await searchRegisterAction(q)));
  }, 300);

  return (
    <div className="space-y-2 text-sm">
      <label htmlFor={`${uid}-q`} className="block text-xs text-muted-foreground">
        {t('field')}
      </label>
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2">
          <span className="min-w-0">
            <span className="font-medium">{value.tradeName}</span>{' '}
            <span className="font-mono text-xs text-muted-foreground">{value.regNumber}</span>
          </span>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded p-1 text-muted-foreground hover:bg-hover hover:text-primary"
            aria-label={t('clear')}
            title={t('clear')}
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              id={`${uid}-q`}
              type="search"
              value={query}
              maxLength={60}
              placeholder={t('searchPlaceholder')}
              aria-describedby={`${uid}-hint`}
              aria-busy={pending}
              onChange={(e) => {
                setQuery(e.target.value);
                search(e.target.value);
              }}
              className="h-9 w-full rounded-md border border-input bg-background pr-2 pl-8 text-sm"
            />
          </div>
          <p id={`${uid}-hint`} className="text-xs text-muted-foreground">
            {t('fieldHint')}
          </p>
          {suggestions.length > 0 && (
            <p className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">{t('suggest')}</span>
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setQuery(s);
                    search(s);
                    search.flush();
                  }}
                  className="rounded-full border px-2 py-0.5 hover:bg-hover hover:text-primary"
                >
                  {s}
                </button>
              ))}
            </p>
          )}
          {matches &&
            (matches.length === 0 ? (
              <p className="text-muted-foreground">{t('noMatches')}</p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-1">
                {matches.map((m) => (
                  <li key={m.regNumber}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange({ regNumber: m.regNumber, tradeName: m.tradeName });
                        setQuery('');
                        setMatches(null);
                      }}
                      className="w-full rounded px-2 py-1.5 text-left hover:bg-hover"
                    >
                      <span className="font-medium">{m.tradeName}</span>{' '}
                      <span className="font-mono text-xs text-muted-foreground">{m.regNumber}</span>
                      {m.inactive && (
                        <span className="ml-1 text-xs text-destructive">· {t('state.ended')}</span>
                      )}
                      <span className="block text-xs text-muted-foreground">
                        {t(`dispensing.${m.dispensing as 'RX'}`)} · {m.form}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ))}
        </>
      )}
    </div>
  );
}
