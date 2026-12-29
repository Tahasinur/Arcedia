import { ArrowRight } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { ProductSummary } from '@/lib/types';
import { ScrollReveal } from './motion/ScrollReveal';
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
    <section className="container-12 py-10">
      <ScrollReveal>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-stone-200/80 pb-4">
          <div>
            <h2 className="type-title text-ink">{title}</h2>
            {text && <p className="type-body mt-1 max-w-xl text-stone-500">{text}</p>}
          </div>
          {href && (
            <Link
              href={href}
              className="group inline-flex min-h-[36px] items-center gap-1.5 text-sm font-semibold whitespace-nowrap text-accent-600 transition-colors hover:text-accent-700"
            >
              <span>{t('seeAll')}</span>
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
            </Link>
          )}
        </div>
        <ProductGrid>
          {items.slice(0, 8).map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </ProductGrid>
      </ScrollReveal>
    </section>
  );
}
