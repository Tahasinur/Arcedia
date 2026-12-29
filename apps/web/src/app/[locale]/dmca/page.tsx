import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { DmcaForm } from '@/components/DmcaForm';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dmca');
  return { title: t('title') };
}

export default async function DmcaPage({
  searchParams,
}: {
  searchParams: Promise<{ listing?: string }>;
}) {
  const t = await getTranslations('dmca');
  const { listing } = await searchParams;
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <div>
        <h1 className="font-display text-4xl">{t('title')}</h1>
        <p className="mt-1 text-stone-600">{t('subtitle')}</p>
      </div>
      <DmcaForm initialProductId={listing ?? ''} />
    </div>
  );
}
