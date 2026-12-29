import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import type { Currency } from '@arcedia/contracts';
import { ConnectPayouts } from '@/components/seller/ConnectPayouts';
import { PayoutProfileForm, type PayoutProfile } from '@/components/seller/PayoutProfileForm';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';

interface Payouts {
  provider: string;
  payoutsEnabled: boolean;
  payoutProfile?: PayoutProfile;
  totals: { currency: Currency; held: number; released: number; commission: number }[];
  transfers: {
    id: string;
    storeName: string;
    gross: number;
    commission: number;
    refunded: number;
    amount: number;
    currency: Currency;
    status: 'held' | 'releasing' | 'refunding' | 'released' | 'reversed';
    createdAt: string;
    orderId: string;
  }[];
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: `${t('payouts')} · ${t('title')}` };
}

export default async function SellerPayouts() {
  const t = await getTranslations('seller');
  const locale = await getLocale();
  const data = await api<Payouts>('/seller/payouts');
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl">{t('payouts')}</h1>
        {data.payoutsEnabled ? (
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700">
            {t('payoutsOn')}
          </span>
        ) : (
          <ConnectPayouts />
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {(['held', 'released', 'commission'] as const).map((k) => (
          <div key={k} className="card p-5">
            <p className="text-sm text-stone-500">{t(k)}</p>
            {data.totals.map((total) => (
              <p key={total.currency} className="mt-1 text-2xl font-bold">
                {money(total[k], total.currency, locale)}
              </p>
            ))}
          </div>
        ))}
      </div>
      {data.payoutProfile && <PayoutProfileForm initial={data.payoutProfile} />}
      <section className="card min-w-0 overflow-x-auto">
        <h2 className="p-4 font-semibold">{t('transfers')}</h2>
        {data.transfers.length === 0 ? (
          <p className="px-4 pb-6 text-sm text-stone-500">{t('noTransfers')}</p>
        ) : (
          <table className="w-full min-w-[540px] text-sm">
            <thead className="bg-stone-50 text-left text-xs font-semibold tracking-wide text-stone-600 uppercase">
              <tr>
                <th scope="col" className="p-3">
                  {t('table.date')}
                </th>
                <th scope="col" className="p-3">
                  {t('table.gross')}
                </th>
                <th scope="col" className="p-3">
                  {t('table.fee')}
                </th>
                <th scope="col" className="p-3">
                  {t('table.refunded')}
                </th>
                <th scope="col" className="p-3">
                  {t('table.net')}
                </th>
                <th scope="col" className="p-3">
                  {t('table.status')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.transfers.map((tr) => (
                <tr key={tr.id}>
                  <td className="p-3 text-stone-500">{dateTime(tr.createdAt, locale)}</td>
                  <td className="p-3">{money(tr.gross, tr.currency, locale)}</td>
                  <td className="p-3 text-stone-500">
                    -{money(tr.commission, tr.currency, locale)}
                  </td>
                  <td className="p-3 text-stone-500">
                    {tr.refunded > 0
                      ? t('refundedPart', { amount: money(tr.refunded, tr.currency, locale) })
                      : '—'}
                  </td>
                  <td className="p-3 font-semibold">{money(tr.amount, tr.currency, locale)}</td>
                  <td className="p-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tr.status === 'released' ? 'bg-emerald-50 text-emerald-700' : tr.status !== 'reversed' ? 'bg-amber-50 text-amber-700' : 'bg-stone-100 text-stone-500'}`}
                    >
                      {t(`transfer.${tr.status}`)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
