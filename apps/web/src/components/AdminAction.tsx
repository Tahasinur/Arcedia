'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { toast } from '@/lib/toast';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { Spinner } from '@/components/ui/Spinner';

export function AdminAction({
  path,
  body,
  label,
  danger,
  method = 'PATCH',
}: {
  path: string;
  body: unknown;
  label: string;
  danger?: boolean;
  method?: 'PATCH' | 'POST';
}) {
  const t = useTranslations('admin');
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      await call(`/api/bff${path}`, { method, body });
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (danger) {
    return (
      <ConfirmButton
        label={label}
        confirmLabel={t('confirmAction')}
        onConfirm={run}
        className="inline-flex min-h-[32px] items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50"
        confirmClassName="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
      />
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={run}
      className="inline-flex min-h-[32px] items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
    >
      {busy && <Spinner className="h-3 w-3" />}
      {label}
    </button>
  );
}
