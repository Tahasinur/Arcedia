import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { PayClient } from '@/components/commerce/PayClient';
import { redirect } from '@/i18n/navigation';
import { api, ApiError } from '@/lib/api';
import { requireUser } from '@/lib/guard';
import type { OrderView } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pay');
  return { title: t('chooseMethod') };
}

export default async function PayPage({ params }: PageProps<'/[locale]/pay/[orderId]'>) {
  const { orderId } = await params;
  await requireUser(`/pay/${orderId}`);
  const order = await api<OrderView>(`/orders/${orderId}`).catch((err) => {
    if (err instanceof ApiError && [400, 403, 404].includes(err.status)) notFound();
    throw err;
  });
  if (order.status !== 'pending_payment' && order.status !== 'paid') {
    redirect({ href: `/account/orders/${orderId}`, locale: await getLocale() });
  }
  return (
    <div className="px-4 py-10">
      <PayClient
        orderId={order.id}
        number={order.number}
        total={order.total}
        currency={order.currency}
      />
    </div>
  );
}
