import { APPROVED_GAMES } from '@arcedia/contracts';
import { ArrowRight } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { CategoryIcon } from '@/components/CategoryIcon';
import { HeroParallax } from '@/components/motion/HeroParallax';
import { ScrollReveal } from '@/components/motion/ScrollReveal';
import { StaggerText } from '@/components/motion/StaggerText';
import { WebGLHero, type HeroGlassCard } from '@/components/motion/WebGLHero';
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
  const forYou = (await session())
    ? await api<{ basedOn: number; items: ProductSummary[] }>(`/ai/recommendations?currency=${cur}`)
        .then((r) => (r.basedOn > 0 ? r.items : []))
        .catch(() => [])
    : [];
  const featured = home?.bestSellers.find((p) => p.listingType === 'asset' && p.image);

  // Build real in-app frosted glass option cards for the 3D WebGL hero fan.
  const allListings = home
    ? [...home.bestSellers, ...home.newArrivals, ...home.commissions, ...home.deals]
    : [];
  const heroCards: HeroGlassCard[] = home
    ? home.categories.slice(0, 8).map((c, idx) => {
        const match = allListings.find((p) => p.category === c.slug && p.image);
        const fallbackImg = allListings[idx % Math.max(1, allListings.length)]?.image;
        return {
          slug: c.slug,
          title: c.name[locale],
          subtitle: t('products', { count: c.count }),
          href: `/search?category=${c.slug}`,
          image: match?.image ?? fallbackImg ?? featured?.image ?? null,
        };
      })
    : [
        { slug: 'mods', title: 'Mods', subtitle: t('heroCta'), href: '/search?category=mods' },
        { slug: 'maps', title: 'Maps', subtitle: t('heroCta'), href: '/search?category=maps' },
        {
          slug: 'models-3d',
          title: '3D Models',
          subtitle: t('heroCta'),
          href: '/search?category=models-3d',
        },
        {
          slug: 'art-2d',
          title: '2D Art',
          subtitle: t('heroCta'),
          href: '/search?category=art-2d',
        },
        { slug: 'audio', title: 'Audio', subtitle: t('heroCta'), href: '/search?category=audio' },
      ];

  return (
    <>
      {/* Awwwards-grade Full-Bleed WebGL 3D Glass Hero: mobile shows 3D orbital deck FIRST, desktop frames 12-col editorial lockup */}
      <section className="relative flex flex-col overflow-hidden bg-[#080912] text-white lg:block">
        {/* Single responsive Three.js WebGL 3D Scene (fluid GLSL backdrop + floor grid + orbital crystal glass cards) */}
        <div className="relative order-1 z-[1] h-[310px] w-full sm:h-[380px] lg:absolute lg:inset-0 lg:order-none lg:h-full">
          <WebGLHero cards={heroCards} label={t('heroTitle')} />
        </div>

        {/* Soft studio readability gradient on desktop so foreground display typography stays ultra-crisp */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-[5] hidden w-[48%] bg-gradient-to-r from-[#080912] via-[#080912]/80 to-transparent lg:block"
        />

        <div className="container-12 grid-12 pointer-events-none relative order-2 z-10 items-center pt-3 pb-12 lg:order-none lg:min-h-[600px] lg:py-20">
          <HeroParallax className="pointer-events-auto col-span-4 sm:col-span-8 lg:col-span-5">
            {/* Subtle glass studio eyebrow pill */}
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] px-3.5 py-1.5 text-xs font-medium tracking-wide text-stone-300 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-accent-500 shadow-[0_0_8px_#7c3aed]" />
              <span>SafeTrade Escrow · 3D Asset Marketplace</span>
            </div>

            <StaggerText
              text={t('heroTitle')}
              as="h1"
              className="font-sans text-[clamp(2rem,3.6vw,3.25rem)] leading-[1.06] font-bold tracking-[-0.03em] text-balance text-white"
            />
            <p className="type-body mt-5 max-w-md text-stone-300">{t('heroSubtitle')}</p>
            <div className="mt-8 flex flex-wrap items-center gap-6">
              <Link
                href="/search?type=asset"
                className="btn-primary group relative overflow-hidden rounded-full px-7 py-3.5 text-base shadow-[0_0_32px_-8px_rgba(124,58,237,0.85)]"
              >
                <span>{t('heroCta')}</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
              </Link>
              <Link
                href="/search?type=commission"
                className="inline-flex min-h-[44px] items-center text-sm font-medium text-stone-300 underline-offset-4 transition-colors hover:text-white hover:underline"
              >
                {t('heroSell')}
              </Link>
            </div>
          </HeroParallax>
        </div>
      </section>

      {!home && (
        <section className="container-12 py-12 text-center" role="alert">
          <div className="card mx-auto max-w-xl space-y-4 p-8">
            <p className="type-body text-stone-600">{t('loadError')}</p>
            <a href={`/${locale}`} className="btn-outline min-h-[44px]">
              {tc('retry')}
            </a>
          </div>
        </section>
      )}

      {home && (
        <>
          {/* Categories — aligned cleanly to the 12-column grid */}
          <section className="container-12 pt-14 pb-6">
            <ScrollReveal>
              <h2 className="type-title mb-6 border-b border-stone-200/80 pb-4 text-ink">
                {t('shopByCategory')}
              </h2>
              <ul className="grid-12">
                {home.categories.map((c) => (
                  <li key={c.slug} className="col-span-2 sm:col-span-4 lg:col-span-3">
                    <Link
                      href={`/search?category=${c.slug}`}
                      className="card-interactive group flex h-full items-center gap-3.5 p-4"
                    >
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-stone-100 text-stone-700 transition-colors duration-200 group-hover:bg-accent-50 group-hover:text-accent-600">
                        <CategoryIcon name={c.icon} className="h-5 w-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="type-body block truncate font-semibold text-ink transition-colors group-hover:text-accent-600">
                          {c.name[locale]}
                        </span>
                        <span className="text-sm text-stone-500">
                          {t('products', { count: c.count })}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </ScrollReveal>
          </section>

          {forYou.length > 0 && <ProductRail title={t('forYou')} items={forYou} />}
          <ProductRail
            title={t('bestSellers')}
            items={home.bestSellers}
            href="/search?sort=bestselling"
          />

          {/* SafeTrade Spotlight — scroll-linked reveal in 12-col split */}
          {featured && (
            <section className="container-12 py-8">
              <ScrollReveal parallax={10}>
                <div className="grid-12 items-center rounded-2xl bg-night p-6 text-white sm:p-10">
                  <div className="col-span-4 space-y-4 sm:col-span-8 lg:col-span-6">
                    <h2 className="type-title text-white">{t('commissions')}</h2>
                    <p className="type-body max-w-md text-stone-300">{t('commissionsText')}</p>
                    <Link href="/search?type=commission" className="btn-primary group mt-2">
                      <span>{t('seeAll')}</span>
                      <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                    </Link>
                  </div>
                  <div className="col-span-4 sm:col-span-8 lg:col-span-6">
                    <TradeWindow product={featured} />
                  </div>
                </div>
              </ScrollReveal>
            </section>
          )}

          <ProductRail
            title={t('commissions')}
            text={t('commissionsText')}
            items={home.commissions.slice(0, 4)}
            href="/search?type=commission"
          />

          {/* Approved Games band — quiet neutral dark surface, single accent hover */}
          <section className="my-8 border-y border-white/8 bg-night-soft text-white">
            <ScrollReveal className="container-12 grid-12 items-center py-12">
              <div className="col-span-4 sm:col-span-8 lg:col-span-5">
                <h2 className="type-title text-white">{t('games')}</h2>
                <p className="type-body mt-2 text-stone-300">{t('gamesText')}</p>
              </div>
              <ul className="col-span-4 flex flex-wrap gap-3 sm:col-span-8 lg:col-span-7 lg:justify-end">
                {APPROVED_GAMES.map((g) => (
                  <li key={g.slug}>
                    <Link
                      href={`/search?game=${g.slug}`}
                      className="btn border border-white/15 bg-white/5 px-4 text-sm text-white hover:border-accent-500 hover:bg-accent-600"
                    >
                      {g.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </ScrollReveal>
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

          {/* Creators — quiet neutral avatars, 12-column grid */}
          <section className="container-12 py-10">
            <ScrollReveal>
              <h2 className="type-title mb-6 border-b border-stone-200/80 pb-4 text-ink">
                {t('stores')}
              </h2>
              <ul className="grid-12">
                {home.stores.slice(0, 8).map((s) => (
                  <li key={s.id} className="col-span-4 sm:col-span-4 lg:col-span-3">
                    <Link
                      href={`/s/${s.slug}`}
                      className="card-interactive group flex h-full items-start gap-3.5 p-4"
                    >
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-night font-display text-xl text-white transition-colors duration-200 group-hover:bg-accent-600">
                        {s.name.slice(0, 1)}
                      </span>
                      <span className="min-w-0">
                        <span className="type-body block truncate font-semibold text-ink transition-colors group-hover:text-accent-600">
                          {s.name}
                        </span>
                        <span className="line-clamp-2 text-sm text-stone-500">{s.description}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </ScrollReveal>
          </section>
        </>
      )}
    </>
  );
}
