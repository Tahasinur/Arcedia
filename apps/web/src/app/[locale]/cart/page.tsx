import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CartClient } from '@/components/commerce/CartClient';
import { StaggerText } from '@/components/motion/StaggerText';
import { currency, session } from '@/lib/api';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('cart');
  return { title: t('title') };
}

export default async function CartPage() {
  const t = await getTranslations('cart');
  const [cur, user] = await Promise.all([currency(), session()]);
  return (
    <div className="container-12 py-10">
      <StaggerText text={t('title')} as="h1" className="type-display mb-8 text-ink" />
      <CartClient currency={cur} signedIn={Boolean(user)} />
    </div>
  );
}
