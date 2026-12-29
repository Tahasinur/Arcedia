import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { Price } from '@/components/Price';
import { ProductCard, ProductGrid } from '@/components/ProductCard';
import { Rating } from '@/components/Rating';
import { Link } from '@/i18n/navigation';
import { api, ApiError, currency, session } from '@/lib/api';
import type { ProductDetail, ProductSummary } from '@/lib/types';
import { Gallery } from './Gallery';
import { ListingDetails } from './ListingDetails';
import { ProductPurchase } from './ProductPurchase';
import { ProductSocial } from './ProductSocial';
import { Reviews, type ReviewPage } from './Reviews';

async function load(slug: string) {
  try {
    return await api<ProductDetail>(`/products/${slug}?currency=${await currency()}`, {
      auth: false,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/p/[slug]'>): Promise<Metadata> {
  const product = await load((await params).slug);
  return {
    title: product.title,
    description: product.description.slice(0, 160),
    openGraph: { images: product.images.slice(0, 1) },
  };
}

export default async function ProductPage({ params }: PageProps<'/[locale]/p/[slug]'>) {
  const { slug } = await params;
  const product = await load(slug);
  const t = await getTranslations('product');
  const locale = await getLocale();
  const emptyReviews: ReviewPage = {
    summary: { avg: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
    items: [],
    page: 1,
  };
  const [related, reviews, user, reputation, queue] = await Promise.all([
    // Semantic neighbours from the AI service; the catalog's same-category list as fallback.
    api<{ items: ProductSummary[] }>(
      `/ai/similar/${product.id}?currency=${product.currency}&limit=4`,
      {
        auth: false,
        revalidate: 300,
      },
    )
      .then((r) => (r.items.length ? r.items : Promise.reject(new Error('empty'))))
      .catch(() =>
        api<ProductSummary[]>(`/products/${slug}/related?currency=${product.currency}`, {
          auth: false,
        }).catch(() => []),
      ),
    api<ReviewPage>(`/reviews/products/${product.id}`, { auth: false }).catch(() => emptyReviews),
    session(),
    api<{ avg: number; count: number }>(`/reputation/stores/${product.store.id}`, {
      auth: false,
      revalidate: 60,
    }).catch(() => null),
    product.listingType === 'commission'
      ? api<{ activeCommissions: number; maxSlots: number; openSlots: number; accepting: boolean }>(
          `/trades/stores/${product.store.id}/queue`,
          { auth: false, revalidate: 30 },
        ).catch(() => null)
      : Promise.resolve(null),
  ]);
  const commission = product.listingType === 'commission';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    image: product.images,
    description: product.description,
    offers: {
      '@type': 'Offer',
      priceCurrency: product.currency,
      price: (product.price / 100).toFixed(2),
      availability: product.inStock
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      seller: { '@type': 'Organization', name: product.store.name },
    },
    ...(product.rating.count > 0 && {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: product.rating.avg,
        reviewCount: product.rating.count,
      },
    }),
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 pb-24 md:pb-8">
      <script
        type="application/ld+json"
        // Escaped so a title cannot close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <div className="grid gap-10 lg:grid-cols-2">
        <Gallery images={product.images} title={product.title} previews={product.previews} />
        <div className="space-y-6">
          <div>
            <h1 className="text-3xl leading-tight font-bold sm:text-4xl">{product.title}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-stone-500">
              <Rating value={product.rating.avg} />
              <a href="#reviews" className="hover:text-ink hover:underline">
                {t('reviews', { count: product.rating.count })}
              </a>
              <span>{t('sold', { count: product.salesCount })}</span>
              {product.assetVersion && (
                <span className="rounded bg-accent-50 px-2 py-0.5 font-mono text-xs font-semibold text-accent-700">
                  v{product.assetVersion}
                </span>
              )}
              {queue && (
                <span
                  className={`rounded px-2 py-0.5 text-xs font-semibold ${queue.accepting ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}
                >
                  {t('queueSlots', { open: queue.openSlots, max: queue.maxSlots })}
                </span>
              )}
            </div>
          </div>
          <div>
            <Price
              amount={product.price}
              compareAt={product.compareAt}
              currency={product.currency}
              locale={locale}
              size="lg"
            />
            {commission && <p className="mt-1 text-stone-600">{t('briefLater')}</p>}
          </div>
          <ProductPurchase
            productId={product.id}
            options={product.options}
            variants={product.variants}
            commission={commission}
          />
          <ProductSocial
            productId={product.id}
            productSlug={product.slug}
            storeId={product.store.id}
            signedIn={!!user}
            ownStore={user?.storeId === product.store.id}
          />
          <Link
            href={`/s/${product.store.slug}`}
            className="card flex items-center gap-3 p-4 hover:border-accent-500"
          >
            <span
              className="pixel-corners grid h-12 w-12 shrink-0 place-items-center font-display text-xl text-white [--step:3px]"
              style={{ background: product.store.accentColor ?? '#8246c1' }}
            >
              {product.store.name.slice(0, 1)}
            </span>
            <span className="flex-1">
              <span className="block text-sm text-stone-500">{t('soldBy')}</span>
              <span className="block font-semibold">{product.store.name}</span>
              {reputation && reputation.count > 0 && (
                <span className="block text-sm text-stone-500">
                  {t('storeRating', { avg: reputation.avg.toFixed(1), count: reputation.count })}
                </span>
              )}
            </span>
            <span className="text-sm font-semibold text-accent-600">{t('visitStore')}</span>
          </Link>
        </div>
      </div>

      <div className="mt-12 grid gap-8 lg:grid-cols-[2fr_1fr]">
        <section className="card p-6">
          <h2 className="mb-3 font-display text-2xl">{t('description')}</h2>
          <p className="leading-relaxed whitespace-pre-line text-stone-700">
            {product.description}
          </p>
        </section>
        <section className="card p-6">
          <h2 className="mb-3 font-display text-2xl">{t('specs')}</h2>
          <ListingDetails product={product} />
        </section>
      </div>

      <Reviews productId={product.id} initial={reviews} signedIn={!!user} />

      {related.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-5 font-display text-3xl">{t('related')}</h2>
          <ProductGrid>
            {related.slice(0, 4).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ProductGrid>
        </section>
      )}
    </div>
  );
}
