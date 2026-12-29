'use client';

import { Globe2, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { toast } from '@/lib/toast';

export interface PayoutProfile {
  payoutMethod: 'stripe' | 'payoneer' | 'wise' | 'bkash';
  payoutDestination: string | null;
  country: string;
  taxFormType: 'W-8BEN' | 'W-9' | 'BD_TIN' | null;
  taxIdLast4: string | null;
  kycStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
}

/**
 * Cross-border & Bangladesh creator payout rails (Payoneer, Wise, bKash, Stripe) + KYC / tax
 * declaration form (W-8BEN / W-9 / BD_TIN) (BIZ-07 / BIZ-08).
 */
export function PayoutProfileForm({ initial }: { initial: PayoutProfile }) {
  const t = useTranslations('seller.payoutProfile');
  const router = useRouter();
  const [payoutMethod, setPayoutMethod] = useState(initial.payoutMethod);
  const [payoutDestination, setPayoutDestination] = useState(initial.payoutDestination ?? '');
  const [country, setCountry] = useState(initial.country || 'BD');
  const [taxFormType, setTaxFormType] = useState<'W-8BEN' | 'W-9' | 'BD_TIN'>(
    initial.taxFormType ?? 'W-8BEN',
  );
  const [taxIdLast4, setTaxIdLast4] = useState(initial.taxIdLast4 ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await call('/api/bff/seller/payouts/profile', {
        method: 'PUT',
        body: {
          payoutMethod,
          payoutDestination: payoutDestination.trim(),
          country: country.trim().toUpperCase(),
          taxFormType,
          taxIdLast4: taxIdLast4.trim(),
        },
      });
      toast.success(t('saved'));
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="card space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Globe2 className="h-5 w-5 text-accent-600" /> {t('heading')}
        </h2>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${
            initial.kycStatus === 'verified'
              ? 'bg-emerald-50 text-emerald-700'
              : initial.kycStatus === 'pending'
                ? 'bg-amber-50 text-amber-800'
                : 'bg-stone-100 text-stone-600'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" /> {t(`kyc.${initial.kycStatus}`)}
        </span>
      </div>
      <p className="text-sm text-stone-600">{t('subtitle')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="payout-method">
            {t('method')}
          </label>
          <select
            id="payout-method"
            value={payoutMethod}
            onChange={(e) => setPayoutMethod(e.target.value as PayoutProfile['payoutMethod'])}
            className="field"
          >
            <option value="payoneer">Payoneer (Global / Bangladesh USD)</option>
            <option value="wise">Wise (Multi-currency Bank Transfer)</option>
            <option value="bkash">bKash Merchant / Personal (BDT)</option>
            <option value="stripe">Stripe Connect Express</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="payout-country">
            {t('country')}
          </label>
          <input
            id="payout-country"
            required
            maxLength={2}
            minLength={2}
            value={country}
            onChange={(e) => setCountry(e.target.value.toUpperCase())}
            placeholder="BD"
            className="field uppercase"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="payout-dest">
            {t('destination')}
          </label>
          <input
            id="payout-dest"
            required
            minLength={4}
            maxLength={160}
            value={payoutDestination}
            onChange={(e) => setPayoutDestination(e.target.value)}
            placeholder={t('destinationPlaceholder')}
            className="field"
          />
        </div>
        <div>
          <label className="label" htmlFor="tax-form">
            {t('taxForm')}
          </label>
          <select
            id="tax-form"
            value={taxFormType}
            onChange={(e) => setTaxFormType(e.target.value as 'W-8BEN' | 'W-9' | 'BD_TIN')}
            className="field"
          >
            <option value="W-8BEN">W-8BEN (Non-US Creator)</option>
            <option value="W-9">W-9 (US Creator)</option>
            <option value="BD_TIN">Bangladesh e-TIN</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="tax-id-last4">
            {t('taxIdLast4')}
          </label>
          <input
            id="tax-id-last4"
            required
            minLength={4}
            maxLength={8}
            value={taxIdLast4}
            onChange={(e) => setTaxIdLast4(e.target.value)}
            placeholder="1234"
            className="field font-mono"
          />
        </div>
      </div>
      {error && (
        <p className="text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}
      <button disabled={busy} className="btn-accent min-h-[44px]">
        {busy && <Spinner />}
        {t('save')}
      </button>
    </form>
  );
}
