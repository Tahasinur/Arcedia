import { Check, Lock, RotateCcw, Snowflake } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { CoverImage } from '@/components/CoverImage';
import { dateTime, money } from '@/lib/format';
import type { TradeDetail } from '@/lib/types';
import { Countdown } from './Countdown';

/** The seal is gold while the money is held, and changes when it is frozen, paid or returned. */
const SEAL = {
  awaiting_payment: ['bg-stone-300 text-ink', Lock],
  pending_acceptance: ['bg-gold text-ink', Lock],
  in_progress: ['bg-gold text-ink', Lock],
  reviewing: ['bg-gold text-ink', Lock],
  disputed: ['bg-sky-200 text-ink', Snowflake],
  completed: ['bg-emerald-300 text-ink', Check],
  refunded: ['bg-rose-200 text-ink', RotateCcw],
  cancelled: ['bg-stone-300 text-ink', RotateCcw],
} as const;

/** The trade window from the home page, showing a real trade. */
export async function TradeHeader({ trade, now }: { trade: TradeDetail; now: number }) {
  const t = await getTranslations('trade');
  const locale = await getLocale();
  const [color, Icon] = SEAL[trade.state];
  const deadline = trade.acceptBy ?? trade.deliverBy ?? trade.reviewUntil;
  const slot = 'flex flex-col gap-2 bg-night p-3 sm:p-5';
  const split = trade.state === 'completed' && trade.refundAmount > 0;
  const refund = money(trade.refundAmount, trade.currency, locale);
  const seal = split
    ? t('money.split', { amount: refund })
    : (trade.state === 'completed' || trade.state === 'refunded') && !trade.settledAt
      ? t(`money.${trade.state}_moving`)
      : t(`money.${trade.state}`);
  return (
    <section className="pixel-corners bg-ink p-1.5 [--step:6px]" aria-label={t('window')}>
      <div className="pixel-corners bg-[#3a2f7a] p-3 [--step:6px] sm:p-4">
        <div className="grid gap-2 sm:grid-cols-[2fr_3fr] sm:gap-3">
          <div className={slot}>
            <p className="text-sm text-stone-200">
              {trade.viewerRole === 'buyer' ? t('yourSide') : trade.buyerName}
            </p>
            <p className="my-auto text-center text-3xl font-bold text-gold sm:py-6">
              {money(trade.amount, trade.currency, locale)}
            </p>
          </div>
          <div className={slot}>
            <p className="text-sm text-stone-200">
              {trade.viewerRole === 'seller' ? t('yourSide') : trade.storeName}
            </p>
            <div className="flex items-center gap-4">
              {trade.image && (
                <div className="pixel-corners relative aspect-4/3 w-28 shrink-0 bg-ink sm:w-40">
                  <CoverImage src={trade.image} alt="" sizes="10rem" priority />
                </div>
              )}
              <div className="min-w-0">
                <p className="font-medium break-words text-white">
                  {trade.quantity > 1 && `${trade.quantity} × `}
                  {trade.title}
                </p>
                <p className="mt-1 text-sm text-stone-200">{t(`types.${trade.type}`)}</p>
              </div>
            </div>
          </div>
        </div>
        <div
          className={`mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-3 py-2.5 text-center text-sm font-semibold sm:mt-3 ${color}`}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden /> {seal}
        </div>
        {deadline && (
          <p className="mt-3 text-center text-sm text-stone-100">
            {t(trade.acceptBy ? 'acceptBy' : trade.deliverBy ? 'deliverBy' : 'reviewUntil')}{' '}
            <strong className="font-semibold text-white">
              <Countdown until={deadline} now={now} />
            </strong>{' '}
            <span className="text-stone-200">({dateTime(deadline, locale)})</span>
          </p>
        )}
      </div>
    </section>
  );
}
