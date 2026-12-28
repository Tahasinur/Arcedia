import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CheckoutClient } from '@/components/commerce/CheckoutClient';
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
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-6 font-display text-4xl">{t('title')}</h1>
      <CheckoutClient currency={await currency()} email={user.email} />
    </div>
  );
}
