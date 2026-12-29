import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { CancelOrderButton, PayNowLink } from '@/components/commerce/OrderActions';
import { StatusPill } from '@/components/commerce/StatusPill';
import { Link } from '@/i18n/navigation';
import { api, ApiError } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { requireUser } from '@/lib/guard';
import type { OrderView, TradeView } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('orders');
  return { title: t('title') };
}

export default async function OrderPage({ params }: PageProps<'/[locale]/account/orders/[id]'>) {
  const { id } = await params;
  await requireUser(`/account/orders/${id}`);
  const t = await getTranslations('orders');
  const locale = await getLocale();
  const [order, trades, payment] = await Promise.all([
    api<OrderView>(`/orders/${id}`).catch((err) => {
      if (err instanceof ApiError && [400, 403, 404].includes(err.status)) notFound();
      throw err;
    }),
    api<TradeView[]>(`/trades/orders/${id}`).catch(() => [] as TradeView[]),
    api<{ card: { brand: string; last4: string } | null }>(`/payments/orders/${id}`).catch(
      () => null,
    ),
  ]);
  const fmt = (n: number) => money(n, order.currency, locale);
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">{t('order', { number: order.number })}</h1>
          <p className="text-sm text-stone-500">
            {t('placedOn', { date: dateTime(order.createdAt, locale) })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill status={order.status} />
          <a
            href={`/api/bff/orders/${order.id}/invoice.pdf`}
            className="btn-outline min-h-[40px] text-xs"
          >
            {t('invoicePdf')}
          </a>
          {order.status === 'pending_payment' && (
            <>
              <PayNowLink orderId={order.id} />
              <CancelOrderButton orderId={order.id} />
            </>
          )}
        </div>
      </div>

      {order.sellerOrders.map((so) => {
        const trade = trades.find((x) => x.sellerOrderId === so.id);
        return (
          <section key={so.id} className="card space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{so.storeName}</p>
              <StatusPill status={so.status} />
            </div>
            <ul className="divide-y divide-stone-100 text-sm">
              {so.lines.map((l) => (
                <li key={l.id} className="flex items-center gap-3 py-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {l.image && (
                    <img
                      src={l.image}
                      alt=""
                      className="h-12 w-16 rounded bg-stone-100 object-cover"
                    />
                  )}
                  <span className="flex-1">
                    {l.quantity} × {l.title}
                  </span>
                  <span>{fmt(l.total)}</span>
                </li>
              ))}
            </ul>
            {trade && trade.state !== 'awaiting_payment' && trade.state !== 'cancelled' && (
              <Link
                href={`/trades/${trade.id}`}
                className={trade.state === 'reviewing' ? 'btn-accent' : 'btn-outline'}
              >
                {t(trade.state === 'reviewing' ? 'checkWork' : 'openTrade')}
              </Link>
            )}
          </section>
        );
      })}

      <section className="card grid gap-6 p-6 sm:grid-cols-2">
        <div className="text-sm">
          {order.delivery.email && (
            <>
              <p className="font-semibold">{t('deliveredTo')}</p>
              <p className="text-stone-600">{order.delivery.email}</p>
            </>
          )}
          {order.delivery.brief && (
            <>
              <p className="mt-3 font-semibold">{t('brief')}</p>
              <p className="whitespace-pre-line text-stone-600">{order.delivery.brief}</p>
            </>
          )}
          {payment?.card && (
            <p className="mt-3 text-stone-600">
              {t('paymentMethod', {
                brand: payment.card.brand.toUpperCase(),
                last4: payment.card.last4,
              })}
            </p>
          )}
        </div>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between text-lg font-bold">
            <dt>Total</dt>
            <dd>{fmt(order.total)}</dd>
          </div>
        </dl>
      </section>

      <section className="card p-6">
        <p className="mb-2 font-semibold">{t('history')}</p>
        <ul className="space-y-1 text-sm">
          {order.history.map((h) => (
            <li key={h.id} className="flex justify-between gap-4">
              <span>
                <StatusPill status={h.status} /> {h.note}
              </span>
              <span className="text-stone-500">{dateTime(h.at, locale)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
