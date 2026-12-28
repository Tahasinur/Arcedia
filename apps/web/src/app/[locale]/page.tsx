import { APPROVED_GAMES } from '@arcedia/contracts';
import { getTranslations } from 'next-intl/server';
import { CategoryIcon } from '@/components/CategoryIcon';
import { ProductRail } from '@/components/ProductRail';
import { TradeWindow } from '@/components/TradeWindow';
import { Link } from '@/i18n/navigation';
import { api, currency, session } from '@/lib/api';
import type { HomeData, ProductSummary } from '@/lib/types';

export default async function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = (await params) as { locale: 'es' | 'en' };
  const t = await getTranslations('home');
  const tc = await getTranslations('common');
  const cur = await currency();
  const home = await api<HomeData>(`/storefront/home?currency=${cur}`, {
    auth: false,
    revalidate: 60,
  }).catch(() => null);
  // Signed-in shoppers get picks based on their wishlist and purchases (AI service).
  const forYou = (await session())
    ? await api<{ basedOn: number; items: ProductSummary[] }>(`/ai/recommendations?currency=${cur}`)
        .then((r) => (r.basedOn > 0 ? r.items : []))
        .catch(() => [])
    : [];
  const featured = home?.bestSellers.find((p) => p.listingType === 'asset' && p.image);

  return (
    <>
      <section className="bg-night text-white">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 lg:grid-cols-[1.1fr_1fr] lg:py-16">
          <div>
            <h1 className="max-w-xl font-display text-4xl leading-[1.1] text-balance sm:text-5xl">
              {t('heroTitle')}
            </h1>
            <p className="mt-5 max-w-lg text-lg text-stone-200">{t('heroSubtitle')}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/search?type=asset" className="btn-accent px-6 py-3 text-base">
                {t('heroCta')}
              </Link>
              <Link href="/search?type=commission" className="btn-outline px-6 py-3 text-base">
                {t('heroSell')}
              </Link>
            </div>
          </div>
          {featured && <TradeWindow product={featured} />}
        </div>
      </section>

      {!home && (
        <section className="mx-auto max-w-2xl px-4 py-12 text-center" role="alert">
          <div className="card space-y-4 p-8">
            <p className="text-sm text-stone-600">{t('loadError')}</p>
            <a href={`/${locale}`} className="btn-outline min-h-[44px]">
              {tc('retry')}
            </a>
          </div>
        </section>
      )}

      {home && (
        <>
          <section className="mx-auto max-w-7xl px-4 pt-12 pb-6">
            <h2 className="mb-5 font-display text-3xl">{t('shopByCategory')}</h2>
            <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {home.categories.map((c) => (
                <li key={c.slug}>
                  <Link
                    href={`/search?category=${c.slug}`}
                    className="card flex h-full items-center gap-3 p-3 hover:border-accent-500 sm:p-4"
                  >
                    <CategoryIcon name={c.icon} className="h-7 w-7 shrink-0 text-accent-600" />
                    <span>
                      <span className="block leading-tight font-semibold">{c.name[locale]}</span>
                      <span className="text-sm text-stone-500">
                        {t('products', { count: c.count })}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          {forYou.length > 0 && <ProductRail title={t('forYou')} items={forYou} />}
          <ProductRail
            title={t('bestSellers')}
            items={home.bestSellers}
            href="/search?sort=bestselling"
          />
          <ProductRail
            title={t('commissions')}
            text={t('commissionsText')}
            items={home.commissions.slice(0, 4)}
            href="/search?type=commission"
          />
          <section className="my-6 bg-night-soft text-white">
            <div className="mx-auto max-w-7xl px-4 py-10">
              <h2 className="font-display text-3xl">{t('games')}</h2>
              <p className="mt-2 max-w-2xl text-stone-200">{t('gamesText')}</p>
              <ul className="mt-5 flex flex-wrap gap-3">
                {APPROVED_GAMES.map((g) => (
                  <li key={g.slug}>
                    <Link href={`/search?game=${g.slug}`} className="btn-outline px-4 text-base">
                      {g.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>
          <ProductRail
            title={t('newArrivals')}
            items={home.newArrivals.slice(0, 4)}
            href="/search?sort=newest"
          />
          <ProductRail
            title={t('deals')}
            items={home.deals.slice(0, 4)}
            href="/search?onSale=true"
          />
          <section className="mx-auto max-w-7xl px-4 py-8">
            <h2 className="mb-5 font-display text-3xl">{t('stores')}</h2>
            <ul className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
              {home.stores.slice(0, 8).map((s) => (
                <li key={s.id}>
                  <Link href={`/s/${s.slug}`} className="group flex items-start gap-3">
                    <span
                      className="pixel-corners grid h-12 w-12 shrink-0 place-items-center font-display text-xl text-white [--step:3px]"
                      style={{ background: s.accentColor }}
                    >
                      {s.name.slice(0, 1)}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold group-hover:underline">{s.name}</span>
                      <span className="line-clamp-2 text-sm text-stone-500">{s.description}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}
