import { Suspense } from 'react';
import { AuthForm, type DemoRole } from '@/components/AuthForm';
import { api } from '@/lib/api';

export default async function RegisterPage() {
  // Without an answer from the API there is nothing to sign in to, so no demo buttons either.
  const { demo } = await api<{ demo: DemoRole[] }>('/auth/providers', { auth: false }).catch(
    () => ({ demo: [] }),
  );
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo.svg"
        alt="Arcedia"
        width={304}
        height={216}
        className="mx-auto mb-6 h-54 w-auto"
      />
      <div className="card p-8">
        <Suspense>
          <AuthForm mode="register" demo={demo} />
        </Suspense>
      </div>
    </div>
  );
}
