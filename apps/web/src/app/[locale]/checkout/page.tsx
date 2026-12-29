import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CheckoutClient } from '@/components/commerce/CheckoutClient';
import { StaggerText } from '@/components/motion/StaggerText';
import { api, currency } from '@/lib/api';
import { requireUser } from '@/lib/guard';
import type { CurrentUser } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('checkout');
  return { title: t('title') };
}

export default async function CheckoutPage() {
  await requireUser('/checkout');
  const t = await getTranslations('checkout');
  const user = await api<CurrentUser>('/users/me');
  return (
    <div className="container-12 py-10">
      <StaggerText text={t('title')} as="h1" className="type-display mb-8 text-ink" />
      <CheckoutClient currency={await currency()} email={user.email} />
    </div>
  );
}
