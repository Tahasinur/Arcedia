import type { Metadata } from 'next';
import { Download, FileBadge2, FileText, PackageCheck } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { StaggerText } from '@/components/motion/StaggerText';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { requireUser } from '@/lib/guard';
import type { LibraryItem } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('library');
  return { title: t('title') };
}

/** Buyer Library (BIZ-10): unlocked assets, completed commissions, versions, licenses, and invoices. */
export default async function LibraryPage() {
  await requireUser('/account/library');
  const t = await getTranslations('library');
  const locale = await getLocale();
  const items = await api<LibraryItem[]>('/trades/library/mine').catch(() => []);

  return (
    <div className="container-12 space-y-6 py-10">
      <div className="border-b border-stone-200/80 pb-5">
        <StaggerText text={t('title')} as="h1" className="type-display text-ink" />
        <p className="type-body mt-2 text-stone-500">{t('subtitle')}</p>
      </div>

      {items.length === 0 ? (
        <div className="card space-y-4 p-10 text-center">
          <PackageCheck className="mx-auto h-10 w-10 text-stone-400" />
          <p className="text-stone-600">{t('empty')}</p>
          <Link href="/search" className="btn-primary">
            {t('browse')}
          </Link>
        </div>
      ) : (
        <div className="grid gap-4">
          {items.map((item) => (
            <article key={item.tradeId} className="card flex flex-col gap-4 p-5 sm:flex-row">
              {item.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.image}
                  alt=""
                  className="h-24 w-32 shrink-0 rounded-xl bg-stone-100 object-cover"
                />
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold">{item.title}</h2>
                  <span className="rounded bg-accent-50 px-2 py-0.5 font-mono text-xs font-semibold text-accent-700">
                    v{item.assetVersion}
                  </span>
                  <span className="rounded bg-stone-100 px-2 py-0.5 text-xs uppercase text-stone-600">
                    {item.license}
                  </span>
                </div>
                <p className="text-sm text-stone-500">
                  {item.storeName} · #{item.orderNumber} · {dateTime(item.updatedAt, locale)}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    href={`/trades/${item.tradeId}`}
                    className="btn-primary min-h-[40px] text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t('openDownloads', { count: item.files.length })}
                  </Link>
                  <a
                    href={`/api/bff/trades/${item.tradeId}/license.pdf`}
                    className="btn-outline min-h-[40px] text-xs"
                  >
                    <FileBadge2 className="h-3.5 w-3.5" /> {t('licensePdf')}
                  </a>
                  <a
                    href={`/api/bff/orders/${item.orderId}/invoice.pdf`}
                    className="btn-outline min-h-[40px] text-xs"
                  >
                    <FileText className="h-3.5 w-3.5" /> {t('invoicePdf')}
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
