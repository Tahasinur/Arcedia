import { ENGINE_NAMES, gameName, type Engine, type License } from '@arcedia/contracts';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { ProductCard, ProductGrid } from '@/components/ProductCard';
import { ScrollReveal } from '@/components/motion/ScrollReveal';
import { StaggerText } from '@/components/motion/StaggerText';
import { SearchSortSelect } from '@/components/SearchSort';
import { Link } from '@/i18n/navigation';
import { api, currency } from '@/lib/api';
import type { Category, ProductSummary, SearchResult } from '@/lib/types';

type Params = Record<string, string | undefined>;
const FILTER_KEYS = [
  'q',
  'type',
  'category',
  'subcategory',
  'store',
  'minPrice',
  'maxPrice',
  'minRating',
  'engine',
  'game',
  'license',
  'onSale',
  'inStock',
  'sort',
];

function href(params: Params, patch: Params) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries({
    ...params,
    ...patch,
    ...(!('page' in patch) && { page: undefined }),
  })) {
    if (v) next.set(k, v);
  }
  const qs = next.toString();
  return qs ? `/search?${qs}` : '/search';
}

export async function generateMetadata({
  searchParams,
}: PageProps<'/[locale]/search'>): Promise<Metadata> {
  const q = (await searchParams).q;
  const t = await getTranslations('search');
  return { title: typeof q === 'string' ? t('resultsFor', { q }) : t('title') };
}

