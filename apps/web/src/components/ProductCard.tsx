import { gameName } from '@arcedia/contracts';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { ProductSummary } from '@/lib/types';
import { CoverImage } from './CoverImage';
import { Price } from './Price';
import { Rating } from './Rating';

/** A listing: quiet monochrome frame, single accent hover, aligned to the 12-column grid. */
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
  const badge =
    'absolute left-2.5 rounded-md px-2.5 py-0.5 text-xs font-semibold tracking-tight backdrop-blur-sm';

  return (
    <article className="group card-interactive relative col-span-2 flex h-full flex-col overflow-hidden p-2.5 sm:col-span-4 lg:col-span-3">
      <div className="relative aspect-4/3 overflow-hidden rounded-lg bg-stone-100">
        {product.image && (
          <div className="h-full w-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]">
            <CoverImage
              src={product.image}
              alt=""
              sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 50vw"
              priority={priority}
            />
          </div>
        )}
        {commission && (
          <span className={`${badge} top-2.5 bg-night/90 text-white`}>{t('commission')}</span>
        )}
        {!commission && product.pricingMode === 'free' && (
          <span className={`${badge} top-2.5 bg-white/95 text-ink ring-1 ring-stone-200`}>
            {t('freeBadge')}
          </span>
        )}
        {!commission && product.pricingMode === 'pwyw' && (
          <span className={`${badge} top-2.5 bg-accent-600/95 text-white`}>{t('pwywBadge')}</span>
        )}
        {(product.bundleCount ?? 0) > 0 && (
          <span className={`${badge} top-10 bg-night/85 text-white`}>
            {t('bundleBadge', { count: product.bundleCount! })}
          </span>
        )}
        {!product.inStock && (
          <span className={`${badge} bottom-2.5 bg-ink/90 text-white`}>
            {t(commission ? 'noSlots' : 'outOfStock')}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 px-1 pt-3 pb-1">
        <h3 className="type-body line-clamp-2 font-semibold text-ink">
          {/* The whole card is the link; the store link below sits on top of it. */}
          <Link
            href={`/p/${product.slug}`}
            className="transition-colors group-hover:text-accent-600 after:absolute after:inset-0"
          >
            {product.title}
          </Link>
        </h3>
        <Link
          href={`/s/${product.store.slug}`}
          className="relative inline-flex min-h-[24px] w-fit max-w-full items-center truncate text-sm text-stone-500 transition-colors hover:text-ink hover:underline"
        >
          {product.store.name}
        </Link>
        <Rating value={product.rating.avg} count={product.rating.count} />
        <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-3 pt-1.5">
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
  return <div className="grid-12">{children}</div>;
}
