import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { StatusPill } from '@/components/commerce/StatusPill';
import { StaggerText } from '@/components/motion/StaggerText';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { requireUser } from '@/lib/guard';
import type { OrderView } from '@/lib/types';

type OrderRow = OrderView & { items: { title: string; image: string | null; quantity: number }[] };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('orders');
  return { title: t('title') };
}

export default async function MyOrders() {
  await requireUser('/account/orders');
  const t = await getTranslations('orders');
  const locale = await getLocale();
  const orders = await api<OrderRow[]>('/orders');
  return (
    <div className="container-12 space-y-5 py-10">
      <div className="border-b border-stone-200/80 pb-5">
        <StaggerText text={t('title')} as="h1" className="type-display text-ink" />
      </div>
      {orders.length === 0 && <p className="card p-8 text-center text-stone-500">{t('empty')}</p>}
      {orders.map((o) => (
        <Link
          key={o.id}
          href={`/account/orders/${o.id}`}
          className="card-interactive flex items-center gap-4 p-4"
        >
          <div className="flex shrink-0 -space-x-3">
            {o.items.slice(0, 3).map((i, k) =>
              i.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={k}
                  src={i.image}
                  alt=""
                  className="h-14 w-18 rounded bg-stone-100 object-cover ring-2 ring-white"
                />
              ) : (
                <div
                  key={k}
                  aria-hidden="true"
                  className="h-14 w-18 rounded bg-stone-200/80 ring-2 ring-white"
                />
              ),
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t('order', { number: o.number })}</p>
            <p className="truncate text-sm text-stone-500">
              {o.items.map((i) => i.title).join(', ')}
            </p>
            <p className="text-xs text-stone-500">
              {t('placedOn', { date: dateTime(o.createdAt, locale) })}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-semibold">{money(o.total, o.currency, locale)}</p>
            <StatusPill status={o.status} />
          </div>
        </Link>
      ))}
    </div>
  );
}
