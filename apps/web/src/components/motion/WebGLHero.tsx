'use client';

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
void main() {
  vec3 n = normalize(vNormal);
  vec3 keyLight = normalize(vec3(0.55, 0.75, 0.85));
  vec3 rimLight = normalize(vec3(-0.7, -0.25, 0.65));
  float diff = max(dot(n, keyLight), 0.0);
  float rim = pow(1.0 - max(dot(n, vec3(0.0, 0.0, 1.0)), 0.0), 2.4);
  float backRim = max(dot(n, rimLight), 0.0);
  vec3 violet = vec3(0.486, 0.227, 0.929);
  vec3 deepBase = vec3(0.09, 0.10, 0.17);
  float pulse = 0.88 + 0.12 * sin(uTime * 1.4 + vPos.y * 2.5);
  vec3 col = mix(deepBase, vColor, 0.45 + diff * 0.55);
  col += violet * (rim * 0.75 + backRim * 0.28) * pulse;
  col += vec3(0.92, 0.88, 1.0) * pow(diff, 14.0) * 0.42;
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

  // Faceted central icosahedron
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
    return [n[0] * 1.15, n[1] * 1.15, n[2] * 1.15];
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

  // Orbiting low-poly voxel satellites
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
    const radius = 1.85;
    const y = Math.sin(angle * 2) * 0.42;
    const col: [number, number, number] = i % 2 === 0 ? [0.58, 0.36, 0.96] : [0.22, 0.24, 0.36];
    addCube(Math.cos(angle) * radius, y, Math.sin(angle) * radius, 0.13, col);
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
  // R = Rx * Ry, translated by (0, 0, tz)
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
 * Interactive WebGL 3D Hero Sculpture:
 * Renders a faceted 3D crystal & orbiting voxel satellites in pure WebGL (zero heavy bundle),
 * reacting to pointer movement and scroll position, with graceful fallback when WebGL is absent.
 */
export function WebGLHero({ label = 'Interactive 3D showcase' }: { label?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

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

    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);

    let pointerX = 0;
    let pointerY = 0;
    let smoothX = 0;
    let smoothY = 0;
    let scrollTilt = 0;

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    const onPointerLeave = () => {
      pointerX = 0;
      pointerY = 0;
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
    canvas.addEventListener('pointermove', onPointerMove, { passive: true });
    canvas.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let raf = 0;
    const start = performance.now();
    const draw = (now: number) => {
      const elapsed = reduced ? 0 : (now - start) / 1000;
      smoothX += (pointerX - smoothX) * 0.08;
      smoothY += (pointerY - smoothY) * 0.08;

      const aspect = canvas.width / Math.max(1, canvas.height);
      const proj = perspective(Math.PI / 4, aspect, 0.1, 30);
      const rx = 0.35 + smoothY * 0.35 + scrollTilt * 0.45 + Math.sin(elapsed * 0.5) * 0.08;
      const ry = elapsed * 0.38 + smoothX * 0.55 + scrollTilt * 0.6;
      const { m, n } = modelMatrix(rx, ry, -5.2);
      const mvp = mulMat4(proj, m);

      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(uMvp, false, mvp);
      gl.uniformMatrix3fv(uNormalMat, false, n);
      gl.uniform1f(uTime, elapsed);
      gl.drawArrays(gl.TRIANGLES, 0, geo.count);

      if (!reduced) {
        raf = window.requestAnimationFrame(draw);
      }
    };

    raf = window.requestAnimationFrame(draw);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      ro?.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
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
      className="relative aspect-square w-full max-w-[440px] justify-self-center lg:justify-self-end"
      role="img"
      aria-label={label}
    >
      {/* Subtle single-accent ambient halo behind the 3D sculpture */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-6 rounded-full bg-accent-500/20 blur-3xl"
      />
      {fallback ? (
        <div className="relative grid h-full w-full place-items-center rounded-2xl border border-white/10 bg-night-soft/80">
          <div className="h-36 w-36 rotate-12 rounded-2xl border border-accent-500/60 bg-gradient-to-br from-accent-600/40 to-night shadow-2xl" />
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          className="relative h-full w-full cursor-grab active:cursor-grabbing"
        />
      )}
    </div>
  );
}
