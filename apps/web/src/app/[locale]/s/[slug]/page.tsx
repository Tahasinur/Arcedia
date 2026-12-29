import { ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { FollowStoreButton } from '@/components/FollowStoreButton';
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
      <section className="bg-white" style={{ borderTop: `6px solid ${store.accentColor}` }}>
        <div className="mx-auto flex max-w-7xl items-center gap-5 px-4 py-10">
          <span
            className="pixel-corners grid h-20 w-20 shrink-0 place-items-center font-display text-4xl text-white"
            style={{ background: store.accentColor }}
          >
            {store.name.slice(0, 1)}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-4xl">{store.name}</h1>
              {store.verifiedTier && store.verifiedTier !== 'none' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900">
                  <ShieldCheck className="h-3.5 w-3.5" /> {t(`tier.${store.verifiedTier}`)}
                  {store.completedTradesCount
                    ? ` · ${t('completedTrades', { count: store.completedTradesCount })}`
                    : ''}
                </span>
              )}
              {store.vacationMode && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
                  {t('vacationBadge')}
                </span>
              )}
              {store.pauseCommissions && (
                <span className="rounded-full bg-stone-200 px-3 py-1 text-xs font-semibold text-stone-700">
                  {t('commissionsPaused')}
                </span>
              )}
              <FollowStoreButton
                storeId={store.id}
                initialFollowing={followStatus.following}
                initialCount={followStatus.count}
                signedIn={Boolean(user)}
              />
            </div>
            <p className="mt-1 text-stone-600">{store.description}</p>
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
                    className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 capitalize text-stone-700 hover:border-accent-500 hover:text-accent-700"
                  >
                    {key}
                  </a>
                ))}
              </nav>
            )}
          </div>
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 py-8">
        <h2 className="mb-5 font-display text-2xl">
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
      </div>
    </div>
  );
}
