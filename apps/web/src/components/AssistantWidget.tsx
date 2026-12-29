'use client';

import { Bot, Send, Sparkles, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { Currency } from '@arcedia/contracts';
import { Link, usePathname } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { money } from '@/lib/format';
import type { ProductSummary } from '@/lib/types';

interface ChatEntry {
  role: 'user' | 'assistant';
  text: string;
  products?: ProductSummary[];
}

interface AssistantReply {
  reply: string;
  products: ProductSummary[];
  provider: 'gemini' | 'local';
}

const STORAGE_KEY = 'arc_assistant';

function load(): ChatEntry[] {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]') as ChatEntry[];
  } catch {
    return [];
  }
}

function persist(entries: ChatEntry[]) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-20)));
  } catch {
    // storage unavailable (private mode): the chat still works for this page view
  }
}

/** Floating AI assistant, available on every page with Escape focus return and safe gutter offset. */
export function AssistantWidget({ currency }: { currency: Currency }) {
  const t = useTranslations('assistant');
  const locale = useLocale() as 'es' | 'en';
  const pathname = usePathname();
  const onProductPage = pathname.startsWith('/p/');
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setEntries(load());
  }, []);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [entries.length]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const updateEntries = (updater: (prev: ChatEntry[]) => ChatEntry[]) => {
    setEntries((prev) => {
      const next = updater(prev);
      persist(next);
      return next;
    });
  };

  const ask = async (message: string) => {
    if (!message.trim() || busy) return;
    const history = entries.slice(-10).map(({ role, text }) => ({ role, text }));
    updateEntries((e) => [...e, { role: 'user', text: message }]);
    setText('');
    setBusy(true);
    try {
      const res = await call<AssistantReply>('/api/bff/ai/assistant', {
        body: { message, history, currency, locale },
      });
      updateEntries((e) => [
        ...e,
        { role: 'assistant', text: res.reply, products: res.products.slice(0, 4) },
      ]);
    } catch (err) {
      const msg = (err as Error).message;
      updateEntries((e) => [
        ...e,
        { role: 'assistant', text: /Too many/.test(msg) ? t('limited') : t('error') },
      ]);
    } finally {
      setBusy(false);
    }
  };

  // Lift above the sticky PDP purchase bar on mobile; stay compact in the right gutter on <2xl desktop
  // so full-width tables (/admin) are never overlapped by the FAB.
  const fabPosition = onProductPage
    ? 'right-3 bottom-[132px] md:right-3 md:bottom-4 2xl:right-6 2xl:bottom-6'
    : 'right-3 bottom-[68px] md:right-3 md:bottom-4 2xl:right-6 2xl:bottom-6';
  const drawerPosition = onProductPage
    ? 'right-3 bottom-[184px] md:right-4 md:bottom-20 2xl:right-6 2xl:bottom-24'
    : 'right-3 bottom-[120px] md:right-4 md:bottom-20 2xl:right-6 2xl:bottom-24';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={open ? t('close') : t('open')}
        title={open ? t('close') : t('open')}
        className={`fixed z-40 flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-lg border-2 border-white bg-night px-2.5 py-2 text-sm font-semibold text-white shadow-xl hover:bg-night-soft 2xl:px-4 2xl:py-3 ${fabPosition}`}
      >
        {open ? <X className="h-5 w-5" /> : <Sparkles className="h-5 w-5 text-accent-100" />}
        <span className="hidden 2xl:inline">{open ? t('close') : t('open')}</span>
      </button>

      {open && (
        <section
          role="dialog"
          aria-modal="false"
          aria-label={t('title')}
          className={`fixed z-40 flex h-[min(520px,calc(100vh-13rem))] w-[calc(100vw-1.5rem)] max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-stone-200 md:h-[min(620px,calc(100vh-7rem))] ${drawerPosition}`}
        >
          <header className="flex items-center gap-3 border-b border-stone-100 px-4 py-3">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-accent-100 text-accent-700">
              <Bot className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{t('title')}</p>
              <p className="text-xs text-stone-500">{t('subtitle')}</p>
            </div>
            {entries.length > 0 && (
              <button
                type="button"
                onClick={() => updateEntries(() => [])}
                className="min-h-[32px] rounded-md px-2 text-xs text-stone-600 hover:text-ink"
              >
                {t('clear')}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              aria-label={t('close')}
              className="grid min-h-[36px] min-w-[36px] place-items-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div
            className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-stone-50 p-4"
            aria-live="polite"
          >
            {entries.length === 0 && (
              <div className="space-y-3">
                <p className="rounded-2xl rounded-bl-md bg-white p-3 text-sm shadow-sm">
                  {t('welcome')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {(['s1', 's2', 's3', 's4'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => ask(t(`suggestions.${k}`))}
                      className="min-h-[36px] rounded-full bg-white px-3 py-1.5 text-xs ring-1 ring-stone-200 hover:ring-ink"
                    >
                      {t(`suggestions.${k}`)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {entries.map((entry, i) =>
              entry.role === 'user' ? (
                <p
                  key={i}
                  className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-sm text-white"
                >
                  {entry.text}
                </p>
              ) : (
                <div key={i} className="max-w-[92%] space-y-2">
                  <p className="rounded-2xl rounded-bl-md bg-white px-3.5 py-2 text-sm whitespace-pre-line shadow-sm">
                    {entry.text}
                  </p>
                  {entry.products?.map((p) => (
                    <Link
                      key={p.id}
                      href={`/p/${p.slug}`}
                      onClick={() => setOpen(false)}
                      className="flex items-center gap-3 rounded-2xl bg-white p-2 shadow-sm ring-1 ring-stone-100 hover:ring-ink"
                    >
                      {p.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.image} alt="" className="h-12 w-16 rounded object-cover" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{p.title}</span>
                        <span className="block text-xs text-stone-500">{p.store.name}</span>
                      </span>
                      <span className="text-sm font-semibold">
                        {money(p.price, p.currency, locale)}
                      </span>
                    </Link>
                  ))}
                </div>
              ),
            )}
            {busy && (
              <p
                className="flex w-fit gap-1 rounded-2xl bg-white px-4 py-3 shadow-sm"
                aria-label={t('thinking')}
              >
                {[0, 1, 2].map((d) => (
                  <span
                    key={d}
                    className="h-2 w-2 motion-safe:animate-bounce rounded-full bg-stone-400"
                    style={{ animationDelay: `${d * 150}ms` }}
                  />
                ))}
              </p>
            )}
            <div ref={bottom} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(text);
            }}
            className="flex gap-2 border-t border-stone-100 p-3"
          >
            <label htmlFor="assistant-input" className="sr-only">
              {t('placeholder')}
            </label>
            <input
              ref={input}
              id="assistant-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={1000}
              autoComplete="off"
              placeholder={t('placeholder')}
              className="field flex-1"
            />
            <button
              disabled={busy || !text.trim()}
              className="btn-primary min-h-[44px] min-w-[44px] px-4"
              aria-label={t('send')}
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
          <p className="px-4 pb-2 text-center text-[11px] text-stone-500">{t('disclaimer')}</p>
        </section>
      )}
    </>
  );
}
