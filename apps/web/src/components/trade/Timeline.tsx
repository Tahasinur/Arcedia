import { getLocale, getTranslations } from 'next-intl/server';
import { dateTime } from '@/lib/format';
import type { TradeEventView } from '@/lib/types';

/** Newest first. Notes are only there for the two sides of the trade, never on the public page. */
export async function Timeline({ events }: { events: TradeEventView[] }) {
  const t = await getTranslations('trade');
  const locale = await getLocale();
  return (
    <ol className="relative space-y-5 border-l-2 border-stone-200 pl-6">
      {[...events].reverse().map((e, i) => (
        <li key={`${e.reason}-${e.at}`} className="relative text-sm">
          {/* Square markers, like the pixels of the logo. */}
          <span
            aria-hidden
            className={`absolute top-1 -left-[31px] h-3 w-3 ${i === 0 ? 'bg-accent-600' : 'bg-stone-300'}`}
          />
          <p className="font-medium">{t(`moves.${e.reason}`)}</p>
          {e.note && (
            <p className="mt-1 rounded-lg bg-stone-50 p-3 break-words whitespace-pre-line text-stone-700">
              {e.note}
            </p>
          )}
          <p className="mt-0.5 text-xs text-stone-500">
            {t(`actors.${e.actor}`)}, {dateTime(e.at, locale)}
          </p>
        </li>
      ))}
    </ol>
  );
}
