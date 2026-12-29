'use client';

import { Lock, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const VERTEX_SRC = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
uniform mat4 uMvp;
uniform mat3 uNormalMat;
varying vec3 vNormal;
varying vec3 vColor;
varying vec3 vPos;
void main() {
  vec4 p = uMvp * vec4(aPos, 1.0);
  gl_Position = p;
  vNormal = normalize(uNormalMat * aNormal);
  vColor = aColor;
  vPos = aPos;
}
`;

const FRAGMENT_SRC = `
precision mediump float;
varying vec3 vNormal;
varying vec3 vColor;
varying vec3 vPos;
uniform float uTime;
uniform float uBoost;
void main() {
  vec3 n = normalize(vNormal);
  vec3 keyLight = normalize(vec3(0.55, 0.75, 0.85));
  vec3 rimLight = normalize(vec3(-0.7, -0.25, 0.65));
  float diff = max(dot(n, keyLight), 0.0);
  float rim = pow(1.0 - max(dot(n, vec3(0.0, 0.0, 1.0)), 0.0), 2.2);
  float backRim = max(dot(n, rimLight), 0.0);
  vec3 violet = vec3(0.486, 0.227, 0.929);
  vec3 deepBase = vec3(0.10, 0.11, 0.19);
  float pulse = 0.88 + 0.12 * sin(uTime * 1.4 + vPos.y * 2.5) + uBoost * 0.35;
  vec3 col = mix(deepBase, vColor, 0.45 + diff * 0.55);
  col += violet * (rim * 0.82 + backRim * 0.3) * pulse;
  col += vec3(0.94, 0.91, 1.0) * pow(diff, 12.0) * (0.45 + uBoost * 0.3);
  gl_FragColor = vec4(col, 1.0);
}
`;

function normalize(v: [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross(a: number[], b: number[]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function sub(a: number[], b: number[]): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** Builds a faceted icosahedron + orbiting low-poly voxel cubes (game-asset aesthetic). */
function buildSceneGeometry() {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: [number, number, number],
  ) => {
    const n = normalize(cross(sub(b, a), sub(c, a)));
    for (const v of [a, b, c]) {
      positions.push(v[0], v[1], v[2]);
      normals.push(n[0], n[1], n[2]);
      colors.push(col[0], col[1], col[2]);
    }
  };

  const t = (1 + Math.sqrt(5)) / 2;
  const rawVerts: [number, number, number][] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ].map((v) => {
    const n = normalize(v as [number, number, number]);
    return [n[0] * 1.12, n[1] * 1.12, n[2] * 1.12];
  });

  const faces: [number, number, number][] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];

  faces.forEach(([ia, ib, ic], idx) => {
    const tint = idx % 3 === 0 ? 0.14 : idx % 3 === 1 ? 0.06 : 0;
    pushTri(rawVerts[ia], rawVerts[ib], rawVerts[ic], [
      0.32 + tint,
      0.22 + tint * 0.6,
      0.66 + tint,
    ]);
  });

  const addCube = (
    cx: number,
    cy: number,
    cz: number,
    s: number,
    col: [number, number, number],
  ) => {
    const p: [number, number, number][] = [
      [cx - s, cy - s, cz + s],
      [cx + s, cy - s, cz + s],
      [cx + s, cy + s, cz + s],
      [cx - s, cy + s, cz + s],
      [cx - s, cy - s, cz - s],
      [cx + s, cy - s, cz - s],
      [cx + s, cy + s, cz - s],
      [cx - s, cy + s, cz - s],
    ];
    const quads: [number, number, number, number][] = [
      [0, 1, 2, 3],
      [1, 5, 6, 2],
      [5, 4, 7, 6],
      [4, 0, 3, 7],
      [3, 2, 6, 7],
      [4, 5, 1, 0],
    ];
    for (const [q0, q1, q2, q3] of quads) {
      pushTri(p[q0], p[q1], p[q2], col);
      pushTri(p[q0], p[q2], p[q3], col);
    }
  };

  const satellites = 8;
  for (let i = 0; i < satellites; i++) {
    const angle = (i / satellites) * Math.PI * 2;
    const radius = 1.8;
    const y = Math.sin(angle * 2) * 0.4;
    const col: [number, number, number] = i % 2 === 0 ? [0.58, 0.36, 0.96] : [0.22, 0.24, 0.36];
    addCube(Math.cos(angle) * radius, y, Math.sin(angle) * radius, 0.125, col);
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    count: positions.length / 3,
  };
}

function perspective(fov: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fov / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * nf,
    -1,
    0,
    0,
    2 * far * near * nf,
    0,
  ]);
}

function mulMat4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function modelMatrix(rx: number, ry: number, tz: number): { m: Float32Array; n: Float32Array } {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const m = new Float32Array([
    cy,
    sx * sy,
    -cx * sy,
    0,
    0,
    cx,
    sx,
    0,
    sy,
    -sx * cy,
    cx * cy,
    0,
    0,
    0,
    tz,
    1,
  ]);
  const n = new Float32Array([cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy]);
  return { m, n };
}

/**
 * Interactive WebGL 3D Glass Card Hero:
 * Combines a real-time WebGL 3D crystal/voxel sculpture inside a layered 3D frosted glass card
 * with cursor-tracking specular sheen, perspective tilt, scroll-linked rotation, and click/hover
 * micro-reactions.
 */
export function WebGLHero({ label = 'Interactive 3D showcase' }: { label?: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const impulseRef = useRef(0);
  const [fallback, setFallback] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, mx: 50, my: 50, hovered: false });
  const [pulsing, setPulsing] = useState(false);

  const triggerPulse = () => {
    impulseRef.current = Math.min(impulseRef.current + 1.4, 2.8);
    setPulsing(true);
    window.setTimeout(() => setPulsing(false), 380);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const gl =
      canvas.getContext('webgl', { antialias: true, alpha: true, powerPreference: 'low-power' }) ??
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) {
      setFallback(true);
      return;
    }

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
    if (!vs || !fs || !prog) {
      setFallback(true);
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setFallback(true);
      return;
    }

    const geo = buildSceneGeometry();
    const makeBuf = (data: Float32Array, attr: string) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, attr);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
      return buf;
    };

    gl.useProgram(prog);
    const bPos = makeBuf(geo.positions, 'aPos');
    const bNor = makeBuf(geo.normals, 'aNormal');
    const bCol = makeBuf(geo.colors, 'aColor');
    const uMvp = gl.getUniformLocation(prog, 'uMvp');
    const uNormalMat = gl.getUniformLocation(prog, 'uNormalMat');
    const uTime = gl.getUniformLocation(prog, 'uTime');
    const uBoost = gl.getUniformLocation(prog, 'uBoost');

    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);

    let pointerX = 0;
    let pointerY = 0;
    let smoothX = 0;
    let smoothY = 0;
    let spinExtra = 0;
    let scrollTilt = 0;

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const onPointerMove = (e: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      pointerX = (nx - 0.5) * 2;
      pointerY = (ny - 0.5) * 2;
      if (!reduced) {
        setTilt({
          rx: -pointerY * 7,
          ry: pointerX * 8,
          mx: nx * 100,
          my: ny * 100,
          hovered: true,
        });
      }
    };
    const onPointerLeave = () => {
      pointerX = 0;
      pointerY = 0;
      setTilt({ rx: 0, ry: 0, mx: 50, my: 50, hovered: false });
    };
    const onScroll = () => {
      scrollTilt = Math.min(1.4, window.scrollY / 420);
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
    stage.addEventListener('pointermove', onPointerMove, { passive: true });
    stage.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    let raf = 0;
    const start = performance.now();
    const draw = (now: number) => {
      const elapsed = reduced ? 0 : (now - start) / 1000;
      smoothX += (pointerX - smoothX) * 0.08;
      smoothY += (pointerY - smoothY) * 0.08;
      impulseRef.current *= 0.94;
      spinExtra += impulseRef.current * 0.055;

      const aspect = canvas.width / Math.max(1, canvas.height);
      const proj = perspective(Math.PI / 4, aspect, 0.1, 30);
      const rx = 0.35 + smoothY * 0.35 + scrollTilt * 0.45 + Math.sin(elapsed * 0.5) * 0.08;
      const ry = elapsed * 0.38 + spinExtra + smoothX * 0.55 + scrollTilt * 0.6;
      const { m, n } = modelMatrix(rx, ry, -5.2);
      const mvp = mulMat4(proj, m);

      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(uMvp, false, mvp);
      gl.uniformMatrix3fv(uNormalMat, false, n);
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uBoost, Math.min(1, impulseRef.current));
      gl.drawArrays(gl.TRIANGLES, 0, geo.count);

      if (!reduced) {
        raf = window.requestAnimationFrame(draw);
      }
    };

    raf = window.requestAnimationFrame(draw);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      ro?.disconnect();
      stage.removeEventListener('pointermove', onPointerMove);
      stage.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('scroll', onScroll);
      gl.deleteBuffer(bPos);
      gl.deleteBuffer(bNor);
      gl.deleteBuffer(bCol);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return (
    <div
      ref={stageRef}
      className="relative mx-auto aspect-square w-full max-w-[440px] lg:ml-auto lg:mr-0"
      style={{ perspective: '1000px' }}
    >
      {/* Subtle single-accent ambient glow behind glass stack */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-6 rounded-full bg-accent-500/20 blur-3xl transition-opacity duration-500 ${
          tilt.hovered || pulsing ? 'opacity-100' : 'opacity-70'
        }`}
      />

      {/* Back depth glass card (layered 3D parallax plane) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-4 rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur-md transition-transform duration-300 ease-out"
        style={{
          transform: `rotateX(${tilt.rx * 0.6}deg) rotateY(${tilt.ry * 0.6}deg) translate3d(${-tilt.ry * 0.6}px, ${tilt.rx * 0.6}px, -20px)`,
        }}
      />

      {/* Primary interactive frosted glass card housing the live WebGL 3D scene */}
      <div
        role="button"
        tabIndex={0}
        aria-label={label}
        onClick={triggerPulse}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            triggerPulse();
          }
        }}
        className={`group relative h-full w-full cursor-pointer overflow-hidden rounded-2xl border bg-white/[0.06] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.75)] backdrop-blur-xl transition-all duration-300 ease-out focus-visible:outline-2 focus-visible:outline-accent-500 ${
          pulsing
            ? 'scale-[0.985] border-accent-500/70'
            : 'border-white/15 hover:border-accent-500/45'
        }`}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          transformStyle: 'preserve-3d',
        }}
      >
        {/* Cursor-tracking glass specular highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: tilt.hovered ? 1 : 0.45,
            background: `radial-gradient(280px circle at ${tilt.mx}% ${tilt.my}%, rgba(124, 58, 237, 0.24), rgba(255, 255, 255, 0.05) 38%, transparent 70%)`,
          }}
        />

        {/* Top hairline glass reflection */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/35 to-transparent"
        />

        {/* Live WebGL 3D canvas */}
        {fallback ? (
          <div className="relative grid h-full w-full place-items-center">
            <div className="h-36 w-36 rotate-12 rounded-2xl border border-accent-500/60 bg-gradient-to-br from-accent-600/40 to-night shadow-2xl" />
          </div>
        ) : (
          <canvas ref={canvasRef} className="relative h-full w-full" />
        )}

        {/* Floating frosted glass micro-reaction chip (top-left) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-4 left-4 flex items-center gap-2 rounded-xl border border-white/15 bg-night/65 px-3 py-2 text-xs font-medium text-stone-200 shadow-lg backdrop-blur-md transition-transform duration-300 ease-out group-hover:-translate-y-0.5 group-hover:border-accent-500/50"
          style={{
            transform: `translate3d(${tilt.ry * 0.9}px, ${-tilt.rx * 0.9}px, 0)`,
          }}
        >
          <Lock className="h-3.5 w-3.5 text-accent-500" />
          <span>SafeTrade Escrow</span>
        </div>

        {/* Floating frosted glass micro-reaction chip (bottom-right) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-4 bottom-4 flex items-center gap-2 rounded-xl border border-white/15 bg-night/65 px-3 py-2 text-xs font-medium text-stone-200 shadow-lg backdrop-blur-md transition-all duration-300 ease-out group-hover:translate-y-0.5 group-hover:border-accent-500/50"
          style={{
            transform: `translate3d(${-tilt.ry * 0.9}px, ${tilt.rx * 0.9}px, 0)`,
          }}
        >
          <Sparkles
            className={`h-3.5 w-3.5 text-accent-500 transition-transform duration-300 ${
              pulsing ? 'rotate-45 scale-125' : 'group-hover:rotate-12'
            }`}
          />
          <span>WebGL 3D · Interactive</span>
        </div>
      </div>
    </div>
  );
}
