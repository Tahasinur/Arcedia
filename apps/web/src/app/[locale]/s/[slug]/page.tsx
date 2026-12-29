import { ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { FollowStoreButton } from '@/components/FollowStoreButton';
import { ScrollReveal } from '@/components/motion/ScrollReveal';
import { StaggerText } from '@/components/motion/StaggerText';
import { ProductCard, ProductGrid } from '@/components/ProductCard';
import { Rating } from '@/components/Rating';
import { api, ApiError, currency, session } from '@/lib/api';
import type { SearchResult, StoreSummary } from '@/lib/types';

async function loadStore(slug: string) {
  try {
    return await api<StoreSummary>(`/stores/${slug}`, { auth: false, revalidate: 60 });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/s/[slug]'>): Promise<Metadata> {
  const store = await loadStore((await params).slug);
  return { title: store.name, description: store.description };
}

export default async function StorePage({ params }: PageProps<'/[locale]/s/[slug]'>) {
  const { slug } = await params;
  const store = await loadStore(slug);
  const t = await getTranslations('store');
  const [products, reputation, followStatus, user] = await Promise.all([
    api<SearchResult>(`/products?store=${slug}&limit=48&currency=${await currency()}`, {
      auth: false,
    }),
    api<{ avg: number; count: number; replyRate: number }>(`/reputation/stores/${store.id}`, {
      auth: false,
      revalidate: 60,
    }).catch(() => null),
    api<{ count: number; following: boolean }>(`/follows/stores/${store.id}`, {
      revalidate: 30,
    }).catch(() => ({ count: 0, following: false })),
    session().catch(() => null),
  ]);
  const socialEntries = store.socialLinks
    ? (Object.entries(store.socialLinks) as [string, string | undefined][]).filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === 'string' && /^https:\/\/[^\s"'<>]+$/.test(entry[1]),
      )
    : [];
  return (
    <div>
      <section className="border-b border-stone-200/80 bg-white">
        <div className="container-12 grid-12 items-center py-12">
          <div className="col-span-4 flex flex-col gap-5 sm:col-span-8 sm:flex-row sm:items-center lg:col-span-9">
            <span className="grid h-18 w-18 shrink-0 place-items-center rounded-xl bg-night font-display text-3xl text-white">
              {store.name.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <StaggerText text={store.name} as="h1" className="type-display text-ink" />
                {store.verifiedTier && store.verifiedTier !== 'none' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-3 py-1 text-xs font-semibold text-accent-700">
                    <ShieldCheck className="h-3.5 w-3.5" /> {t(`tier.${store.verifiedTier}`)}
                    {store.completedTradesCount
                      ? ` · ${t('completedTrades', { count: store.completedTradesCount })}`
                      : ''}
                  </span>
                )}
                {store.vacationMode && (
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700">
                    {t('vacationBadge')}
                  </span>
                )}
                {store.pauseCommissions && (
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700">
                    {t('commissionsPaused')}
                  </span>
                )}
              </div>
              <p className="type-body mt-2 max-w-2xl text-stone-600">{store.description}</p>
              <p className="mt-1 text-sm text-stone-500">
                {store.ownerName &&
                  t(store.city ? 'byFrom' : 'by', { name: store.ownerName, city: store.city })}
              </p>
              {reputation && reputation.count > 0 && (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <Rating value={reputation.avg} count={reputation.count} />
                  <span className="text-stone-500">
                    {t('replyRate', { percent: Math.round(reputation.replyRate * 100) })}
                  </span>
                </p>
              )}
              {socialEntries.length > 0 && (
                <nav
                  aria-label={t('links')}
                  className="mt-3 flex flex-wrap items-center gap-2 text-xs font-medium"
                >
                  {socialEntries.map(([key, url]) => (
                    <a
                      key={key}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 capitalize text-stone-700 transition-colors hover:border-accent-500 hover:text-accent-700"
                    >
                      {key}
                    </a>
                  ))}
                </nav>
              )}
            </div>
          </div>
          <div className="col-span-4 sm:col-span-8 lg:col-span-3 lg:justify-self-end">
            <FollowStoreButton
              storeId={store.id}
              initialFollowing={followStatus.following}
              initialCount={followStatus.count}
              signedIn={Boolean(user)}
            />
          </div>
        </div>
      </section>
      <div className="container-12 py-10">
        <ScrollReveal>
          <h2 className="type-title mb-6 border-b border-stone-200/80 pb-4 text-ink">
            {t('products', { name: store.name })} ({products.total})
          </h2>
          {products.items.length === 0 ? (
            <p className="card p-8 text-center text-stone-500">{t('empty')}</p>
          ) : (
            <ProductGrid>
              {products.items.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </ProductGrid>
          )}
        </ScrollReveal>
      </div>
    </div>
  );
}
