import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { OpenStoreForm } from '@/components/OpenStoreForm';
import { StaggerText } from '@/components/motion/StaggerText';
import { Link, redirect } from '@/i18n/navigation';
import { session } from '@/lib/api';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('sell');
  return { title: t('title') };
}

export default async function SellPage() {
  const t = await getTranslations('sell');
  const user = await session();
  if (user?.roles.includes('seller')) redirect({ href: '/seller', locale: await getLocale() });
  return (
    <div className="container-12 py-12">
      <div className="grid-12">
        <div className="col-span-4 sm:col-span-8 lg:col-span-6 lg:col-start-4">
          <StaggerText text={t('title')} as="h1" className="type-display text-ink" />
          <p className="type-body mt-3 text-stone-500">{t('subtitle')}</p>
          <div className="card mt-8 p-8">
            {user ? (
              <OpenStoreForm />
            ) : (
              <Link href="/login?next=/sell" className="btn-primary w-full">
                {t('loginFirst')}
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
