'use client';

import { Box, Film, Image as ImageIcon, Music, Pause, Play, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { CoverImage } from '@/components/CoverImage';
import type { ProductPreviews } from '@/lib/types';

type MediaTab = 'images' | 'audio' | 'model3d' | 'video';

const WAVEFORM_BARS = [
  28, 45, 62, 38, 78, 92, 54, 68, 84, 42, 74, 96, 60, 50, 88, 72, 40, 66, 90, 52, 76, 44, 82, 58,
  36, 70, 86, 48, 64, 34,
];

/**
 * Rich media preview gallery (Sprint 6): supports image carousel, audio waveform player for
 * Music & Sound packs, interactive 3D orbit/wireframe inspection for 3D Models, and video previews.
 */
export function Gallery({
  images,
  title,
  previews,
}: {
  images: string[];
  title: string;
  previews?: ProductPreviews;
}) {
  const t = useTranslations('product');
  const [tab, setTab] = useState<MediaTab>('images');
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [wireframe, setWireframe] = useState(false);
  const [orbitDeg, setOrbitDeg] = useState(25);
  const audioRef = useRef<HTMLAudioElement>(null);

  const hasAudio = Boolean(previews?.audioUrl);
  const has3d = Boolean(previews?.model3dUrl);
  const hasVideo = Boolean(previews?.videoUrl);
  const hasRichMedia = hasAudio || has3d || hasVideo;

  const toggleAudio = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => undefined);
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  return (
    <div className="space-y-3">
      {hasRichMedia && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('previews.label')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'images'}
            onClick={() => setTab('images')}
            className={`btn-outline min-h-[38px] px-3 py-1.5 text-xs ${tab === 'images' ? 'border-accent-500 bg-accent-50 text-accent-700' : ''}`}
          >
            <ImageIcon className="h-3.5 w-3.5" /> {t('previews.images')}
          </button>
          {hasAudio && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'audio'}
              onClick={() => setTab('audio')}
              className={`btn-outline min-h-[38px] px-3 py-1.5 text-xs ${tab === 'audio' ? 'border-accent-500 bg-accent-50 text-accent-700' : ''}`}
            >
              <Music className="h-3.5 w-3.5" /> {t('previews.audio')}
            </button>
          )}
          {has3d && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'model3d'}
              onClick={() => setTab('model3d')}
              className={`btn-outline min-h-[38px] px-3 py-1.5 text-xs ${tab === 'model3d' ? 'border-accent-500 bg-accent-50 text-accent-700' : ''}`}
            >
              <Box className="h-3.5 w-3.5" /> {t('previews.model3d')}
            </button>
          )}
          {hasVideo && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'video'}
              onClick={() => setTab('video')}
              className={`btn-outline min-h-[38px] px-3 py-1.5 text-xs ${tab === 'video' ? 'border-accent-500 bg-accent-50 text-accent-700' : ''}`}
            >
              <Film className="h-3.5 w-3.5" /> {t('previews.video')}
            </button>
          )}
        </div>
      )}

      {tab === 'images' && (
        <>
          <div className="pixel-corners relative aspect-4/3 bg-stone-200 [--step:8px]">
            {images[active] && (
              <CoverImage
                src={images[active]}
                alt={title}
                priority
                sizes="(min-width: 1024px) 50vw, 100vw"
              />
            )}
          </div>
          {images.length > 1 && (
            <div className="flex gap-3 overflow-x-auto p-1">
              {images.map((src, i) => (
                <button
                  key={`${src}-${i}`}
                  type="button"
                  onClick={() => setActive(i)}
                  aria-label={`${title} ${i + 1}`}
                  aria-pressed={i === active}
                  className={`relative h-18 w-24 shrink-0 cursor-pointer overflow-hidden rounded border-3 ${i === active ? 'border-accent-500' : 'border-transparent opacity-70 hover:opacity-100'}`}
                >
                  <CoverImage src={src} alt="" sizes="96px" />
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'audio' && previews?.audioUrl && (
        <div className="pixel-corners flex aspect-4/3 flex-col justify-between bg-night p-6 text-white [--step:8px]">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-accent-100">
              <Music className="h-4 w-4" /> {t('previews.audioPlayer')}
            </span>
            <button
              type="button"
              onClick={toggleAudio}
              className="btn-primary min-h-[44px] px-4 py-2 text-sm"
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {playing ? t('previews.pause') : t('previews.play')}
            </button>
          </div>
          <div className="flex h-28 items-end gap-1" aria-hidden="true">
            {WAVEFORM_BARS.map((h, i) => {
              const filled = (i / WAVEFORM_BARS.length) * 100 <= progress;
              return (
                <span
                  key={i}
                  className={`flex-1 rounded-t transition-colors ${filled ? 'bg-accent-500' : 'bg-white/25'}`}
                  style={{ height: `${h}%` }}
                />
              );
            })}
          </div>
          <audio
            ref={audioRef}
            controls
            src={previews.audioUrl}
            className="w-full"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              setProgress(0);
            }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              if (el.duration > 0) setProgress((el.currentTime / el.duration) * 100);
            }}
          />
        </div>
      )}

      {tab === 'model3d' && previews?.model3dUrl && (
        <div className="pixel-corners flex aspect-4/3 flex-col justify-between bg-stone-900 p-6 text-white [--step:8px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-accent-100">
              <Box className="h-4 w-4" /> {t('previews.model3dViewer')}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setWireframe((w) => !w)}
                aria-pressed={wireframe}
                className="rounded-lg border border-white/25 px-3 py-1.5 text-xs hover:bg-white/10"
              >
                {t('previews.wireframe')}
              </button>
              <button
                type="button"
                onClick={() => setOrbitDeg(25)}
                className="rounded-lg border border-white/25 px-2.5 py-1.5 text-xs hover:bg-white/10"
                aria-label={t('previews.resetView')}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="grid flex-1 place-items-center">
            <div
              className={`grid h-36 w-36 place-items-center rounded-xl transition-transform ${
                wireframe
                  ? 'border-2 border-dashed border-accent-500 bg-transparent'
                  : 'border border-accent-500/60 bg-gradient-to-br from-accent-600/60 to-night shadow-2xl'
              }`}
              style={{ transform: `perspective(600px) rotateY(${orbitDeg}deg) rotateX(12deg)` }}
            >
              <Box className="h-14 w-14 text-white/90" />
            </div>
          </div>
          <div className="space-y-2">
            <label className="flex items-center gap-3 text-xs text-stone-300">
              <span>{t('previews.orbit')}</span>
              <input
                type="range"
                min={-180}
                max={180}
                value={orbitDeg}
                onChange={(e) => setOrbitDeg(Number(e.target.value))}
                className="flex-1 accent-accent-500"
              />
              <span className="w-10 text-right font-mono">{orbitDeg}°</span>
            </label>
            <p className="truncate font-mono text-xs text-stone-400">{previews.model3dUrl}</p>
          </div>
        </div>
      )}

      {tab === 'video' && previews?.videoUrl && (
        <div className="pixel-corners relative aspect-4/3 overflow-hidden bg-black [--step:8px]">
          <video
            controls
            playsInline
            src={previews.videoUrl}
            poster={images[0]}
            className="h-full w-full object-contain"
          />
        </div>
      )}
    </div>
  );
}
