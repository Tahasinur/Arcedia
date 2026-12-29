'use client';

import type { TradeFileKind } from '@arcedia/contracts';
import {
  CheckCircle2,
  Clock,
  Download,
  FileBadge2,
  Heart,
  Lock,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { Spinner } from '@/components/ui/Spinner';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { money } from '@/lib/format';
import { toast } from '@/lib/toast';
import type { TradeDetail, TradeFileItem } from '@/lib/types';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * SafeTrade Phase 3 panel: malware-scanned file vault, escrow lock indicator, 60s signed
 * downloads, PDF license certificates, deadline extensions, mutual cancellation, milestones, and tips.
 */
export function TradeFilesPanel({ trade }: { trade: TradeDetail }) {
  const t = useTranslations('trade.files');
  const locale = useLocale();
  const router = useRouter();
  const [files, setFiles] = useState<TradeFileItem[] | null>(null);
  const [kind, setKind] = useState<TradeFileKind>(
    trade.viewerRole === 'seller' ? 'final' : 'reference',
  );
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState('');
  const [extDays, setExtDays] = useState(3);
  const [extReason, setExtReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [milestoneTitle, setMilestoneTitle] = useState('');
  const [tipMajor, setTipMajor] = useState('5');

  const runAction = async (fn: () => Promise<void>) => {
    if (actionBusy) return;
    setActionBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActionBusy(false);
    }
  };

  const load = useCallback(async () => {
    try {
      const res = await call<{ files: TradeFileItem[] }>(`/api/bff/trades/${trade.id}/files`);
      setFiles(res.files);
    } catch (err) {
      setError((err as Error).message);
      setFiles([]);
    }
  }, [trade.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const onUpload = async (file: File) => {
    setError('');
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(t('fileTooLarge'));
      return;
    }
    setBusy(true);
    try {
      const dataBase64 = await fileToBase64(file);
      await call(`/api/bff/trades/${trade.id}/files`, {
        body: {
          kind,
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          dataBase64,
        },
      });
      toast.success(t('uploaded'));
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onDownload = async (fileId: string) => {
    await runAction(async () => {
      const res = await call<{ url: string }>(
        `/api/bff/trades/${trade.id}/files/${fileId}/download-url`,
        {
          body: {},
        },
      );
      window.open(res.url, '_blank', 'noopener,noreferrer');
    });
  };

  const canUpload =
    (trade.viewerRole === 'seller' &&
      ['in_progress', 'reviewing', 'disputed', 'completed'].includes(trade.state)) ||
    (trade.viewerRole === 'buyer' &&
      ['pending_acceptance', 'in_progress', 'reviewing'].includes(trade.state));

  const licenseUnlocked =
    trade.state === 'completed' || (trade.type === 'asset' && trade.state === 'reviewing');

  const milestones = trade.milestones ?? [];

  return (
    <div className="space-y-6">
      {/* Deliverables & Escrow File Vault */}
      <section className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <ShieldCheck className="h-5 w-5 text-accent-600" />
            {t('heading')}
          </h2>
          {licenseUnlocked && (
            <a
              href={`/api/bff/trades/${trade.id}/license.pdf`}
              className="btn-outline min-h-[40px] text-xs"
            >
              <FileBadge2 className="h-4 w-4" /> {t('downloadLicense')}
            </a>
          )}
        </div>

        {error && (
          <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700" role="alert">
            {error}
          </p>
        )}

        {canUpload && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
            {trade.viewerRole === 'seller' && (
              <>
                <label htmlFor="trade-file-kind" className="sr-only">
                  {t('fileKind')}
                </label>
                <select
                  id="trade-file-kind"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as TradeFileKind)}
                  className="field w-auto text-base sm:text-sm"
                >
                  <option value="preview">{t('kindPreview')}</option>
                  <option value="final">{t('kindFinal')}</option>
                  <option value="reference">{t('kindReference')}</option>
                </select>
              </>
            )}
            <label className="btn-outline min-h-[44px] cursor-pointer">
              {busy ? <Spinner /> : <Upload className="h-4 w-4" />} {t('upload')}
              <input
                type="file"
                disabled={busy}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.currentTarget.value = '';
                  if (f) void onUpload(f);
                }}
              />
            </label>
            <span className="text-xs text-stone-500">{t('scanHint')}</span>
          </div>
        )}

        {files === null ? (
          <div className="skeleton h-16" aria-busy />
        ) : files.length === 0 ? (
          <p className="text-sm text-stone-500">{t('empty')}</p>
        ) : (
          <ul className="divide-y divide-stone-100">
            {files.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {f.filename}{' '}
                    <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs uppercase text-stone-600">
                      {f.kind}
                    </span>
                    {f.watermarked && (
                      <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">
                        {t('watermarked')}
                      </span>
                    )}
                  </p>
                  <p className="truncate font-mono text-xs text-stone-500">
                    {formatBytes(f.sizeBytes)} · SHA-256 {f.sha256.slice(0, 16)}… · {t('scanClean')}
                  </p>
                </div>
                {f.locked ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-600">
                    <Lock className="h-3.5 w-3.5" /> {t('locked')}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void onDownload(f.id)}
                    className="btn-primary min-h-[40px] px-3 py-1.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> {t('download')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Commission Milestones (BIZ-06) */}
      {trade.type === 'commission' &&
        (milestones.length > 0 ||
          (trade.viewerRole === 'seller' &&
            ['pending_acceptance', 'in_progress', 'reviewing'].includes(trade.state))) && (
          <section className="card space-y-3 p-6">
            <h2 className="text-lg font-semibold">{t('milestonesHeading')}</h2>
            {milestones.length > 0 && (
              <ul className="space-y-2">
                {milestones.map((m, idx) => (
                  <li
                    key={`${m.title}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 px-3 py-2 text-sm"
                  >
                    <span className="flex items-center gap-2">
                      <CheckCircle2
                        className={`h-4 w-4 ${m.status === 'approved' ? 'text-emerald-600' : 'text-stone-300'}`}
                      />
                      <span className="font-medium">{m.title}</span>
                      <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">
                        {m.status}
                      </span>
                    </span>
                    {trade.viewerRole === 'buyer' && m.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        className="btn-outline min-h-[36px] px-3 py-1 text-xs"
                        onClick={() =>
                          void runAction(async () => {
                            await call(`/api/bff/trades/${trade.id}/milestones/${idx}/approve`, {
                              body: {},
                            });
                            router.refresh();
                          })
                        }
                      >
                        {t('approveMilestone')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {trade.viewerRole === 'seller' &&
              ['pending_acceptance', 'in_progress', 'reviewing'].includes(trade.state) && (
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!milestoneTitle.trim()) return;
                    void runAction(async () => {
                      await call(`/api/bff/trades/${trade.id}/milestones`, {
                        body: {
                          milestones: [
                            ...milestones.map((m) => ({
                              title: m.title,
                              status: m.status,
                              note: m.note,
                            })),
                            { title: milestoneTitle.trim(), status: 'pending' },
                          ],
                        },
                      });
                      setMilestoneTitle('');
                      router.refresh();
                    });
                  }}
                >
                  <label htmlFor="milestone-title" className="sr-only">
                    {t('milestonePlaceholder')}
                  </label>
                  <input
                    id="milestone-title"
                    value={milestoneTitle}
                    onChange={(e) => setMilestoneTitle(e.target.value)}
                    placeholder={t('milestonePlaceholder')}
                    maxLength={80}
                    className="field min-w-0 flex-1"
                  />
                  <button disabled={actionBusy} className="btn-outline min-h-[44px]">
                    {t('addMilestone')}
                  </button>
                </form>
              )}
          </section>
        )}

      {/* Mutually Agreed Deadline Extensions (BIZ-05) */}
      {trade.state === 'in_progress' && (
        <section className="card space-y-3 p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Clock className="h-5 w-5 text-accent-600" /> {t('extensionHeading')}
          </h2>
          {trade.extensionDays ? (
            <div className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm">
              <p className="font-medium">
                {t('extensionPending', { days: trade.extensionDays })} — {trade.extensionReason}
              </p>
              {trade.viewerRole === 'buyer' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={actionBusy}
                    className="btn-accent"
                    onClick={() =>
                      void runAction(async () => {
                        await call(`/api/bff/trades/${trade.id}/extend-respond`, {
                          body: { accept: true },
                        });
                        router.refresh();
                      })
                    }
                  >
                    {t('acceptExtension')}
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    className="btn-outline"
                    onClick={() =>
                      void runAction(async () => {
                        await call(`/api/bff/trades/${trade.id}/extend-respond`, {
                          body: { accept: false },
                        });
                        router.refresh();
                      })
                    }
                  >
                    {t('declineExtension')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            trade.viewerRole === 'seller' && (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!extReason.trim()) return;
                  void runAction(async () => {
                    await call(`/api/bff/trades/${trade.id}/extend-request`, {
                      body: { days: extDays, reason: extReason.trim() },
                    });
                    setExtReason('');
                    toast.success(t('extensionSent'));
                    router.refresh();
                  });
                }}
              >
                <div>
                  <label htmlFor="ext-days" className="label">
                    {t('extensionDays')}
                  </label>
                  <input
                    id="ext-days"
                    type="number"
                    min={1}
                    max={30}
                    value={extDays}
                    onChange={(e) => setExtDays(Number(e.target.value))}
                    className="field w-24"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <label htmlFor="ext-reason" className="label">
                    {t('extensionReason')}
                  </label>
                  <input
                    id="ext-reason"
                    required
                    minLength={3}
                    maxLength={1000}
                    value={extReason}
                    onChange={(e) => setExtReason(e.target.value)}
                    className="field"
                  />
                </div>
                <button disabled={actionBusy} className="btn-outline min-h-[44px]">
                  {t('requestExtension')}
                </button>
              </form>
            )
          )}
        </section>
      )}

      {/* Mutual Cancellation (BIZ-04) */}
      {['pending_acceptance', 'in_progress'].includes(trade.state) &&
        (trade.viewerRole === 'buyer' || trade.viewerRole === 'seller') && (
          <section className="card space-y-3 p-6">
            <h2 className="text-lg font-semibold">{t('cancelHeading')}</h2>
            {trade.cancelRequestedBy ? (
              <div className="space-y-3 rounded-xl bg-rose-50 p-4 text-sm">
                <p>
                  {t('cancelPending', { by: trade.cancelRequestedBy })} — {trade.cancelReason}
                </p>
                {trade.cancelRequestedBy !== trade.viewerRole && (
                  <ConfirmButton
                    label={t('acceptCancel')}
                    confirmLabel={t('confirmCancel')}
                    disabled={actionBusy}
                    onConfirm={() =>
                      runAction(async () => {
                        await call(`/api/bff/trades/${trade.id}/cancel-accept`, { body: {} });
                        router.refresh();
                      })
                    }
                  />
                )}
              </div>
            ) : (
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!cancelReason.trim()) return;
                  void runAction(async () => {
                    await call(`/api/bff/trades/${trade.id}/cancel-request`, {
                      body: { message: cancelReason.trim() },
                    });
                    setCancelReason('');
                    router.refresh();
                  });
                }}
              >
                <label htmlFor="cancel-reason" className="sr-only">
                  {t('cancelPlaceholder')}
                </label>
                <input
                  id="cancel-reason"
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder={t('cancelPlaceholder')}
                  className="field min-w-0 flex-1"
                />
                <button disabled={actionBusy} className="btn-outline min-h-[44px]">
                  {t('proposeCancel')}
                </button>
              </form>
            )}
          </section>
        )}

      {/* Post-Approval Tip (BIZ-06) */}
      {trade.state === 'completed' && trade.viewerRole === 'buyer' && (
        <section className="card space-y-3 p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Heart className="h-5 w-5 text-rose-600" /> {t('tipHeading')}
          </h2>
          {trade.tipAmount && trade.tipAmount > 0 ? (
            <p className="text-sm text-emerald-700">
              {t('tipSent', { amount: money(trade.tipAmount, trade.currency, locale) })}
            </p>
          ) : null}
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const minor = Math.round(Number(tipMajor) * 100);
              if (!Number.isFinite(minor) || minor < 100) return;
              void runAction(async () => {
                await call(`/api/bff/trades/${trade.id}/tip`, { body: { amount: minor } });
                toast.success(t('tipThanks'));
                router.refresh();
              });
            }}
          >
            <label htmlFor="tip-amount" className="sr-only">
              {t('tipLabel')}
            </label>
            <input
              id="tip-amount"
              type="number"
              min={1}
              step="1"
              value={tipMajor}
              onChange={(e) => setTipMajor(e.target.value)}
              className="field w-28"
            />
            <button disabled={actionBusy} className="btn-outline min-h-[44px]">
              {t('sendTip', { currency: trade.currency })}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
