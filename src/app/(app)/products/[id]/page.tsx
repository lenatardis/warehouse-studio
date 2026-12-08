import { userCan } from '@/lib/auth';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { localName } from '@/lib/localized';
import { prisma } from '@/lib/prisma';
import { formatAttributes, toPairs } from '@/lib/variants';
import { LotLabel, RxBadge, StorageBadge } from '@/components/Badges';
import { cellHref } from '@/lib/cells';
import { EditProductForm } from './EditProductForm';
import { VariantActions, VariantDialog } from './VariantEditor';
import { PageHelp } from '@/components/help/PageHelp';
import { InfoTip } from '@/components/InfoTip';
import { RegisterPanel } from './RegisterPanel';
import { registerRx } from '@/lib/register/checks';

/** Categories that are registered as medicines (the register panel shows even when nothing is linked). */
const REGISTERED_CATEGORIES = new Set(['MEDICINES', 'VITAMINS', 'ANTISEPTICS']);

export default async function ProductDetails({ params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const product = await prisma.product.findUnique({
    where: { id },
    select: {
      id: true,
      sku: true,
      name: true,
      nameUk: true,
      uom: true,
      category: true,
      rx: true,
      storage: true,
      createdAt: true,
      variants: {
        orderBy: { id: 'asc' },
        select: {
          id: true,
          attributes: true,
          regNumber: true,
          register: {
            select: {
              regNumber: true,
              tradeName: true,
              inn: true,
              form: true,
              dispensing: true,
              dispensingText: true,
              composition: true,
              pharmGroup: true,
              atc: true,
              applicant: true,
              applicantCountry: true,
              manufacturer: true,
              manufacturerCountry: true,
              validUntil: true,
              terminatedOn: true,
              terminationReason: true,
              shelfLifeText: true,
              instructionUrl: true,
            },
          },
          _count: { select: { receiptLines: true } },
          units: {
            // The lot to pick first (FEFO) on top.
            orderBy: [
              { cell: { warehouseId: 'asc' } },
              { lot: { expiresAt: 'asc' } },
              { cell: { code: 'asc' } },
            ],
            select: {
              id: true,
              qty: true,
              cell: { select: { code: true, warehouse: { select: { code: true } } } },
              lot: { select: { id: true, number: true, expiresAt: true } },
              _count: { select: { movements: true } },
            },
          },
        },
      },
    },
  });
  if (!product) notFound();

  const [editable, locale, registerSource] = await Promise.all([
    userCan('catalog'),
    getLocale(),
    prisma.registerSource.findUnique({
      where: { id: 1 },
      select: { fetchedOn: true, latestRegistration: true },
    }),
  ]);
  const [t, tt, tc, tu, tcat, format] = await Promise.all([
    getTranslations('ProductPage'),
    getTranslations('Tips'),
    getTranslations('Common'),
    getTranslations('Units'),
    getTranslations('Category'),
    getFormatter(),
  ]);
  const created = format.dateTime(product.createdAt, { dateStyle: 'medium', timeStyle: 'short' });
  const unit = tu(product.uom);
  const qty = (n: number) => `${format.number(n)} ${unit}`;

  const variants = product.variants.map((v) => {
    const stocked = v.units.filter((u) => u.qty > 0);
    const total = stocked.reduce((s, u) => s + u.qty, 0);
    const hasHistory = v.units.some((u) => u._count.movements > 0);
    // Same order of reasons as the server check in deleteVariant.
    const blockedReason =
      total > 0
        ? t('blockedStock')
        : hasHistory
          ? t('blockedHistory')
          : v._count.receiptLines > 0
            ? t('blockedReceipts')
            : null;
    // Total per warehouse, in warehouse order.
    const split = new Map<string, number>();
    for (const u of stocked)
      if (u.cell) split.set(u.cell.warehouse.code, (split.get(u.cell.warehouse.code) ?? 0) + u.qty);
    return {
      id: v.id,
      split: [...split],
      label: formatAttributes(v.attributes, locale),
      pairs: toPairs(v.attributes),
      regNumber: v.regNumber,
      register: v.register,
      stocked,
      total,
      blockedReason,
    };
  });
  const grandTotal = variants.reduce((s, v) => s + v.total, 0);
  // The register's answer for the Rx flag, when the linked registrations agree.
  const rxFromRegister = registerRx(
    variants.flatMap((v) => (v.register ? [v.register.dispensing] : [])),
  );
  // Words from our names to search the register with one click: "Нурофен", "ібупрофен", "ibuprofen".
  const registerHints = [
    ...new Set(
      [product.nameUk ?? '', product.name]
        .flatMap((n) => n.split(/[^\p{L}-]+/u))
        .filter((w) => w.length >= 4)
        .map((w) => w.toLowerCase()),
    ),
  ].slice(0, 4);
  // Attribute names already used on this product, offered while typing.
  const keySuggestions = [...new Set(variants.flatMap((v) => v.pairs.map((p) => p.key)))];

  return (
    <div className="container space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">
            <span className="font-mono">{product.sku}</span>
            <span className="text-muted-foreground"> - </span>
            {localName(product, locale)}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{tcat(product.category)}</span>
            <RxBadge rx={product.rx} />
            <StorageBadge storage={product.storage} />
            <span aria-hidden>·</span>
            <span>{t('created', { id: product.id, date: created })}</span>
          </p>
        </div>
        <Link
          href="/products"
          className="inline-flex h-9 items-center rounded-md border border-input bg-secondary px-3 text-sm text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-hover hover:text-primary"
        >
          {tc('back')}
        </Link>
      </div>
      <PageHelp page="product" />

      <section aria-labelledby="stock-heading" className="panel space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="space-y-1">
            <h2 id="stock-heading" className="flex items-center gap-1.5 text-lg font-semibold">
              {t('stock')}
              <InfoTip>{tt('variants')}</InfoTip>
            </h2>
            <p className="text-sm text-muted-foreground tabular-nums">
              {t('stockSummary', { qty: qty(grandTotal), variants: variants.length })}
              {' · '}
              <Link href={`/movements?q=${encodeURIComponent(product.sku)}`} className="link">
                {t('history')}
              </Link>
            </p>
          </div>
          {editable && (
            <VariantDialog
              productId={product.id}
              sku={product.sku}
              keySuggestions={keySuggestions}
              registerHints={registerHints}
            />
          )}
        </div>

        {variants.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noVariants')}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="py-2 pr-4 font-normal">{t('colVariant')}</th>
                  <th className="py-2 pr-4 font-normal">{t('colLots')}</th>
                  <th className="py-2 pr-4 text-right font-normal">{t('colTotal')}</th>
                  <th className="py-2 font-normal">
                    <span className="sr-only">{t('colActions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v) => (
                  <tr key={v.id} className="border-b align-top last:border-0">
                    <td className="py-2 pr-4">{v.label}</td>
                    <td className="py-2 pr-4">
                      {v.stocked.length === 0 ? (
                        <span className="text-muted-foreground">{t('notStocked')}</span>
                      ) : (
                        <ul className="space-y-1.5">
                          {v.stocked.map((u) => (
                            <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              {u.cell ? (
                                <Link
                                  href={cellHref(u.cell.warehouse.code, u.cell.code)}
                                  className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 whitespace-nowrap hover:bg-hover"
                                >
                                  <span className="text-xs text-muted-foreground">
                                    {u.cell.warehouse.code}
                                  </span>
                                  <span className="font-mono">{u.cell.code}</span>
                                  <span className="text-muted-foreground tabular-nums">
                                    {qty(u.qty)}
                                  </span>
                                </Link>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 rounded-md border border-dashed px-2 py-0.5 whitespace-nowrap">
                                  {t('noCell')}
                                  <span className="text-muted-foreground tabular-nums">
                                    {qty(u.qty)}
                                  </span>
                                </span>
                              )}
                              <LotLabel
                                id={u.lot.id}
                                number={u.lot.number}
                                expiresAt={u.lot.expiresAt}
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="py-2 pr-4 text-right font-medium whitespace-nowrap tabular-nums">
                      {qty(v.total)}
                      {v.split.length > 1 && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          {v.split.map(([w, n]) => `${w} ${format.number(n)}`).join(' · ')}
                        </span>
                      )}
                    </td>
                    <td className="py-2">
                      {editable && (
                        <VariantActions
                          productId={product.id}
                          sku={product.sku}
                          variantId={v.id}
                          label={v.label}
                          pairs={v.pairs}
                          keySuggestions={keySuggestions}
                          blockedReason={v.blockedReason}
                          registerHints={registerHints}
                          linked={
                            v.register
                              ? { regNumber: v.register.regNumber, tradeName: v.register.tradeName }
                              : null
                          }
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {(REGISTERED_CATEGORIES.has(product.category) || variants.some((v) => v.register)) &&
        variants.length > 0 && (
          <RegisterPanel
            productId={product.id}
            productRx={product.rx}
            rxFromRegister={editable ? rxFromRegister : null}
            variants={variants}
            source={registerSource}
          />
        )}

      <section
        aria-labelledby="details-heading"
        className={editable ? 'panel space-y-3' : 'hidden'}
      >
        <div className="space-y-1">
          <h2 id="details-heading" className="flex items-center gap-1.5 text-lg font-semibold">
            {t('details')}
            <InfoTip>{t('detailsTip')}</InfoTip>
          </h2>
          <p className="max-w-2xl text-sm text-muted-foreground">{t('detailsText')}</p>
        </div>
        <EditProductForm
          id={product.id}
          sku={product.sku}
          name={product.name}
          nameUk={product.nameUk ?? ''}
          category={product.category}
          storage={product.storage}
          uom={product.uom}
          rx={product.rx}
          rxFromRegister={rxFromRegister}
        />
      </section>
    </div>
  );
}
