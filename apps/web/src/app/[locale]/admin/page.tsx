import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { AdminAction } from '@/components/AdminAction';
import { StaggerText } from '@/components/motion/StaggerText';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import type { DisputeView } from '@/lib/types';
import { requireUser } from '@/lib/guard';

interface AdminUser {
  id: string;
  email: string;
  name: string;
  roles: string[];
  status: string;
  totpEnabled: boolean;
  lastLoginAt: string | null;
}
interface AdminStore {
  id: string;
  name: string;
  slug: string;
  city: string;
  status: string;
  ownerEmail: string;
}
interface AdminProduct {
  id: string;
  slug: string;
  title: string;
  status: string;
  store: { name: string };
}
interface AuditEvent {
  id: number;
  action: string;
  userId: string | null;
  ip: string | null;
  createdAt: string;
}
interface Stats {
  users: number;
  sellers: number;
  twoFactor: number;
  newThisWeek: number;
}

interface AdminDmca {
  _id: string;
  productId: string;
  productTitle: string;
  claimantName: string;
  claimantEmail: string;
  status: string;
  createdAt: string;
}

const TABS = ['users', 'stores', 'products', 'disputes', 'dmca', 'audit'] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin');
  return { title: t('title') };
}

export default async function AdminPage({ searchParams }: PageProps<'/[locale]/admin'>) {
  await requireUser('/admin', 'admin');
  const t = await getTranslations('admin');
  const ta = await getTranslations('account');
  const to = await getTranslations('orders');
  const tn = await getTranslations('nav');
  const locale = await getLocale();
  const requested = (await searchParams).tab;
  const tab = TABS.find((x) => x === requested) ?? 'users';
  const [stats, sales] = await Promise.all([
    api<Stats>('/admin/stats'),
    api<{ orders: number; gmv: number; commission: number }>('/admin/orders/stats').catch(
      () => null,
    ),
  ]);
  const cell = 'p-3 align-middle';
  const head = 'bg-stone-50 text-left text-xs font-semibold uppercase tracking-wide text-stone-600';

  const roleLabel = (role: string) =>
    t.has(`roles.${role}`) ? t(`roles.${role}` as 'roles.buyer') : role;
  const statusLabel = (status: string) =>
    t.has(`status.${status}`) ? t(`status.${status}` as 'status.active') : status;
  const reasonLabel = (reason: string) =>
    to.has(`reasons.${reason}`)
      ? to(`reasons.${reason}` as 'reasons.not_received')
      : reason.replaceAll('_', ' ');

  let content: React.ReactNode = null;
  if (tab === 'users') {
    const users = await api<AdminUser[]>('/admin/users');
    content =
      users.length === 0 ? (
        <p className="p-8 text-center text-sm text-stone-500">{t('empty')}</p>
      ) : (
        <table className="w-full min-w-[540px] text-sm">
          <thead className={head}>
            <tr>
              <th scope="col" className={cell}>
                {t('table.user')}
              </th>
              <th scope="col" className={cell}>
                {t('table.roles')}
              </th>
              <th scope="col" className={cell}>
                {t('stats.twoFactor')}
              </th>
              <th scope="col" className={cell}>
                {t('table.when')}
              </th>
              <th scope="col" className={`${cell} text-right`}>
                {t('table.action')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {users.map((u) => (
              <tr key={u.id}>
                <td className={cell}>
                  <p className="font-medium">{u.name}</p>
                  <p className="text-xs text-stone-500">{u.email}</p>
                </td>
                <td className={cell}>{u.roles.map(roleLabel).join(', ')}</td>
                <td className={cell}>{u.totpEnabled ? '2FA ✓' : '—'}</td>
                <td className={`${cell} text-xs text-stone-500`}>
                  {u.lastLoginAt ? dateTime(u.lastLoginAt, locale) : '—'}
                </td>
                <td className={`${cell} text-right`}>
                  {u.roles.includes('admin') ? null : u.status === 'active' ? (
                    <AdminAction
                      path={`/admin/users/${u.id}`}
                      body={{ status: 'suspended' }}
                      label={t('suspend')}
                      danger
                    />
                  ) : (
                    <AdminAction
                      path={`/admin/users/${u.id}`}
                      body={{ status: 'active' }}
                      label={t('activate')}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
  } else if (tab === 'stores') {
    const stores = await api<AdminStore[]>('/admin/stores');
    content =
      stores.length === 0 ? (
        <p className="p-8 text-center text-sm text-stone-500">{t('empty')}</p>
      ) : (
        <table className="w-full min-w-[480px] text-sm">
          <thead className={head}>
            <tr>
              <th scope="col" className={cell}>
                {t('table.store')}
              </th>
              <th scope="col" className={cell}>
                {t('table.status')}
              </th>
              <th scope="col" className={`${cell} text-right`}>
                {t('table.action')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {stores.map((s) => (
              <tr key={s.id}>
                <td className={cell}>
                  <Link
                    href={`/s/${s.slug}`}
                    className="inline-flex min-h-[28px] items-center font-medium hover:underline"
                  >
                    {s.name}
                  </Link>
                  <p className="text-xs text-stone-500">
                    {s.ownerEmail}
                    {s.city ? ` · ${s.city}` : ''}
                  </p>
                </td>
                <td className={cell}>{statusLabel(s.status)}</td>
                <td className={`${cell} text-right`}>
                  {s.status === 'active' ? (
                    <AdminAction
                      path={`/admin/stores/${s.id}`}
                      body={{ status: 'suspended' }}
                      label={t('suspend')}
                      danger
                    />
                  ) : (
                    <AdminAction
                      path={`/admin/stores/${s.id}`}
                      body={{ status: 'active' }}
                      label={t('activate')}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
  } else if (tab === 'products') {
    const products = await api<AdminProduct[]>('/admin/products');
    content =
      products.length === 0 ? (
        <p className="p-8 text-center text-sm text-stone-500">{t('empty')}</p>
      ) : (
        <table className="w-full min-w-[480px] text-sm">
          <thead className={head}>
            <tr>
              <th scope="col" className={cell}>
                {t('table.listing')}
              </th>
              <th scope="col" className={cell}>
                {t('table.status')}
              </th>
              <th scope="col" className={`${cell} text-right`}>
                {t('table.action')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {products.map((p) => (
              <tr key={p.id}>
                <td className={cell}>
                  <Link
                    href={`/p/${p.slug}`}
                    className="inline-flex min-h-[28px] items-center font-medium hover:underline"
                  >
                    {p.title}
                  </Link>
                  <p className="text-xs text-stone-500">{p.store.name}</p>
                </td>
                <td className={cell}>{statusLabel(p.status)}</td>
                <td className={`${cell} text-right`}>
                  {p.status === 'blocked' ? (
                    <AdminAction
                      path={`/admin/products/${p.id}`}
                      body={{ status: 'active' }}
                      label={t('unblock')}
                    />
                  ) : (
                    <AdminAction
                      path={`/admin/products/${p.id}`}
                      body={{ status: 'blocked' }}
                      label={t('block')}
                      danger
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
  } else if (tab === 'disputes') {
    const td = await getTranslations('disputes');
    const list = await api<DisputeView[]>('/admin/disputes');
    content =
      list.length === 0 ? (
        <p className="p-8 text-center text-sm text-stone-500">{t('empty')}</p>
      ) : (
        <table className="w-full min-w-[540px] text-sm">
          <thead className={head}>
            <tr>
              <th scope="col" className={cell}>
                {t('table.reason')}
              </th>
              <th scope="col" className={cell}>
                {t('table.amount')}
              </th>
              <th scope="col" className={cell}>
                {t('table.status')}
              </th>
              <th scope="col" className={cell}>
                {t('table.when')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {list.map((d) => (
              <tr key={d.id}>
                <td className={cell}>
                  <Link
                    href={`/account/disputes/${d.id}`}
                    className="inline-flex min-h-[28px] items-center font-medium hover:underline"
                  >
                    {reasonLabel(d.reason)}
                  </Link>
                  <p className="line-clamp-1 text-xs text-stone-500">{d.description}</p>
                </td>
                <td className={cell}>{money(d.requestedAmount, d.currency, locale)}</td>
                <td className={cell}>{td(`status.${d.status}`)}</td>
                <td className={`${cell} text-xs text-stone-500`}>
                  {dateTime(d.createdAt, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
  } else if (tab === 'dmca') {
    const claims = await api<AdminDmca[]>('/admin/dmca').catch(() => []);
    content =
      claims.length === 0 ? (
        <p className="p-8 text-center text-sm text-stone-500">{t('empty')}</p>
      ) : (
        <table className="w-full min-w-[600px] text-sm">
          <thead className={head}>
            <tr>
              <th scope="col" className="p-3">
                {t('table.listing')}
              </th>
              <th scope="col" className="p-3">
                {t('table.owner')}
              </th>
              <th scope="col" className="p-3">
                {t('table.status')}
              </th>
              <th scope="col" className="p-3 text-right">
                {t('table.action')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {claims.map((c) => (
              <tr key={c._id}>
                <td className={cell}>
                  <span className="font-medium">{c.productTitle}</span>
                  <span className="block text-xs text-stone-500">
                    {dateTime(c.createdAt, locale)}
                  </span>
                </td>
                <td className={cell}>
                  <span>{c.claimantName}</span>
                  <span className="block text-xs text-stone-500">{c.claimantEmail}</span>
                </td>
                <td className={cell}>{statusLabel(c.status)}</td>
                <td className={`${cell} text-right`}>
                  {c.status === 'open' ? (
                    <span className="inline-flex gap-2">
                      <AdminAction
                        path={`/admin/dmca/${c._id}/enforce`}
                        method="POST"
                        body={{ action: 'enforce' }}
                        label={t('enforceTakedown')}
                        danger
                      />
                      <AdminAction
                        path={`/admin/dmca/${c._id}/enforce`}
                        method="POST"
                        body={{ action: 'dismiss' }}
                        label={t('dismissClaim')}
                      />
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
  } else {
    const events = await api<AuditEvent[]>('/admin/audit');
    content =
      events.length === 0 ? (
        <p className="p-8 text-center text-sm text-stone-500">{t('empty')}</p>
      ) : (
        <table className="w-full min-w-[540px] text-sm">
          <thead className={head}>
            <tr>
              <th scope="col" className={cell}>
                {t('table.event')}
              </th>
              <th scope="col" className={cell}>
                {t('table.user')}
              </th>
              <th scope="col" className={cell}>
                {t('table.ip')}
              </th>
              <th scope="col" className={cell}>
                {t('table.when')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {events.map((e) => (
              <tr key={e.id}>
                <td className={cell}>
                  {ta.has(`actions.${e.action}`)
                    ? ta(`actions.${e.action}` as 'actions.login')
                    : e.action}
                </td>
                <td className={`${cell} font-mono text-xs text-stone-500`}>
                  {e.userId?.slice(0, 8) ?? '—'}
                </td>
                <td className={`${cell} text-xs text-stone-500`}>{e.ip ?? '—'}</td>
                <td className={`${cell} text-xs text-stone-500`}>
                  {dateTime(e.createdAt, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
  }

  return (
    <div className="container-12 space-y-6 py-10">
      <div className="border-b border-stone-200/80 pb-5">
        <StaggerText text={t('title')} as="h1" className="type-display text-ink" />
      </div>
      <div className="grid-12">
        {(['users', 'sellers', 'twoFactor', 'newThisWeek'] as const).map((k) => (
          <div key={k} className="card col-span-2 p-5 sm:col-span-4 lg:col-span-3">
            <p className="text-sm text-stone-500">{t(`stats.${k}`)}</p>
            <p className="type-title mt-1 text-ink">{stats[k]}</p>
          </div>
        ))}
      </div>
      {sales && (
        <div className="grid-12">
          <div className="card col-span-4 p-5 sm:col-span-4 lg:col-span-4">
            <p className="text-sm text-stone-500">{t('gmv')}</p>
            <p className="type-title mt-1 text-ink">{money(sales.gmv, 'USD', locale)}</p>
          </div>
          <div className="card col-span-4 p-5 sm:col-span-4 lg:col-span-4">
            <p className="text-sm text-stone-500">{t('commission')}</p>
            <p className="type-title mt-1 text-ink">{money(sales.commission, 'USD', locale)}</p>
          </div>
          <div className="card col-span-4 p-5 sm:col-span-8 lg:col-span-4">
            <p className="text-sm text-stone-500">{t('orders')}</p>
            <p className="type-title mt-1 text-ink">{sales.orders}</p>
          </div>
        </div>
      )}
      <nav aria-label={tn('adminNav')} className="flex flex-wrap gap-2">
        {TABS.map((x) => (
          <Link
            key={x}
            href={`/admin?tab=${x}`}
            aria-current={x === tab ? 'page' : undefined}
            className={`inline-flex min-h-[40px] items-center rounded-lg px-4 py-2 text-sm font-medium transition-colors ${x === tab ? 'bg-accent-600 text-white' : 'bg-white ring-1 ring-stone-200 hover:bg-stone-50'}`}
          >
            {t(x)}
          </Link>
        ))}
      </nav>
      <section className="card min-w-0 overflow-x-auto">{content}</section>
    </div>
  );
}
