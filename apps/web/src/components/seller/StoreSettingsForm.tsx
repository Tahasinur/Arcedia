'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { toast } from '@/lib/toast';
import type { StoreSummary } from '@/lib/types';

/** Creator Store Settings form (BIZ-13) wired to PATCH /api/bff/stores/mine. */
export function StoreSettingsForm({ store }: { store: StoreSummary }) {
  const t = useTranslations('seller.settingsForm');
  const router = useRouter();
  const [name, setName] = useState(store.name);
  const [description, setDescription] = useState(store.description ?? '');
  const [city, setCity] = useState(store.city ?? '');
  const [accentColor, setAccentColor] = useState(store.accentColor || '#8246c1');
  const [logoUrl, setLogoUrl] = useState(store.logoUrl ?? '');
  const [vacationMode, setVacationMode] = useState(Boolean(store.vacationMode));
  const [pauseCommissions, setPauseCommissions] = useState(Boolean(store.pauseCommissions));
  const [maxCommissionSlots, setMaxCommissionSlots] = useState(store.maxCommissionSlots ?? 4);
  const [website, setWebsite] = useState(store.socialLinks?.website ?? '');
  const [twitter, setTwitter] = useState(store.socialLinks?.twitter ?? '');
  const [github, setGithub] = useState(store.socialLinks?.github ?? '');
  const [artstation, setArtstation] = useState(store.socialLinks?.artstation ?? '');
  const [itch, setItch] = useState(store.socialLinks?.itch ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await call('/api/bff/stores/mine', {
        method: 'PATCH',
        body: {
          name: name.trim(),
          description: description.trim(),
          city: city.trim(),
          accentColor,
          logoUrl: logoUrl.trim() ? logoUrl.trim() : null,
          vacationMode,
          pauseCommissions,
          maxCommissionSlots: Number(maxCommissionSlots),
          socialLinks: {
            website: website.trim(),
            twitter: twitter.trim(),
            github: github.trim(),
            artstation: artstation.trim(),
            itch: itch.trim(),
          },
        },
      });
      toast.success(t('saved'));
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="card space-y-6 p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="store-name" className="label">
            {t('name')}
          </label>
          <input
            id="store-name"
            required
            minLength={3}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="field"
          />
        </div>
        <div>
          <label htmlFor="store-city" className="label">
            {t('city')}
          </label>
          <input
            id="store-city"
            maxLength={80}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="field"
          />
        </div>
      </div>

      <div>
        <label htmlFor="store-bio" className="label">
          {t('description')}
        </label>
        <textarea
          id="store-bio"
          rows={3}
          maxLength={600}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="field"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="store-logo" className="label">
            {t('logoUrl')}
          </label>
          <input
            id="store-logo"
            type="url"
            placeholder="https://…"
            maxLength={500}
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            className="field"
          />
        </div>
        <div>
          <label htmlFor="store-accent" className="label">
            {t('accentColor')}
          </label>
          <div className="flex items-center gap-3">
            <input
              id="store-accent"
              type="color"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              className="h-11 w-14 cursor-pointer rounded border border-stone-300"
            />
            <span className="font-mono text-sm text-stone-600">{accentColor}</span>
          </div>
        </div>
      </div>

      <fieldset className="space-y-3 rounded-xl border border-stone-200 p-4">
        <legend className="px-1 text-sm font-semibold">{t('availability')}</legend>
        <label className="flex min-h-[32px] cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={vacationMode}
            onChange={(e) => setVacationMode(e.target.checked)}
            className="h-5 w-5 accent-accent-600"
          />
          <span>{t('vacationMode')}</span>
        </label>
        <label className="flex min-h-[32px] cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={pauseCommissions}
            onChange={(e) => setPauseCommissions(e.target.checked)}
            className="h-5 w-5 accent-accent-600"
          />
          <span>{t('pauseCommissions')}</span>
        </label>
        <div className="max-w-xs">
          <label htmlFor="store-slots" className="label">
            {t('maxSlots')}
          </label>
          <input
            id="store-slots"
            type="number"
            min={1}
            max={50}
            value={maxCommissionSlots}
            onChange={(e) => setMaxCommissionSlots(Number(e.target.value))}
            className="field"
          />
        </div>
      </fieldset>

      <fieldset className="space-y-3 rounded-xl border border-stone-200 p-4">
        <legend className="px-1 text-sm font-semibold">{t('socialLinks')}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="social-website" className="label">
              Website
            </label>
            <input
              id="social-website"
              type="url"
              placeholder="https://…"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="field"
            />
          </div>
          <div>
            <label htmlFor="social-itch" className="label">
              itch.io
            </label>
            <input
              id="social-itch"
              type="url"
              placeholder="https://creator.itch.io"
              value={itch}
              onChange={(e) => setItch(e.target.value)}
              className="field"
            />
          </div>
          <div>
            <label htmlFor="social-artstation" className="label">
              ArtStation
            </label>
            <input
              id="social-artstation"
              type="url"
              placeholder="https://www.artstation.com/…"
              value={artstation}
              onChange={(e) => setArtstation(e.target.value)}
              className="field"
            />
          </div>
          <div>
            <label htmlFor="social-github" className="label">
              GitHub
            </label>
            <input
              id="social-github"
              type="url"
              placeholder="https://github.com/…"
              value={github}
              onChange={(e) => setGithub(e.target.value)}
              className="field"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="social-twitter" className="label">
              X / Twitter
            </label>
            <input
              id="social-twitter"
              type="url"
              placeholder="https://x.com/…"
              value={twitter}
              onChange={(e) => setTwitter(e.target.value)}
              className="field"
            />
          </div>
        </div>
      </fieldset>

      {error && (
        <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}

      <button disabled={busy} className="btn-accent min-h-[44px]">
        {busy && <Spinner />} {t('save')}
      </button>
    </form>
  );
}
