'use client';

import { useState } from 'react';
import { CoverImage } from '@/components/CoverImage';

export function Gallery({ images, title }: { images: string[]; title: string }) {
  const [active, setActive] = useState(0);
  return (
    <div className="space-y-3">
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
    </div>
  );
}
