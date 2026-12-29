import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import type { DisputeView } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('disputes');
  return { title: t('title') };
}

export default async function SellerDisputes() {
  const t = await getTranslations('disputes');
  const to = await getTranslations('orders');
  const locale = await getLocale();
  const list = await api<DisputeView[]>('/disputes?as=seller');
  return (
    <div className="space-y-3">
      <h1 className="font-display text-3xl">{t('title')}</h1>
      {list.length === 0 && <p className="card p-8 text-center text-stone-500">{t('empty')}</p>}
      {list.map((d) => {
        const reasonKey = `reasons.${d.reason}`;
        return (
          <Link
            key={d.id}
            href={`/account/disputes/${d.id}`}
            className="card flex flex-wrap items-center justify-between gap-2 p-4 hover:shadow-md"
          >
            <span>
              <span className="font-semibold">
                {to.has(reasonKey)
                  ? to(reasonKey as 'reasons.not_received')
                  : d.reason.replaceAll('_', ' ')}
              </span>
              <span className="line-clamp-1 block text-sm text-stone-500">{d.description}</span>
            </span>
            <span className="text-right text-sm">
              <span className="block font-semibold">
                {money(d.requestedAmount, d.currency, locale)}
              </span>
              <span className="block text-stone-500">
                {t(`status.${d.status}`)} · {dateTime(d.createdAt, locale)}
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}
