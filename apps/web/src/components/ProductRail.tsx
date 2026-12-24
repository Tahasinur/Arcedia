import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { ProductSummary } from '@/lib/types';
import { ProductCard, ProductGrid } from './ProductCard';

export async function ProductRail({
  title,
  text,
  items,
  href,
}: {
  title: string;
  text?: string;
  items: ProductSummary[];
  href?: string;
}) {
  const t = await getTranslations('home');
  if (items.length === 0) return null;
  return (
    <section className="mx-auto max-w-7xl px-4 py-8">
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl">{title}</h2>
          {text && <p className="mt-1 text-stone-600">{text}</p>}
        </div>
        {href && (
          <Link
            href={href}
            className="text-sm font-semibold whitespace-nowrap text-accent-600 underline-offset-4 hover:underline"
          >
            {t('seeAll')}
          </Link>
        )}
      </div>
      <ProductGrid>
        {items.slice(0, 8).map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </ProductGrid>
    </section>
  );
}
