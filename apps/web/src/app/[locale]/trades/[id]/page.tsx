import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { LiveTrade } from '@/components/trade/LiveTrade';
import { Timeline } from '@/components/trade/Timeline';
import { TradeActions } from '@/components/trade/TradeActions';
import { TradeHeader } from '@/components/trade/TradeHeader';
import { Link } from '@/i18n/navigation';
import { api, ApiError } from '@/lib/api';
import { money } from '@/lib/format';
import { requireUser } from '@/lib/guard';
import type { TradeDetail } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('tracking');
  return { title: t('title') };
}

/** One trade, seen by its buyer, its creator or an admin. */
export default async function TradePage({ params }: PageProps<'/[locale]/trades/[id]'>) {
  const { id } = await params;
  await requireUser(`/trades/${id}`);
  const t = await getTranslations('trade');
  const locale = await getLocale();
  const trade = await api<TradeDetail>(`/trades/${id}`).catch((error) => {
    // A trade that is not yours looks the same as one that does not exist.
    if (error instanceof ApiError && [400, 403, 404].includes(error.status)) notFound();
    throw error;
  });
  const role = trade.viewerRole;
  const values = { role, store: trade.storeName, buyer: trade.buyerName };
  const refunded = trade.state === 'completed' && trade.refundAmount > 0;
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <LiveTrade tradeId={trade.id} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-bold text-balance">{t(`state.${trade.state}`, values)}</h1>
        <p className="text-sm text-stone-500">
          <Link href={`/track/${trade.reference}`} className="text-accent-600 hover:underline">
            {trade.reference}
          </Link>
        </p>
      </div>
      <TradeHeader trade={trade} now={new Date().getTime()} />

      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <section className="card space-y-4 p-6">
            <h2 className="text-lg font-semibold">{t('next')}</h2>
            <p className="max-w-prose text-stone-700">
              {refunded
                ? t('partial', { amount: money(trade.refundAmount, trade.currency, locale) })
                : t(`explain.${trade.state}`, values)}
            </p>
            {trade.allowed.length > 0 && (
              <TradeActions
                tradeId={trade.id}
                allowed={trade.allowed}
                revisionsLeft={trade.revisionsLeft}
              />
            )}
            {['in_progress', 'reviewing'].includes(trade.state) && (
              <p className="text-sm text-stone-500">{t('noFiles')}</p>
            )}
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
              {trade.disputeId && (
                <Link
                  href={`/account/disputes/${trade.disputeId}`}
                  className="text-accent-600 hover:underline"
                >
                  {t('openCase')}
                </Link>
              )}
              {role === 'buyer' && (
                <Link
                  href={`/account/orders/${trade.orderId}`}
                  className="text-accent-600 hover:underline"
                >
                  {t('openOrder', { number: trade.orderNumber })}
                </Link>
              )}
              {role === 'seller' && (
                <Link href="/seller/orders" className="text-accent-600 hover:underline">
                  {t('openSales')}
                </Link>
              )}
            </div>
          </section>
          {trade.brief && (
            <section className="card p-6">
              <h2 className="text-lg font-semibold">{t('brief')}</h2>
              <p className="mt-2 max-w-prose break-words whitespace-pre-line text-stone-700">
                {trade.brief}
              </p>
            </section>
          )}
        </div>
        <section className="card p-6">
          <h2 className="mb-4 text-lg font-semibold">{t('timeline')}</h2>
          <Timeline events={trade.events} />
        </section>
      </div>
    </div>
  );
}
