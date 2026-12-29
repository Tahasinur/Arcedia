'use client';

import type { ElementType } from 'react';

interface StaggerTextProps {
  text: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  className?: string;
  /** Delay between letters in milliseconds. */
  stepMs?: number;
  /** Initial delay before first letter appears. */
  baseDelayMs?: number;
}

/**
 * Staggered letter-by-letter reveal for display headlines.
 * Preserves full plain text for screen readers and tests via `sr-only` while animating
 * individual characters without breaking words across lines.
 */
export function StaggerText({
  text,
  as = 'h1',
  className = '',
  stepMs = 20,
  baseDelayMs = 40,
}: StaggerTextProps) {
  const Tag: ElementType = as;
  const words = text.split(' ');
  let charIndex = 0;

  return (
    <Tag className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((word, wIdx) => {
          const letters = Array.from(word);
          return (
            <span key={`${word}-${wIdx}`} className="inline-block whitespace-nowrap">
              {letters.map((ch, lIdx) => {
                const idx = charIndex++;
                const delay = Math.min(baseDelayMs + idx * stepMs, 950);
                return (
                  <span
                    key={`${wIdx}-${lIdx}`}
                    className="stagger-char"
                    style={{ animationDelay: `${delay}ms` }}
                  >
                    {ch}
                  </span>
                );
              })}
              {wIdx < words.length - 1 ? '\u00A0' : null}
            </span>
          );
        })}
      </span>
    </Tag>
  );
}
