import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { DmcaForm } from '@/components/DmcaForm';
import { StaggerText } from '@/components/motion/StaggerText';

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
    <div className="container-12 py-10">
      <div className="grid-12">
        <div className="col-span-4 space-y-6 sm:col-span-8 lg:col-span-8 lg:col-start-3">
          <div className="border-b border-stone-200/80 pb-5">
            <StaggerText text={t('title')} as="h1" className="type-display text-ink" />
            <p className="type-body mt-2 text-stone-500">{t('subtitle')}</p>
          </div>
          <DmcaForm initialProductId={listing ?? ''} />
        </div>
      </div>
    </div>
  );
}
