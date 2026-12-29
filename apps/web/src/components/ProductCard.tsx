import { gameName } from '@arcedia/contracts';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { ProductSummary } from '@/lib/types';
import { CoverImage } from './CoverImage';
import { Price } from './Price';
import { Rating } from './Rating';

/** A listing: its cover art, who made it, and what matters for its type. */
export async function ProductCard({
  product,
  priority = false,
}: {
  product: ProductSummary;
  priority?: boolean;
}) {
  const t = await getTranslations('product');
  const locale = await getLocale();
  const { game, deliveryDays } = product.details;
  const commission = product.listingType === 'commission';
  const badge = 'absolute left-0 px-2.5 py-1 text-xs font-semibold';
  return (
    <article className="group relative flex h-full flex-col">
      <div className="pixel-corners relative aspect-4/3 bg-stone-200">
        {product.image && (
          <CoverImage
            src={product.image}
            alt=""
            sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
            priority={priority}
          />
        )}
        {commission && (
          <span className={`${badge} top-4 bg-teal text-white`}>{t('commission')}</span>
        )}
        {!commission && product.pricingMode === 'free' && (
          <span className={`${badge} top-4 bg-emerald-700 text-white`}>{t('freeBadge')}</span>
        )}
        {!commission && product.pricingMode === 'pwyw' && (
          <span className={`${badge} top-4 bg-accent-700 text-white`}>{t('pwywBadge')}</span>
        )}
        {(product.bundleCount ?? 0) > 0 && (
          <span className={`${badge} top-12 bg-ink text-white`}>
            {t('bundleBadge', { count: product.bundleCount! })}
          </span>
        )}
        {!product.inStock && (
          <span className={`${badge} bottom-4 bg-ink text-white`}>
            {t(commission ? 'noSlots' : 'outOfStock')}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 pt-3">
        <h3 className="line-clamp-2 leading-snug font-semibold">
          {/* The whole card is the link; the store link below sits on top of it. */}
          <Link
            href={`/p/${product.slug}`}
            className="group-hover:underline after:absolute after:inset-0"
          >
            {product.title}
          </Link>
        </h3>
        <Link
          href={`/s/${product.store.slug}`}
          className="relative inline-flex min-h-[24px] w-fit max-w-full items-center truncate text-sm text-stone-500 hover:text-ink hover:underline"
        >
          {product.store.name}
        </Link>
        <Rating value={product.rating.avg} count={product.rating.count} />
        <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-3 pt-1">
          <Price
            amount={product.price}
            compareAt={product.compareAt}
            currency={product.currency}
            locale={locale}
          />
          {(game || deliveryDays) && (
            <span className="text-sm text-stone-500">
              {game ? gameName(game) : t('deliveryDays', { count: deliveryDays! })}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">{children}</div>
  );
}
