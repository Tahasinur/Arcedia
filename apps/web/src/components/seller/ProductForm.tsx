'use client';

import {
  AI_USES,
  APPROVED_GAMES,
  ENGINE_NAMES,
  ENGINES,
  LICENSES,
  LISTING_TYPES,
  MAX_DELIVERY_DAYS,
  MAX_REVISIONS,
  MODS_CATEGORY,
  PRICING_MODES,
  type ListingType,
  type PricingMode,
} from '@arcedia/contracts';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import type { Category, ProductDetail } from '@/lib/types';
import { CopywriterPanel } from './CopywriterPanel';
import { Spinner } from '@/components/ui/Spinner';

interface Row {
  sku?: string;
  options: Record<string, string>;
  stock: number;
}

/** Drawn by scripts/listing-art.mjs, for creators who have no picture yet. */
const PLAIN_COVERS = [1, 2, 3, 4].map((n) => `/listings/cover-${n}.webp`);

const list = (value: unknown) =>
  String(value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

export function ProductForm({
  categories,
  product,
}: {
  categories: Category[];
  product?: ProductDetail & { status?: string };
}) {
  const t = useTranslations('seller');
  const tp = useTranslations('product');
  const locale = useLocale() as 'es' | 'en';
  const router = useRouter();
  const [images, setImages] = useState<string[]>(product?.images ?? []);
  const [imageUrl, setImageUrl] = useState('');
  const [optionName, setOptionName] = useState(product?.options[0]?.name ?? '');
  const [optionValues, setOptionValues] = useState(product?.options[0]?.values.join(', ') ?? '');
  const [rows, setRows] = useState<Row[]>(
    product?.variants.map((v) => ({ sku: v.sku, options: v.options, stock: v.stock })) ?? [
      { options: {}, stock: 10 },
    ],
  );
  const [type, setType] = useState<ListingType>(product?.listingType ?? 'asset');
  const [pricingMode, setPricingMode] = useState<PricingMode>(product?.pricingMode ?? 'fixed');
  const [currency, setCurrency] = useState<'USD' | 'BDT'>(product?.currency ?? 'USD');
  const [category, setCategory] = useState(product?.category ?? categories[0]?.slug ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const field = (name: string) =>
    formRef.current?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;

  const syncedRows = (name: string, rawValues: string, currentRows: Row[]): Row[] => {
    const cleanName = name.trim();
    const values = Array.from(new Set(list(rawValues)));
    if (!cleanName || values.length === 0) {
      return [{ options: {}, stock: currentRows[0]?.stock ?? 10 }];
    }
    return values.map(
      (value) =>
        currentRows.find((r) => r.options[cleanName] === value) ?? {
          options: { [cleanName]: value },
          stock: 5,
        },
    );
  };

  const applyOption = () => {
    setRows((current) => syncedRows(optionName, optionValues, current));
  };

  const upload = async (file: File) => {
    setError('');
    if (file.size > 10 * 1024 * 1024) return setError(t('fields.imageSize'));
    setUploading(true);
    try {
      const sig = await call<{
        url: string;
        apiKey: string;
        timestamp: number;
        folder: string;
        allowed_formats: string;
        transformation: string;
        signature: string;
      }>('/api/bff/seller/uploads/signature', { method: 'POST' });
      const form = new FormData();
      form.append('file', file);
      form.append('api_key', sig.apiKey);
      form.append('timestamp', String(sig.timestamp));
      form.append('folder', sig.folder);
      form.append('allowed_formats', sig.allowed_formats);
      form.append('transformation', sig.transformation);
      form.append('signature', sig.signature);
      const res = await fetch(sig.url, { method: 'POST', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || typeof body.secure_url !== 'string') {
        throw new Error(body.error?.message ?? 'Upload failed');
      }
      setImages((current) => [...current, body.secure_url]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const submit = async (e: { preventDefault: () => void }, status: 'draft' | 'active') => {
    e.preventDefault();
    if (uploading || busy) return;
    if (!formRef.current?.reportValidity()) return;
    if (images.length === 0) return setError(t('fields.needImage'));
    const form = new FormData(formRef.current);
    const number = (name: string) => (form.get(name) ? Number(form.get(name)) : null);
    const currency = String(form.get('currency'));
    const toMinor = (v: FormDataEntryValue | null) => Math.round(Number(v) * 100);
    const cleanOptionName = optionName.trim();
    const values = Array.from(new Set(list(optionValues)));
    const finalRows = syncedRows(cleanOptionName, optionValues, rows);
    setRows(finalRows);
    const previewUrl = (name: string) => {
      const raw = String(form.get(name) ?? '').trim();
      return raw || null;
    };
    const previews = {
      audioUrl: previewUrl('audioUrl'),
      model3dUrl: previewUrl('model3dUrl'),
      videoUrl: previewUrl('videoUrl'),
    };
    const hasPreview = Boolean(previews.audioUrl || previews.model3dUrl || previews.videoUrl);
    const body = {
      title: form.get('title'),
      description: form.get('description'),
      category,
      ...(product ? {} : { listingType: type, ownWork: form.get('ownWork') === 'on' }),
      details: {
        license: form.get('license'),
        engines: form.getAll('engines'),
        formats: list(form.get('formats')),
        aiUse: form.get('aiUse'),
        game: category === MODS_CATEGORY ? form.get('game') : null,
        deliveryDays: type === 'commission' ? number('deliveryDays') : null,
        revisions: type === 'commission' ? number('revisions') : null,
      },
      images,
      ...(product || hasPreview ? { previews } : {}),
      ...(type === 'commission'
        ? { requireAcceptance: form.get('requireAcceptance') === 'on' }
        : {}),
      pricingMode,
      price: { amount: pricingMode === 'free' ? 0 : toMinor(form.get('price')), currency },
      ...(form.get('compareAt')
        ? { compareAt: { amount: toMinor(form.get('compareAt')), currency } }
        : {}),
      options: cleanOptionName && values.length ? [{ name: cleanOptionName, values }] : [],
      variants: finalRows,
      status,
    };
    setBusy(true);
    setError('');
    try {
      if (product) await call(`/api/bff/seller/products/${product.id}`, { method: 'PATCH', body });
      else await call('/api/bff/seller/products', { body });
      router.push('/seller/products');
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form ref={formRef} className="space-y-6" onSubmit={(e) => submit(e, 'active')}>
      <fieldset disabled={Boolean(product)} className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">{t('fields.type')}</legend>
        {LISTING_TYPES.map((k) => (
          <label
            key={k}
            className={`card flex cursor-pointer items-start gap-3 p-4 has-disabled:cursor-default ${type === k ? 'border-accent-500 ring-2 ring-accent-500' : ''}`}
          >
            <input
              type="radio"
              name="listingType"
              checked={type === k}
              onChange={() => setType(k)}
              className="mt-1 h-4 w-4 accent-accent-600"
            />
            <span>
              <span className="block font-semibold">{t(`fields.types.${k}`)}</span>
              <span className="text-sm text-stone-600">{t(`fields.typeHelp.${k}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <section className="card grid gap-4 p-6 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <CopywriterPanel
            getContext={() => ({
              title: field('title')?.value ?? '',
              category,
            })}
            onDraft={(draft) => {
              const title = field('title');
              const description = field('description');
              if (title) title.value = draft.title;
              if (description)
                description.value = [
                  draft.description,
                  draft.bullets.map((b) => `• ${b}`).join('\n'),
                ]
                  .filter(Boolean)
                  .join('\n\n');
            }}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="title">
            {t('fields.title')}
          </label>
          <input
            id="title"
            name="title"
            required
            minLength={3}
            maxLength={140}
            defaultValue={product?.title}
            className="field"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="description">
            {t('fields.description')}
          </label>
          <textarea
            id="description"
            name="description"
            required
            rows={5}
            defaultValue={product?.description}
            className="field"
          />
        </div>
        <div>
          <label className="label" htmlFor="category">
            {t('fields.category')}
          </label>
          <select
            id="category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="field"
          >
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name[locale]}
              </option>
            ))}
          </select>
        </div>
        {category === MODS_CATEGORY && (
          <div>
            <label className="label" htmlFor="game">
              {t('fields.game')}
            </label>
            <select
              id="game"
              name="game"
              required
              defaultValue={product?.details.game ?? ''}
              aria-describedby="game-help"
              className="field"
            >
              <option value="" disabled>
                {t('fields.chooseGame')}
              </option>
              {APPROVED_GAMES.map((g) => (
                <option key={g.slug} value={g.slug}>
                  {g.name}
                </option>
              ))}
            </select>
            <p id="game-help" className="mt-1.5 text-sm text-stone-500">
              {t('fields.gameHelp')}
            </p>
          </div>
        )}
      </section>

      <section className="card grid gap-5 p-6 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="license">
            {t('fields.license')}
          </label>
          <select
            id="license"
            name="license"
            defaultValue={product?.details.license ?? 'commercial'}
            className="field"
          >
            {LICENSES.map((l) => (
              <option key={l} value={l}>
                {tp(`licenses.${l}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="aiUse">
            {t('fields.aiUse')}
          </label>
          <select
            id="aiUse"
            name="aiUse"
            defaultValue={product?.details.aiUse ?? 'none'}
            className="field"
          >
            {AI_USES.map((a) => (
              <option key={a} value={a}>
                {tp(`aiUses.${a}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="formats">
            {t('fields.formats')}
          </label>
          <input
            id="formats"
            name="formats"
            required
            placeholder="PNG, WAV, FBX"
            pattern="\s*[A-Za-z0-9]{1,14}\s*(,\s*[A-Za-z0-9]{1,14}\s*){0,7}"
            defaultValue={product?.details.formats.join(', ')}
            className="field"
          />
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="label">{t('fields.engines')}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {ENGINES.map((e) => (
              <label key={e} className="inline-flex min-h-[44px] cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  name="engines"
                  value={e}
                  defaultChecked={product?.details.engines.includes(e) ?? e === 'any'}
                  className="h-5 w-5 accent-accent-600"
                />
                {ENGINE_NAMES[e]}
              </label>
            ))}
          </div>
        </fieldset>
        {type === 'commission' && (
          <>
            <div>
              <label className="label" htmlFor="deliveryDays">
                {t('fields.deliveryDays')}
              </label>
              <input
                id="deliveryDays"
                name="deliveryDays"
                type="number"
                required
                min={1}
                max={MAX_DELIVERY_DAYS}
                defaultValue={product?.details.deliveryDays ?? 7}
                className="field"
              />
            </div>
            <div>
              <label className="label" htmlFor="revisions">
                {t('fields.revisions')}
              </label>
              <input
                id="revisions"
                name="revisions"
                type="number"
                required
                min={0}
                max={MAX_REVISIONS}
                defaultValue={product?.details.revisions ?? 2}
                className="field"
              />
            </div>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 sm:col-span-2">
              <input
                type="checkbox"
                name="requireAcceptance"
                defaultChecked={product?.requireAcceptance ?? true}
                className="h-5 w-5 shrink-0 accent-accent-600"
              />
              <span className="text-sm font-medium">{t('fields.requireAcceptance')}</span>
            </label>
          </>
        )}
      </section>

      <section className="card space-y-3 p-6">
        <p className="label">{t('fields.images')}</p>
        <div className="flex flex-wrap gap-3">
          {images.map((src, i) => (
            <div
              key={`${src}-${i}`}
              className="relative h-24 w-32 overflow-hidden rounded bg-stone-100 ring-1 ring-stone-200"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => setImages((l) => l.filter((_, idx) => idx !== i))}
                className="absolute top-1 right-1 grid min-h-[28px] min-w-[28px] place-items-center rounded-full bg-white/95 shadow-sm"
                aria-label={t('fields.removeImage')}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <label className="grid h-24 w-32 cursor-pointer place-items-center rounded border-2 border-dashed border-stone-300 text-stone-400 hover:border-ink hover:text-ink">
            {uploading ? (
              <span className="flex flex-col items-center gap-1 text-xs text-stone-600">
                <Spinner className="h-5 w-5" />
                <span>{t('fields.uploadingImage')}</span>
              </span>
            ) : (
              <ImagePlus className="h-6 w-6" />
            )}
            <input
              type="file"
              disabled={uploading}
              aria-label={t('fields.upload')}
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.currentTarget.value = '';
                if (file) void upload(file);
              }}
            />
          </label>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://…"
            aria-label={t('fields.imageAddress')}
            className="field min-w-0 flex-1"
          />
          <button
            type="button"
            className="btn-outline min-h-[44px] shrink-0"
            onClick={() => {
              const trimmed = imageUrl.trim();
              if (/^https:\/\/[^\s"'<>]+$/.test(trimmed)) {
                setError('');
                setImages((l) => [...l, trimmed]);
                setImageUrl('');
              } else {
                setError(t('fields.invalidImageUrl'));
              }
            }}
          >
            {t('fields.addImage')}
          </button>
        </div>
        {images.length === 0 && (
          <div>
            <p className="mb-2 text-sm text-stone-600">{t('fields.plainCovers')}</p>
            <div className="flex flex-wrap gap-3">
              {PLAIN_COVERS.map((src, i) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setImages([src])}
                  aria-label={t('fields.useCover', { n: i + 1 })}
                  className="h-15 w-20 cursor-pointer overflow-hidden rounded ring-1 ring-stone-300 hover:ring-3 hover:ring-accent-500"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="card space-y-3 p-6">
        <p className="font-semibold">{t('fields.previews')}</p>
        <p className="text-sm text-stone-500">{t('fields.previewsHelp')}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="audioUrl">
              {t('fields.audioPreview')}
            </label>
            <input
              id="audioUrl"
              name="audioUrl"
              type="url"
              placeholder="https://…/preview.mp3"
              defaultValue={product?.previews?.audioUrl ?? ''}
              className="field"
            />
          </div>
          <div>
            <label className="label" htmlFor="model3dUrl">
              {t('fields.model3dPreview')}
            </label>
            <input
              id="model3dUrl"
              name="model3dUrl"
              type="url"
              placeholder="https://…/model.glb"
              defaultValue={product?.previews?.model3dUrl ?? ''}
              className="field"
            />
          </div>
          <div>
            <label className="label" htmlFor="videoUrl">
              {t('fields.videoPreview')}
            </label>
            <input
              id="videoUrl"
              name="videoUrl"
              type="url"
              placeholder="https://…/demo.mp4"
              defaultValue={product?.previews?.videoUrl ?? ''}
              className="field"
            />
          </div>
        </div>
      </section>

      <section className="card grid gap-4 p-4 sm:grid-cols-4 sm:p-6">
        <div className="min-w-0">
          <label className="label" htmlFor="pricingMode">
            {t('fields.pricingMode')}
          </label>
          <select
            id="pricingMode"
            name="pricingMode"
            value={pricingMode}
            onChange={(e) => setPricingMode(e.target.value as PricingMode)}
            className="field"
          >
            {PRICING_MODES.map((m) => (
              <option key={m} value={m}>
                {t(`fields.pricingModes.${m}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label className="label" htmlFor="currency">
            {t('fields.currency')}
          </label>
          <select
            id="currency"
            name="currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as 'USD' | 'BDT')}
            className="field"
          >
            <option value="USD">USD ($)</option>
            <option value="BDT">BDT (৳)</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="price">
            {t('fields.price')}
          </label>
          <input
            id="price"
            name="price"
            type="number"
            step="0.01"
            min={pricingMode === 'fixed' ? (currency === 'BDT' ? '350' : '3') : '0'}
            required={pricingMode !== 'free'}
            disabled={pricingMode === 'free'}
            defaultValue={product ? product.price / 100 : pricingMode === 'free' ? 0 : undefined}
            className="field"
          />
        </div>
        <div>
          <label className="label" htmlFor="compareAt">
            {t('fields.compareAt')}
          </label>
          <input
            id="compareAt"
            name="compareAt"
            type="number"
            step="0.01"
            min="0"
            defaultValue={product?.compareAt ? product.compareAt / 100 : undefined}
            className="field"
          />
        </div>
      </section>

      <section className="card space-y-4 p-4 sm:p-6">
        <p className="font-semibold">{t('fields.variants')}</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
          <div className="min-w-0">
            <label className="label" htmlFor="optionName">
              {t('fields.optionName')}
            </label>
            <input
              id="optionName"
              value={optionName}
              onChange={(e) => setOptionName(e.target.value)}
              className="field"
            />
          </div>
          <div className="min-w-0">
            <label className="label" htmlFor="optionValues">
              {t('fields.optionValues')}
            </label>
            <input
              id="optionValues"
              value={optionValues}
              onChange={(e) => setOptionValues(e.target.value)}
              className="field"
            />
          </div>
          <button type="button" onClick={applyOption} className="btn-outline shrink-0">
            {t('fields.addOption')}
          </button>
        </div>
        <ul className="divide-y divide-stone-100">
          {rows.map((row, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0 font-medium break-words">
                {Object.values(row.options).join(' / ') || t('fields.noVariants')}
              </span>
              <label className="flex shrink-0 items-center gap-2">
                {t('stock')}
                <input
                  type="number"
                  min={0}
                  value={row.stock}
                  onChange={(e) =>
                    setRows((list) =>
                      list.map((r, j) => (j === i ? { ...r, stock: Number(e.target.value) } : r)),
                    )
                  }
                  className="field w-24 py-1.5 sm:w-28"
                />
              </label>
            </li>
          ))}
        </ul>
      </section>

      {!product && (
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 font-medium">
          <input
            type="checkbox"
            name="ownWork"
            required
            className="h-5 w-5 shrink-0 accent-accent-600"
          />
          {t('fields.ownWork')}
        </label>
      )}
      {error && (
        <p className="text-sm text-rose-600" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button disabled={busy || uploading} className="btn-accent min-h-[44px]">
          {(busy || uploading) && <Spinner />}
          {product ? t('fields.save') : t('fields.publish')}
        </button>
        {(!product || product.status === 'draft') && (
          <button
            type="button"
            disabled={busy || uploading}
            className="btn-outline min-h-[44px]"
            onClick={(e) => submit(e, 'draft')}
          >
            {t('fields.saveDraft')}
          </button>
        )}
      </div>
    </form>
  );
}