export default async function SearchPage({ searchParams }: PageProps<'/[locale]/search'>) {
  const raw = await searchParams;
  const params: Params = Object.fromEntries(
    FILTER_KEYS.concat('page').map((k) => [
      k,
      typeof raw[k] === 'string' ? (raw[k] as string) : undefined,
    ]),
  );
  const t = await getTranslations('search');
  const tp = await getTranslations('product');
  const tn = await getTranslations('nav');
  const locale = (await getLocale()) as 'es' | 'en';
  const cur = await currency();

  const query = new URLSearchParams({ currency: cur, limit: '24' });
  for (const [k, v] of Object.entries(params)) if (v) query.set(k, v);
  const [result, categories] = await Promise.all([
    api<SearchResult>(`/products?${query}`, { auth: false }),
    api<Category[]>('/categories', { auth: false, revalidate: 300 }),
  ]);
  // Few keyword matches ("something scary for a cave level"): ask the AI service for listings
  // that match the meaning of the query instead.
  const exclude = new Set(result.items.map((p) => p.id));
  const semantic =
    params.q && result.total < 4 && !params.page
      ? await api<{ items: ProductSummary[] }>(
          `/ai/search?${new URLSearchParams({ q: params.q, currency: cur, limit: '8' })}`,
          { auth: false },
        )
          .then((r) => r.items.filter((p) => !exclude.has(p.id)))
          .catch(() => [])
      : [];
  const activeCategory = categories.find((c) => c.slug === params.category);
  const hasFilters = FILTER_KEYS.some((k) => k !== 'sort' && k !== 'q' && params[k]);
  const { facets } = result;

  /** One choice in a filter group; choosing the active one again clears it. */
  const choice = (key: string, value: string, label: string, count?: number) => {
    const active = params[key] === value;
    return (
      <li key={value}>
        <Link
          href={href(params, { [key]: active ? undefined : value })}
          aria-current={active || undefined}
          className={`flex min-h-[36px] items-center gap-2 rounded px-1 py-1.5 hover:bg-white ${active ? 'font-semibold text-accent-700' : 'text-stone-700'}`}
        >
          <span
            className={`h-4 w-4 shrink-0 rounded-sm border-2 ${active ? 'border-accent-600 bg-accent-600 shadow-[inset_0_0_0_2px_white]' : 'border-stone-300 bg-white'}`}
          />
          <span className="flex-1">{label}</span>
          {count !== undefined && <span className="text-stone-500">{count}</span>}
        </Link>
      </li>
    );
  };
  const group = (title: string, items: React.ReactNode[]) =>
    items.length > 0 && (
      <div>
        <h2 className="mb-1 font-semibold">{title}</h2>
        <ul>{items}</ul>
      </div>
    );

  const heading = params.q
    ? t('resultsFor', { q: params.q })
    : params.game
      ? `${t('game')} ${gameName(params.game)}`
      : (activeCategory?.name[locale] ??
        (params.type === 'commission' ? tn('commissions') : t('title')));

  return (
    <div className="container-12 py-10">
      <div className="grid-12 mb-8 items-end border-b border-stone-200/80 pb-6">
        <div className="col-span-4 sm:col-span-5 lg:col-span-8">
          <StaggerText text={heading} as="h1" className="type-display text-ink" />
          <p className="type-body mt-2 text-stone-500">{t('count', { count: result.total })}</p>
        </div>
        <form
          className="col-span-4 flex items-center gap-2 text-sm sm:col-span-3 sm:justify-end lg:col-span-4"
          action={`/${locale}/search`}
        >
          {Object.entries(params).map(([k, v]) =>
            v && k !== 'sort' && k !== 'page' ? (
              <input key={k} type="hidden" name={k} value={v} />
            ) : null,
          )}
          <label htmlFor="sort" className="text-stone-600">
            {t('sort')}
          </label>
          <SearchSortSelect
            defaultValue={params.sort ?? (params.q ? 'relevance' : 'bestselling')}
            options={(
              ['relevance', 'bestselling', 'newest', 'price_asc', 'price_desc', 'rating'] as const
            ).map((s) => ({ value: s, label: t(`sorts.${s}`) }))}
          />
          <noscript>
            <button className="btn-outline py-2">{t('apply')}</button>
          </noscript>
        </form>
      </div>

      <div className="grid-12">
        {/* On small screens the filters stay folded behind this button. */}
        <input type="checkbox" id="filters" className="peer sr-only lg:hidden" />
        <label
          htmlFor="filters"
          className="btn-outline col-span-4 w-fit peer-focus-visible:ring-2 peer-focus-visible:ring-accent-500 sm:col-span-8 lg:hidden"
        >
          {t('showFilters')}
        </label>
        <aside className="col-span-4 hidden space-y-6 text-sm peer-checked:block sm:col-span-8 lg:col-span-3 lg:block">
          {hasFilters && (
            <Link
              href={params.q ? `/search?q=${encodeURIComponent(params.q)}` : '/search'}
              className="inline-block font-semibold text-accent-600 hover:underline"
            >
              {t('clear')}
            </Link>
          )}
          {group(
            t('type'),
            (['asset', 'commission'] as const).map((type) =>
              choice(
                'type',
                type,
                tp(`types.${type}`),
                facets.types.find((f) => f.slug === type)?.count ?? 0,
              ),
            ),
          )}
          <div>
            <h2 className="mb-1 font-semibold">{t('category')}</h2>
            <ul>
              {categories.map((c) => (
                <li key={c.slug}>
                  <Link
                    href={href(params, { category: c.slug, subcategory: undefined })}
                    aria-current={c.slug === params.category || undefined}
                    className={`flex justify-between gap-2 rounded px-1 py-1 hover:bg-white ${c.slug === params.category ? 'font-semibold text-accent-700' : 'text-stone-700'}`}
                  >
                    {c.name[locale]}
                    {/* Counts follow the other filters, so they are hidden once a category is chosen. */}
                    {!params.category && (
                      <span className="text-stone-500">
                        {facets.categories.find((f) => f.slug === c.slug)?.count ?? 0}
                      </span>
                    )}
                  </Link>
                  {c.slug === params.category && (
                    <ul className="mb-1 ml-3 border-l-2 border-stone-200 pl-2">
                      {c.subcategories.map((s) => (
                        <li key={s.slug}>
                          <Link
                            href={href(params, { subcategory: s.slug })}
                            className={`block py-0.5 hover:underline ${s.slug === params.subcategory ? 'font-semibold text-accent-700' : 'text-stone-600'}`}
                          >
                            {s.name[locale]}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <form action={`/${locale}/search`} className="space-y-2">
            {Object.entries(params).map(([k, v]) =>
              v && !['minPrice', 'maxPrice', 'page'].includes(k) ? (
                <input key={k} type="hidden" name={k} value={v} />
              ) : null,
            )}
            <h2 className="font-semibold">
              {t('price')} ({cur === 'BDT' ? '৳' : '$'})
            </h2>
            <div className="flex gap-2">
              {(['min', 'max'] as const).map((k) => (
                <input
                  key={k}
                  name={`${k}Price`}
                  type="number"
                  min={0}
                  defaultValue={params[`${k}Price`]}
                  placeholder={t(k)}
                  aria-label={`${t('price')}: ${t(k)}`}
                  className="field px-3 py-2"
                />
              ))}
            </div>
            <button className="btn-outline w-full py-2">{t('apply')}</button>
          </form>

          {group(
            t('rating'),
            ['4', '3'].map((n) => choice('minRating', n, t('stars', { n }))),
          )}
          {group(
            t('engine'),
            facets.engines
              .filter((f) => f.slug !== 'any' || params.engine === 'any')
              .map((f) => choice('engine', f.slug, ENGINE_NAMES[f.slug as Engine])),
          )}
          {group(
            t('game'),
            facets.games.map((f) => choice('game', f.slug, gameName(f.slug), f.count)),
          )}
          {group(
            t('license'),
            facets.licenses.map((f) =>
              choice('license', f.slug, tp(`licenses.${f.slug as License}`), f.count),
            ),
          )}
          <ul>
            {choice('onSale', 'true', t('onSale'))}
            {choice('inStock', 'true', t('inStock'))}
          </ul>
        </aside>

        <section className="col-span-4 sm:col-span-8 lg:col-span-9">
          <ScrollReveal>
            {result.items.length === 0 && semantic.length === 0 ? (
              <p className="card p-10 text-center text-stone-600">{t('noResults')}</p>
            ) : result.items.length === 0 ? null : (
              <ProductGrid>
                {result.items.map((p, i) => (
                  <ProductCard key={p.id} product={p} priority={i < 4} />
                ))}
              </ProductGrid>
            )}
          </ScrollReveal>
          {semantic.length > 0 && (
            <div className={result.items.length ? 'mt-10' : ''}>
              <h2 className="font-display text-2xl">{t('semanticTitle')}</h2>
              <p className="mb-4 text-sm text-stone-500">{t('semanticText')}</p>
              <ProductGrid>
                {semantic.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </ProductGrid>
            </div>
          )}
          {result.pages > 1 && (
            <nav
              aria-label={tn('pagination')}
              className="mt-10 flex items-center justify-center gap-3 text-sm"
            >
              {result.page > 1 && (
                <Link
                  href={href(params, { page: String(result.page - 1) })}
                  className="btn-outline py-2"
                >
                  {t('prev')}
                </Link>
              )}
              <span className="text-stone-600">
                {t('page', { page: result.page, pages: result.pages })}
              </span>
              {result.page < result.pages && (
                <Link
                  href={href(params, { page: String(result.page + 1) })}
                  className="btn-outline py-2"
                >
                  {t('next')}
                </Link>
              )}
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
