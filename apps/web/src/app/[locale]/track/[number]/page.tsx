import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { StatusPill } from '@/components/commerce/StatusPill';
import { Timeline } from '@/components/trade/Timeline';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import type { TrackingView } from '@/lib/types';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/track/[number]'>): Promise<Metadata> {
  const { number } = await params;
  const t = await getTranslations('tracking');
  return { title: `${t('title')} · ${number}` };
}

/** Open to anyone with the number, so it shows no names, messages or prices. */
export default async function TrackPage({ params }: PageProps<'/[locale]/track/[number]'>) {
  const { number } = await params;
  const t = await getTranslations('tracking');
  const locale = await getLocale();
  const trade = await api<TrackingView>(`/trades/track/${encodeURIComponent(number)}`, {
    auth: false,
  }).catch(() => null);
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="font-display text-4xl">{t('title')}</h1>
      <p className="mt-1 text-stone-500">{number}</p>
      <div className="card mt-6 p-6">
        {trade ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{trade.storeName}</p>
              <StatusPill status={trade.state} />
            </div>
            {trade.deadline && (
              <p className="text-sm text-stone-600">
                {t('deadline', { date: dateTime(trade.deadline, locale) })}
              </p>
            )}
            <Timeline events={trade.events} />
          </div>
        ) : (
          <p className="text-stone-500">{t('notFound')}</p>
        )}
      </div>
    </div>
  );
}
