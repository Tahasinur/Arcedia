import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

const SECTIONS = ['stored', 'google', 'seen', 'cookies', 'where', 'remove'] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('privacy');
  return { title: t('title') };
}

/** Google asks for a public page like this before it lets everyone sign in. */
export default async function PrivacyPage() {
  const t = await getTranslations('privacy');
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="font-display text-4xl">{t('title')}</h1>
      <p className="mt-3 text-stone-600">{t('intro')}</p>
      {SECTIONS.map((section) => (
        <section key={section} className="mt-8">
          <h2 className="text-lg font-semibold">{t(`${section}.title`)}</h2>
          <p className="mt-2 text-stone-600">{t(`${section}.text`)}</p>
        </section>
      ))}
    </div>
  );
}
