import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';
import { AuthForm, type DemoRole } from '@/components/AuthForm';
import { api } from '@/lib/api';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  return { title: t('registerTitle') };
}

export default async function RegisterPage() {
  // Without an answer from the API there is nothing to sign in to, so no demo buttons either.
  const { demo } = await api<{ demo: DemoRole[] }>('/auth/providers', { auth: false }).catch(
    () => ({ demo: [] }),
  );
  return (
    <div className="container-12 py-12">
      <div className="grid-12">
        <div className="col-span-4 mx-auto w-full max-w-md sm:col-span-8 lg:col-span-6 lg:col-start-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.svg"
            alt="Arcedia"
            width={304}
            height={216}
            className="mx-auto mb-6 h-44 w-auto"
          />
          <div className="card p-8">
            <Suspense>
              <AuthForm mode="register" demo={demo} />
            </Suspense>
          </div>
        </div>
      </div>
    </div>
  );
}
