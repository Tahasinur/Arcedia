import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { StoreSettingsForm } from '@/components/seller/StoreSettingsForm';
import { api } from '@/lib/api';
import type { StoreSummary } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seller');
  return { title: t('settings') };
}

/** Creator store settings page (BIZ-13) wired to GET/PATCH /stores/mine. */
export default async function SellerSettingsPage() {
  const t = await getTranslations('seller');
  const store = await api<StoreSummary>('/stores/mine');
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl">{t('settings')}</h1>
        <p className="mt-1 text-sm text-stone-500">{t('settingsSubtitle')}</p>
      </div>
      <StoreSettingsForm store={store} />
    </div>
  );
}
