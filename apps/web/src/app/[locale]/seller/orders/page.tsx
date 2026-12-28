import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import type { Currency } from '@arcedia/contracts';
import { StatusPill } from '@/components/commerce/StatusPill';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import type { OrderLineView, TradeView } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: `${t('orders')} · ${t('title')}` };
}

interface Row {
  id: string;
  status: string;
  total: number;
  order: {
    id: string;
    number: number;
    buyerName: string;
    currency: Currency;
    createdAt: string;
  };
  lines: OrderLineView[];
}

export default async function SellerOrders() {
  const t = await getTranslations('seller');
  const locale = await getLocale();
  const [rows, trades] = await Promise.all([
    api<Row[]>('/seller/orders'),
    api<TradeView[]>('/trades?as=seller').catch(() => [] as TradeView[]),
  ]);
  if (rows.length === 0)
    return <p className="card p-8 text-center text-stone-500">{t('noOrders')}</p>;
  return (
    <div className="space-y-3">
      <h1 className="font-display text-3xl">{t('orders')}</h1>
      {rows.map((r) => {
        const trade = trades.find((x) => x.sellerOrderId === r.id);
        return (
          <div key={r.id} className="card space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                #{r.order.number} {r.order.buyerName}
              </p>
              <div className="flex items-center gap-2">
                <span className="font-semibold">{money(r.total, r.order.currency, locale)}</span>
                <StatusPill status={r.status} />
              </div>
            </div>
            <p className="text-sm text-stone-600">
              {r.lines.map((l) => `${l.quantity} × ${l.title}`).join(', ')}
            </p>
            {trade?.brief && (
              <div className="rounded-xl bg-stone-50 p-3 text-sm">
                <p className="font-semibold">{t('brief')}</p>
                <p className="whitespace-pre-line text-stone-600">{trade.brief}</p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
              <span>{t('orderedOn', { date: dateTime(r.order.createdAt, locale) })}</span>
            </div>
            {trade && trade.state !== 'awaiting_payment' && trade.state !== 'cancelled' && (
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={`/trades/${trade.id}`}
                  className={`py-1.5 ${trade.state === 'in_progress' ? 'btn-accent' : 'btn-outline'}`}
                >
                  {t(trade.state === 'in_progress' ? 'deliver' : 'openTrade')}
                </Link>
                {trade.deliverBy && (
                  <span className="text-sm text-stone-600">
                    {t('dueBy', { date: dateTime(trade.deliverBy, locale) })}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
