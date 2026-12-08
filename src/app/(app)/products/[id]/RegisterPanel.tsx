import { getFormatter, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { CircleAlert, ExternalLink, FileText } from 'lucide-react';
import type { Dispensing } from '@/generated/prisma/client';
import { InfoTip } from '@/components/InfoTip';
import { isoDate, today } from '@/lib/lots';
import { registrationState, rxMismatch } from '@/lib/register/checks';
import { REGISTER_SOURCE } from '@/lib/register/parse';
import { cn } from '@/lib/utils';
import { ApplyRegisterRx } from './ApplyRegisterRx';

export type RegisterEntryView = {
  regNumber: string;
  tradeName: string;
  inn: string | null;
  form: string;
  dispensing: Dispensing;
  dispensingText: string | null;
  composition: string | null;
  pharmGroup: string | null;
  atc: string | null;
  applicant: string | null;
  applicantCountry: string | null;
  manufacturer: string | null;
  manufacturerCountry: string | null;
  validUntil: Date | null;
  terminatedOn: Date | null;
  terminationReason: string | null;
  shelfLifeText: string | null;
  instructionUrl: string | null;
};

const BADGE =
  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] leading-none font-semibold whitespace-nowrap';
const DISPENSING_STYLE: Record<Dispensing, string> = {
  RX: 'bg-violet-100 text-violet-900',
  HOSPITAL: 'bg-violet-100 text-violet-900',
  OTC: 'bg-emerald-100 text-emerald-900',
  MIXED: 'bg-amber-100 text-amber-900',
  UNKNOWN: 'bg-muted text-muted-foreground',
};

/**
 * Official data from Ukraine's State Register of Medicines for each variant,
 * and what doesn't agree with our catalogue. The register's own text is shown
 * as published (Ukrainian); nothing here is rewritten or summarised.
 */
export async function RegisterPanel({
  productId,
  rxFromRegister,
  productRx,
  variants,
  source,
}: {
  productId: number;
  /** The register's answer for the Rx flag (null: undecided, or the visitor can't edit). */
  rxFromRegister: boolean | null;
  productRx: boolean;
  variants: { id: number; label: string; register: RegisterEntryView | null }[];
  source: { fetchedOn: Date; latestRegistration: Date } | null;
}) {
  const [t, tt, tv, format] = await Promise.all([
    getTranslations('Register'),
    getTranslations('Tips'),
    getTranslations('Variants'),
    getFormatter(),
  ]);
  const day = (d: Date) => format.dateTime(d, { dateStyle: 'medium', timeZone: 'UTC' });
  const now = isoDate(today());

  // Variants that share a registration (e.g. two pack sizes) share one card.
  const groups = new Map<string, { entry: RegisterEntryView; labels: string[] }>();
  const unlinked: string[] = [];
  for (const v of variants) {
    if (!v.register) unlinked.push(v.label);
    else {
      const g = groups.get(v.register.regNumber);
      if (g) g.labels.push(v.label);
      else groups.set(v.register.regNumber, { entry: v.register, labels: [v.label] });
    }
  }

  return (
    <section aria-labelledby="register-heading" className="panel space-y-4">
      <div className="space-y-1">
        <h2 id="register-heading" className="flex items-center gap-1.5 text-lg font-semibold">
          {t('title')}
          <InfoTip>{tt('register')}</InfoTip>
        </h2>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      {[...groups.values()].map(({ entry: e, labels }) => {
        const state = registrationState(
          {
            validUntil: e.validUntil && isoDate(e.validUntil),
            terminatedOn: e.terminatedOn && isoDate(e.terminatedOn),
          },
          now,
        );
        const mismatch = rxMismatch(productRx, e.dispensing);
        const country = (name: string | null, c: string | null) =>
          name ? (c ? `${name} (${c})` : name) : null;
        const rows: [string, React.ReactNode][] = [
          [t('inn'), e.inn],
          [t('composition'), e.composition],
          [t('form'), e.form],
          [t('atc'), [e.atc, e.pharmGroup].filter(Boolean).join(' · ') || null],
          [t('manufacturer'), country(e.manufacturer, e.manufacturerCountry)],
          [t('applicant'), country(e.applicant, e.applicantCountry)],
          [t('validUntil'), e.validUntil ? day(e.validUntil) : t('unlimited')],
          [t('shelfLife'), e.shelfLifeText],
          [t('dispensingText'), e.dispensingText],
        ];
        return (
          <article key={e.regNumber} className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">{labels.join('; ')}</p>
                <h3 className="font-semibold">
                  {e.tradeName}
                  <span className="ml-2 font-mono text-sm font-normal text-muted-foreground">
                    {e.regNumber}
                  </span>
                </h3>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className={cn(BADGE, DISPENSING_STYLE[e.dispensing])}>
                  {t(`dispensing.${e.dispensing}`)}
                </span>
                {state !== 'valid' && (
                  <span className={cn(BADGE, 'bg-destructive/10 text-destructive')}>
                    <CircleAlert aria-hidden className="size-3" />
                    {t(`state.${state}`)}
                  </span>
                )}
              </div>
            </div>

            {(mismatch || state !== 'valid' || e.dispensing === 'MIXED') && (
              <ul className="space-y-1 text-sm">
                {mismatch && (
                  <Warning>
                    {t('rxMismatch', {
                      catalogue: t(productRx ? 'catalogueRx' : 'catalogueOtc'),
                      register: t(`dispensing.${e.dispensing}`),
                    })}
                    {rxFromRegister !== null && rxFromRegister !== productRx && (
                      <ApplyRegisterRx productId={productId} />
                    )}
                  </Warning>
                )}
                {e.dispensing === 'MIXED' && <Warning>{t('mixed')}</Warning>}
                {state === 'ended' && e.validUntil && (
                  <Warning>{t('ended', { date: day(e.validUntil) })}</Warning>
                )}
                {state === 'terminated' && e.terminatedOn && (
                  <Warning>
                    {t('terminated', { date: day(e.terminatedOn) })}
                    {e.terminationReason && ` (${e.terminationReason})`}
                  </Warning>
                )}
              </ul>
            )}

            <details className="group text-sm">
              <summary className="cursor-pointer text-primary select-none hover:underline">
                {t('more')}
              </summary>
              <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-[12rem_1fr]">
                {rows
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="select-text">{v}</dd>
                    </div>
                  ))}
              </dl>
            </details>

            {e.instructionUrl && (
              <p className="text-sm">
                <Link
                  href={`/instructions/${e.regNumber}`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-1.5 link"
                >
                  <FileText aria-hidden className="size-4" />
                  {t('instruction')}
                  <ExternalLink aria-hidden className="size-3" />
                  <span className="sr-only">{t('newTab')}</span>
                </Link>
              </p>
            )}
          </article>
        );
      })}

      {unlinked.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t('unlinked', { variants: unlinked.join(' · '), edit: tv('edit') })}
        </p>
      )}

      <p className="border-t pt-3 text-xs text-muted-foreground">
        {t.rich('source', {
          link: (chunks) => (
            <a
              href={REGISTER_SOURCE.page}
              target="_blank"
              rel="noopener noreferrer"
              className="link"
            >
              {chunks}
            </a>
          ),
          licence: REGISTER_SOURCE.licence,
        })}
        {source &&
          ` ${t('asOf', { fetched: day(source.fetchedOn), latest: day(source.latestRegistration) })}`}
      </p>
    </section>
  );
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-1.5 text-amber-900">
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </li>
  );
}
