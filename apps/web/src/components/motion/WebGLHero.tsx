'use client';

import { ArrowUpRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from '@/i18n/navigation';

export interface HeroGlassCard {
  slug: string;
  title: string;
  subtitle: string;
  href: string;
  image?: string | null;
}

const VERTEX_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAGMENT_SRC = `
precision mediump float;
varying vec2 vUv;
uniform float uTime;
uniform vec2 uMouse;
uniform float uScroll;

void main() {
  vec2 uv = vUv;
  vec2 p = uv - 0.5;
  float t = uTime * 0.45 + uScroll * 1.2;

  // Sweeping caustic ribbons for frosted-glass refraction behind the 3D card arc
  vec2 c1 = vec2(0.55 + 0.18 * sin(t), 0.45 + 0.14 * cos(t * 0.8)) + (uMouse - 0.5) * 0.22;
  vec2 c2 = vec2(0.32 + 0.14 * cos(t * 0.7), 0.62 + 0.16 * sin(t * 0.9)) - (uMouse - 0.5) * 0.14;

  float d1 = length(uv - c1);
  float d2 = length(uv - c2);

  float glow1 = exp(-d1 * d1 * 6.5);
  float glow2 = exp(-d2 * d2 * 9.0);
  float wave = 0.5 + 0.5 * sin(p.x * 7.0 + p.y * 5.0 - t * 1.8);

  vec3 violet = vec3(0.486, 0.227, 0.929);
  vec3 softIndigo = vec3(0.24, 0.18, 0.56);
  vec3 col = violet * glow1 * (0.48 + 0.14 * wave) + softIndigo * glow2 * 0.38;
  float alpha = clamp(glow1 * 0.68 + glow2 * 0.42, 0.0, 0.78);
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * WebGL 3D Fanned Frosted-Glass Option Cards Hero:
 * Displays Arcedia's real in-app option/category cards arranged in a sweeping 3D perspective arc
 * over a live WebGL violet refraction shader, with scroll-linked fan rotation, pointer tilt,
 * and magnetic lift + neighbor-parting micro-reactions on hover.
 */
export function WebGLHero({
  cards,
  label = 'Interactive 3D showcase',
}: {
  cards: HeroGlassCard[];
  label?: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, scrollSpread: 0 });
  const [reduced, setReduced] = useState(false);

  const visibleCards = cards.slice(0, 8);
  const total = visibleCards.length;

  useEffect(() => {
    const isReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setReduced(isReduced);

    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage) return;

    let mouseX = 0.5;
    let mouseY = 0.5;
    let scrollNorm = 0;

    const onPointerMove = (e: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      mouseX = (e.clientX - rect.left) / rect.width;
      mouseY = (e.clientY - rect.top) / rect.height;
      if (!isReduced) {
        setTilt((prev) => ({
          ...prev,
          rx: -(mouseY - 0.5) * 8,
          ry: (mouseX - 0.5) * 10,
        }));
      }
    };

    const onPointerLeave = () => {
      mouseX = 0.5;
      mouseY = 0.5;
      setHoveredIdx(null);
      setTilt((prev) => ({ ...prev, rx: 0, ry: 0 }));
    };

    let scrollRaf = 0;
    const onScroll = () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = 0;
        scrollNorm = Math.min(1, Math.max(0, window.scrollY / 520));
        if (!isReduced) {
          setTilt((prev) => ({ ...prev, scrollSpread: scrollNorm }));
        }
      });
    };

    stage.addEventListener('pointermove', onPointerMove, { passive: true });
    stage.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    // Live WebGL ambient refraction canvas behind the 3D glass card fan
    let glRaf = 0;
    let glCleanup: (() => void) | undefined;
    if (canvas) {
      const gl =
        canvas.getContext('webgl', {
          antialias: true,
          alpha: true,
          powerPreference: 'low-power',
        }) ?? (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
      if (gl) {
        const compile = (type: number, src: string) => {
          const sh = gl.createShader(type);
          if (!sh) return null;
          gl.shaderSource(sh, src);
          gl.compileShader(sh);
          if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            gl.deleteShader(sh);
            return null;
          }
          return sh;
        };
        const vs = compile(gl.VERTEX_SHADER, VERTEX_SRC);
        const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SRC);
        const prog = vs && fs ? gl.createProgram() : null;
        if (vs && fs && prog) {
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            gl.useProgram(prog);
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
              gl.STATIC_DRAW,
            );
            const loc = gl.getAttribLocation(prog, 'aPos');
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
            const uTime = gl.getUniformLocation(prog, 'uTime');
            const uMouse = gl.getUniformLocation(prog, 'uMouse');
            const uScroll = gl.getUniformLocation(prog, 'uScroll');
            gl.clearColor(0, 0, 0, 0);

            const resize = () => {
              const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
              const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
              const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
              if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
              }
              gl.viewport(0, 0, canvas.width, canvas.height);
            };
            resize();
            const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
            ro?.observe(canvas);

            let smX = 0.5;
            let smY = 0.5;
            const start = performance.now();
            const draw = (now: number) => {
              smX += (mouseX - smX) * 0.08;
              smY += (mouseY - smY) * 0.08;
              gl.clear(gl.COLOR_BUFFER_BIT);
              gl.uniform1f(uTime, isReduced ? 0 : (now - start) / 1000);
              gl.uniform2f(uMouse, smX, 1 - smY);
              gl.uniform1f(uScroll, scrollNorm);
              gl.drawArrays(gl.TRIANGLES, 0, 6);
              if (!isReduced) glRaf = window.requestAnimationFrame(draw);
            };
            glRaf = window.requestAnimationFrame(draw);
            glCleanup = () => {
              if (glRaf) window.cancelAnimationFrame(glRaf);
              ro?.disconnect();
              gl.deleteBuffer(buf);
              gl.deleteProgram(prog);
              gl.deleteShader(vs);
              gl.deleteShader(fs);
            };
          }
        }
      }
    }

    return () => {
      stage.removeEventListener('pointermove', onPointerMove);
      stage.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('scroll', onScroll);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      glCleanup?.();
    };
  }, []);

  return (
    <div
      ref={stageRef}
      aria-label={label}
      className="relative h-[340px] w-full overflow-hidden rounded-2xl sm:h-[400px] lg:h-[440px] lg:overflow-visible"
      style={{ perspective: '1350px' }}
    >
      {/* Live WebGL refraction light-field behind the glass card fan */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 h-[calc(100%+3rem)] w-[calc(100%+3rem)] opacity-90"
      />

      {/* Sweeping 3D curved deck of Arcedia's real frosted-glass option cards */}
      <div
        className="relative flex h-full w-full items-center justify-center transition-transform duration-300 ease-out"
        style={{
          transformStyle: 'preserve-3d',
          transform: reduced
            ? 'none'
            : `rotateX(${6 + tilt.rx}deg) rotateY(${-14 + tilt.ry - tilt.scrollSpread * 10}deg)`,
        }}
      >
        {visibleCards.map((card, i) => {
          const mid = (total - 1) / 2;
          const offset = i - mid; // e.g., -3.5 .. +3.5
          const isHovered = hoveredIdx === i;

          // Magnetic neighbor parting when a card is hovered
          let neighborPush = 0;
          if (hoveredIdx !== null && !isHovered) {
            const dist = i - hoveredIdx;
            neighborPush = Math.sign(dist) * Math.max(0, 26 - Math.abs(dist) * 5);
          }

          // Sweeping diagonal/radial 3D arc inspired by fanned glass card showcase
          const spreadFactor = 1 + tilt.scrollSpread * 0.14;
          const tx = offset * 34 * spreadFactor + neighborPush;
          const ty = Math.abs(offset) * Math.abs(offset) * 5.5 - 12 + offset * 7;
          const tz = -Math.abs(offset) * 26 + i * 8;
          const rotZ = offset * 7.5 + tilt.scrollSpread * offset * 2;
          const rotY = -22 + offset * 4.5;

          const cardTransform = isHovered
            ? `translate3d(${tx}px, ${ty - 26}px, ${tz + 90}px) rotateZ(${rotZ * 0.25}deg) rotateY(${rotY * 0.25}deg) scale(1.07)`
            : `translate3d(${tx}px, ${ty}px, ${tz}px) rotateZ(${rotZ}deg) rotateY(${rotY}deg)`;

          return (
            <Link
              key={card.slug}
              href={card.href}
              onMouseEnter={() => setHoveredIdx(i)}
              onFocus={() => setHoveredIdx(i)}
              onBlur={() => setHoveredIdx((cur) => (cur === i ? null : cur))}
              className={`group absolute block h-[220px] w-[158px] overflow-hidden rounded-2xl border backdrop-blur-xl transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] sm:h-[260px] sm:w-[184px] lg:h-[290px] lg:w-[204px] ${
                isHovered
                  ? 'border-accent-500/90 bg-white/[0.14] shadow-[0_28px_60px_-14px_rgba(124,58,237,0.62)]'
                  : 'border-white/22 bg-white/[0.07] shadow-[0_22px_45px_-16px_rgba(0,0,0,0.82)] hover:border-accent-500/75'
              } ${i < 1 || i > 6 ? 'hidden sm:block' : ''}`}
              style={{
                transform: cardTransform,
                zIndex: isHovered ? 40 : 10 + i,
                transformStyle: 'preserve-3d',
              }}
            >
              {/* Metallic-frosted top rim sheen */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-3 top-0 z-20 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent"
              />

              {/* Real Arcedia cover artwork inside the frosted glass card */}
              <div className="relative h-[66%] w-full overflow-hidden bg-night-soft">
                {card.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={card.image}
                    alt=""
                    loading={i >= 2 && i <= 5 ? 'eager' : 'lazy'}
                    className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-110"
                  />
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-accent-600/40 via-night-soft to-night" />
                )}
                {/* Subtle dark vignette into the frosted glass caption area */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-night/90 via-night/15 to-transparent"
                />
                {/* Interactive violet glass corner highlight */}
                <span
                  aria-hidden="true"
                  className={`absolute top-2.5 right-2.5 grid h-7 w-7 place-items-center rounded-full border border-white/25 bg-night/60 text-white backdrop-blur-md transition-all duration-200 ${
                    isHovered
                      ? 'scale-105 border-accent-500 bg-accent-600 text-white'
                      : 'opacity-75'
                  }`}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </div>

              {/* Frosted glass option card footer */}
              <div className="relative flex h-[34%] flex-col justify-between bg-night/65 p-3 backdrop-blur-md">
                <span className="line-clamp-1 font-display text-sm leading-tight text-white sm:text-base">
                  {card.title}
                </span>
                <span className="flex items-center justify-between text-xs text-stone-300">
                  <span className="truncate">{card.subtitle}</span>
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${
                      isHovered ? 'bg-accent-500' : 'bg-white/30'
                    }`}
                  />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
