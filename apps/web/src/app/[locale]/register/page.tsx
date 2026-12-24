import { Suspense } from 'react';
import { AuthForm } from '@/components/AuthForm';

export default function RegisterPage() {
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
          <AuthForm mode="register" />
        </Suspense>
      </div>
    </div>
  );
}
