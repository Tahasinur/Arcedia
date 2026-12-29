import { getTranslations } from 'next-intl/server';
import { SellerNav } from '@/components/seller/SellerNav';
import { requireUser } from '@/lib/guard';

export default async function SellerLayout({ children }: LayoutProps<'/[locale]/seller'>) {
  await requireUser('/seller', 'seller');
  const t = await getTranslations('seller');
  const links = [
    ['/seller', t('dashboard')],
    ['/seller/products', t('products')],
    ['/seller/products/new', t('newProduct')],
    ['/seller/orders', t('orders')],
    ['/seller/payouts', t('payouts')],
    ['/seller/disputes', t('disputes')],
    ['/seller/reviews', t('reviews')],
    ['/seller/settings', t('settings')],
    ['/messages', t('messages')],
  ] as const;
  return (
    <div className="container-12 grid-12 py-10">
      <aside className="col-span-4 min-w-0 overflow-hidden sm:col-span-8 lg:col-span-3">
        <p className="type-title mb-4 text-ink">{t('title')}</p>
        <SellerNav links={[...links]} />
      </aside>
      <div className="col-span-4 min-w-0 sm:col-span-8 lg:col-span-9">{children}</div>
    </div>
  );
}
