'use client';

import { Monitor } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { toast } from '@/lib/toast';
import { ConfirmButton } from '../ui/ConfirmButton';

export interface Session {
  familyId: string;
  userAgent: string | null;
  ip: string | null;
  lastUsedAt: string;
}

const device = (ua: string | null, unknownLabel: string) => {
  if (!ua) return unknownLabel;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'API';
  const os = /Mac OS/.test(ua)
    ? 'macOS'
    : /Windows/.test(ua)
      ? 'Windows'
      : /Android/.test(ua)
        ? 'Android'
        : /iPhone|iPad/.test(ua)
          ? 'iOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return [browser, os].filter(Boolean).join(' · ');
};

export function SessionsList({
  sessions,
  dates,
}: {
  sessions: Session[];
  dates: Record<string, string>;
}) {
  const t = useTranslations('account');
  const router = useRouter();
  return (
    <ul className="divide-y divide-stone-100">
      {sessions.map((s) => (
        <li key={s.familyId} className="flex flex-wrap items-center gap-3 py-3 text-sm">
          <Monitor className="h-5 w-5 shrink-0 text-stone-400" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{device(s.userAgent, t('unknownDevice'))}</p>
            <p className="text-xs text-stone-500">
              {s.ip || '—'} · {dates[s.familyId]}
            </p>
          </div>
          <ConfirmButton
            label={t('revoke')}
            confirmLabel={t('confirmRevoke')}
            className="btn-outline min-h-[36px] px-3 py-1.5 text-xs"
            confirmClassName="btn min-h-[36px] bg-rose-700 px-3 py-1.5 text-xs text-white hover:bg-rose-800"
            onConfirm={async () => {
              try {
                await call(`/api/bff/users/me/sessions/${s.familyId}`, { method: 'DELETE' });
                router.refresh();
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          />
        </li>
      ))}
    </ul>
  );
}
