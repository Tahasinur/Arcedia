import { ENGINE_NAMES, gameName } from '@arcedia/contracts';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { ProductDetail } from '@/lib/types';

/** What the buyer receives, what they may do with it, and how it was made. */
export async function ListingDetails({ product }: { product: ProductDetail }) {
  const t = await getTranslations('product');
  const { license, engines, formats, aiUse, game, deliveryDays, revisions } = product.details;
  const rows: [string, React.ReactNode][] = [
    [t('type'), t(`types.${product.listingType}`)],
    ...(game
      ? [
          [
            t('game'),
            <Link
              key={game}
              href={`/search?game=${game}`}
              className="text-accent-600 hover:underline"
            >
              {gameName(game)}
            </Link>,
          ] as [string, React.ReactNode],
        ]
      : []),
    [
      t('license'),
      <>
        {t(`licenses.${license}`)}
        <span className="block text-stone-500">{t(`licenseText.${license}`)}</span>
      </>,
    ],
    [t('engines'), engines.map((e) => ENGINE_NAMES[e]).join(', ')],
    [t('formats'), formats.join(', ')],
    ...(deliveryDays
      ? [[t('delivery'), t('deliveryDays', { count: deliveryDays })] as [string, string]]
      : []),
    ...(revisions !== null
      ? [[t('revisions'), t('revisionCount', { count: revisions })] as [string, string]]
      : []),
    [t('aiUse'), t(`aiUses.${aiUse}`)],
  ];
  return (
    <dl className="divide-y divide-stone-100 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[8rem_1fr] gap-4 py-2.5">
          <dt className="text-stone-500">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
