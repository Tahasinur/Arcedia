import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { AvatarUploader } from '@/components/account/AvatarUploader';
import { EmailVerificationBanner } from '@/components/account/EmailVerificationBanner';
import { PasswordForm } from '@/components/account/PasswordForm';
import { ProfileForm } from '@/components/account/ProfileForm';
import { SessionsList, type Session } from '@/components/account/SessionsList';
import { TwoFactorPanel } from '@/components/account/TwoFactorPanel';
import { StaggerText } from '@/components/motion/StaggerText';
import { ChevronRight, Wallet } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { requireUser } from '@/lib/guard';
import type { CurrentUser } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('title') };
}

interface AuditEvent {
  id: number;
  action: string;
  ip: string | null;
  createdAt: string;
}

export default async function AccountPage() {
  await requireUser('/account');
  const t = await getTranslations('account');
  const tm = await getTranslations('methods');
  const locale = await getLocale();
  const [user, sessions, log] = await Promise.all([
    api<CurrentUser>('/users/me'),
    api<Session[]>('/users/me/sessions'),
    api<AuditEvent[]>('/users/me/security-log'),
  ]);
  const section = 'card p-6 space-y-4';
  return (
    <div className="container-12 py-10">
      <div className="grid-12">
        <div className="col-span-4 space-y-6 sm:col-span-8 lg:col-span-8 lg:col-start-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 pb-5">
            <div>
              <StaggerText text={t('title')} as="h1" className="type-display text-ink" />
              <p className="type-body mt-1 text-stone-500">{user.email}</p>
            </div>
            {user.emailVerified && <EmailVerificationBanner verified />}
          </div>
          {!user.emailVerified && <EmailVerificationBanner verified={false} />}
          <section className={section}>
            <h2 className="type-title text-ink">{t('profile')}</h2>
            <AvatarUploader name={user.name} initial={user.avatarUrl} />
            <div className="border-t border-stone-100 pt-4">
              <ProfileForm user={user} />
            </div>
          </section>
          <Link
            href="/account/payment-methods"
            className="card-interactive group flex items-center gap-4 p-6"
          >
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-accent-50 text-accent-600 transition-transform duration-200 group-hover:scale-105">
              <Wallet className="h-6 w-6" />
            </span>
            <span className="flex-1">
              <span className="type-title block text-ink">{tm('title')}</span>
              <span className="text-sm text-stone-500">{tm('manage')}</span>
            </span>
            <ChevronRight className="h-5 w-5 text-stone-400 transition-transform duration-200 group-hover:translate-x-1" />
          </Link>
          <section className={section}>
            <h2 className="type-title text-ink">{t('twoFactor')}</h2>
            <TwoFactorPanel enabled={user.totpEnabled} />
          </section>
          <section className={section}>
            <h2 className="type-title text-ink">{t('changePassword')}</h2>
            <PasswordForm totpEnabled={user.totpEnabled} />
          </section>
          <section className={section}>
            <h2 className="type-title text-ink">{t('sessions')}</h2>
            <SessionsList
              sessions={sessions}
              dates={Object.fromEntries(
                sessions.map((s) => [s.familyId, dateTime(s.lastUsedAt, locale)]),
              )}
            />
          </section>
          <section className={section}>
            <h2 className="type-title text-ink">{t('securityLog')}</h2>
            <ul className="divide-y divide-stone-100 text-sm">
              {log.map((e) => (
                <li key={e.id} className="flex justify-between gap-4 py-2">
                  <span
                    className={
                      e.action.includes('fail') ||
                      e.action.includes('reuse') ||
                      e.action.includes('locked')
                        ? 'text-rose-600'
                        : ''
                    }
                  >
                    {t.has(`actions.${e.action}`)
                      ? t(`actions.${e.action}` as 'actions.login')
                      : e.action}
                  </span>
                  <span className="text-stone-500">
                    {dateTime(e.createdAt, locale)}
                    {e.ip && ` · ${e.ip}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
