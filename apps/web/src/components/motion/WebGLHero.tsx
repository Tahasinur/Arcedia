'use client';

import { ArrowUpRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { useRouter } from '@/i18n/navigation';

export interface HeroGlassCard {
  slug: string;
  title: string;
  subtitle: string;
  href: string;
  image?: string | null;
}

const CARD_W = 1.95;
const CARD_H = 2.75;
const CARD_RADIUS = 0.18;
const CARD_DEPTH = 0.055;

/* -------------------- GLSL 1: Living Silk-Nebula Fluid Backdrop -------------------- */
const BACKDROP_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.999, 1.0);
}
`;

const BACKDROP_FRAG = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform vec2 uMouse;
uniform float uScroll;
uniform float uAspect;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.05;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  float t = uTime * 0.18 + uScroll * 0.6;

  // Flowing domain-warped silk aurora waves
  vec2 q = vec2(fbm(p * 1.4 + vec2(t, -t * 0.5)), fbm(p * 1.4 + vec2(-t * 0.6, t * 0.8)));
  float f = fbm(p * 1.8 + q * 1.4 + vec2(t * 0.35, 0.0));

  // Mouse-reactive volumetric studio spotlight centered toward the right 3D card deck
  vec2 focus = vec2(uAspect > 1.25 ? 0.72 : 0.5, 0.52) + (uMouse - 0.5) * 0.14;
  vec2 dp = (uv - focus) * vec2(uAspect, 1.0);
  float spotlight = exp(-dot(dp, dp) * 2.6);

  vec3 obsidian = vec3(0.031, 0.035, 0.062);
  vec3 deepIndigo = vec3(0.095, 0.078, 0.215);
  vec3 violet = vec3(0.486, 0.227, 0.929);
  vec3 paleRim = vec3(0.76, 0.68, 1.0);

  vec3 col = mix(obsidian, deepIndigo, smoothstep(0.25, 0.85, f) * 0.85);
  col += violet * spotlight * (0.28 + 0.22 * f);
  col += paleRim * pow(spotlight, 3.0) * f * 0.14;

  // Subtle architectural radial vignette + ultra-fine film grain
  float vig = smoothstep(1.35, 0.25, length(p * vec2(0.85, 1.05)));
  col *= mix(0.65, 1.0, vig);
  float grain = (hash(uv * 900.0 + fract(uTime)) - 0.5) * 0.016;
  gl_FragColor = vec4(col + grain, 1.0);
}
`;

/* -------------------- GLSL 2: Architectural Perspective Floor Grid -------------------- */
const FLOOR_VERT = `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FLOOR_FRAG = `
precision mediump float;
varying vec3 vWorldPos;
uniform float uTime;
uniform vec2 uCenter;

void main() {
  vec2 coord = vWorldPos.xz * 0.9;
  vec2 grid = abs(fract(coord - 0.5) - 0.5) / fwidth(coord);
  float line = 1.0 - min(min(grid.x, grid.y), 1.0);

  float dist = length(vWorldPos.xz - uCenter);
  float fade = exp(-dist * dist * 0.045);
  float pool = exp(-dist * dist * 0.14);

  vec3 violet = vec3(0.486, 0.227, 0.929);
  vec3 col = mix(vec3(0.32, 0.34, 0.52), violet, 0.55) * line * 0.32;
  col += violet * pool * (0.16 + 0.03 * sin(uTime * 1.4));

  float alpha = clamp((line * 0.35 + pool * 0.22) * fade, 0.0, 0.55);
  gl_FragColor = vec4(col, alpha);
}
`;

/* -------------------- GLSL 3: Optical Glass Card Shader (Fresnel + Chromatic Aberration) -------------------- */
const GLASS_CARD_VERT = `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vNormalView = normalize(normalMatrix * normal);
  vViewPos = -mvPos.xyz;
  gl_Position = projectionMatrix * mvPos;
}
`;

const GLASS_CARD_FRAG = `
precision highp float;
uniform sampler2D uMap;
uniform float uTime;
uniform float uHover;
uniform float uFocus; // 0 = far back of orbit, 1 = front spotlight
uniform float uSeed;

varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;

void main() {
  vec3 N = normalize(vNormalView);
  vec3 V = normalize(vViewPos);
  float ndv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndv, 2.6);

  // Subtle edge-weighted optical chromatic aberration (intensifies smoothly on hover)
  vec2 fromCenter = vUv - 0.5;
  float edgeMask = smoothstep(0.18, 0.65, length(fromCenter));
  float ca = (0.0022 + uHover * 0.0045) * edgeMask;
  vec2 caDir = normalize(fromCenter + vec2(0.0001));

  float r = texture2D(uMap, clamp(vUv + caDir * ca, 0.002, 0.998)).r;
  float g = texture2D(uMap, vUv).g;
  float b = texture2D(uMap, clamp(vUv - caDir * ca, 0.002, 0.998)).b;
  vec3 art = vec3(r, g, b);

  // Animated diagonal liquid-glass specular sheen sweep across card surface
  float diag = vUv.x * 0.85 + vUv.y * 0.55;
  float sweepPos = fract(uTime * 0.16 + uSeed);
  float sweep = exp(-pow((diag - sweepPos * 1.9 + 0.25) * 6.5, 2.0));
  float sheenStrength = (0.14 + uHover * 0.24) * (0.35 + 0.65 * uFocus);

  // Razor-crisp 1px optical inner glass border
  vec2 border = min(vUv, 1.0 - vUv);
  float rimLine = 1.0 - smoothstep(0.004, 0.015, min(border.x, border.y));

  vec3 violet = vec3(0.55, 0.34, 0.98);
  vec3 ice = vec3(0.88, 0.91, 1.0);

  // Atmospheric depth shading: rear orbit cards recede gracefully into smoky obsidian
  float clarity = mix(0.42, 1.0, uFocus);
  vec3 col = mix(vec3(0.05, 0.055, 0.10), art, clarity);

  // Add liquid specular sweep + optical Fresnel + crisp violet/ice glass rim
  col += mix(ice, violet, 0.45) * sweep * sheenStrength;
  col += mix(ice, violet, 0.55 + uHover * 0.35) * fresnel * (0.28 + uHover * 0.45);
  col += mix(ice, violet, 0.35 + uHover * 0.65) * rimLine * (0.26 + uHover * 0.55);

  gl_FragColor = vec4(col, 0.96);
}
`;

/* -------------------- GLSL 4: Soft Circular Bokeh Light Motes -------------------- */
const BOKEH_VERT = `
attribute float aScale;
varying float vAlpha;
uniform float uTime;
void main() {
  vec3 p = position;
  p.y += sin(uTime * 0.45 + p.x * 0.9) * 0.25;
  vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = aScale * (220.0 / max(1.0, -mvPos.z));
  vAlpha = clamp(1.0 - (-mvPos.z / 18.0), 0.15, 0.75);
  gl_Position = projectionMatrix * mvPos;
}
`;

const BOKEH_FRAG = `
precision mediump float;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float glow = exp(-d * d * 14.0);
  vec3 col = mix(vec3(0.54, 0.36, 0.98), vec3(0.92, 0.9, 1.0), glow);
  gl_FragColor = vec4(col, glow * vAlpha * 0.65);
}
`;

function roundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const x = -w / 2;
  const y = -h / 2;
  const s = new THREE.Shape();
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function roundedFaceGeometry(w: number, h: number, r: number): THREE.ShapeGeometry {
  const geo = new THREE.ShapeGeometry(roundedRectShape(w, h, r), 14);
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) + w / 2) / w;
    uv[i * 2 + 1] = (pos.getY(i) + h / 2) / h;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** Paints crisp 2x HiDPI glass card artwork & refined smoked-glass UI onto a CanvasTexture. */
function paintCardCanvas(
  canvas: HTMLCanvasElement,
  card: HeroGlassCard,
  index: number,
  img?: HTMLImageElement | null,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Deep architectural smoked obsidian base
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#121424');
  bg.addColorStop(1, '#080912');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Full-bleed cover artwork filling top 76% of the glass card
  const artH = Math.round(H * 0.78);
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.max(W / img.naturalWidth, artH / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = (W - dw) / 2;
    const dy = (artH - dh) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, artH);
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  } else {
    const g = ctx.createLinearGradient(0, 0, W, artH);
    g.addColorStop(0, index % 2 === 0 ? '#2e1664' : '#171c36');
    g.addColorStop(1, '#090b14');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, artH);
  }

  // Deep cinematic glass gradient melting artwork seamlessly into lower smoked glass panel
  const fade = ctx.createLinearGradient(0, H * 0.36, 0, H);
  fade.addColorStop(0, 'rgba(8, 9, 18, 0)');
  fade.addColorStop(0.52, 'rgba(8, 9, 18, 0.72)');
  fade.addColorStop(0.75, 'rgba(8, 9, 18, 0.94)');
  fade.addColorStop(1, 'rgba(6, 7, 14, 0.98)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, H * 0.36, W, H * 0.64);

  // Top frosted index pill ("01".."08")
  ctx.fillStyle = 'rgba(8, 9, 18, 0.62)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(28, 28, 72, 36, 18);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e4e7f5';
  ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(String(index + 1).padStart(2, '0'), 51, 52);

  // Subtle top-right frosted arrow disc
  const cx = W - 48;
  const cy = 46;
  ctx.fillStyle = 'rgba(124, 58, 237, 0.85)';
  ctx.beginPath();
  ctx.arc(cx, cy, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 6, cy + 6);
  ctx.lineTo(cx + 6, cy - 6);
  ctx.moveTo(cx - 1, cy - 6);
  ctx.lineTo(cx + 6, cy - 6);
  ctx.lineTo(cx + 6, cy + 1);
  ctx.stroke();

  // Thin luminous glass divider line
  const footerY = Math.round(H * 0.72);
  const div = ctx.createLinearGradient(28, footerY, W - 28, footerY);
  div.addColorStop(0, 'rgba(255, 255, 255, 0)');
  div.addColorStop(0.5, 'rgba(255, 255, 255, 0.26)');
  div.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.strokeStyle = div;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(28, footerY);
  ctx.lineTo(W - 28, footerY);
  ctx.stroke();

  // Crisp Category Title
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 36px system-ui, -apple-system, Segoe UI, sans-serif';
  let title = card.title;
  while (title.length > 4 && ctx.measureText(title).width > W - 56) {
    title = `${title.slice(0, -2)}…`;
  }
  ctx.fillText(title, 28, footerY + 60);

  // Subtitle + single Arcedia Violet indicator dot
  ctx.fillStyle = '#8b5cf6';
  ctx.beginPath();
  ctx.arc(36, footerY + 104, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#a8aec8';
  ctx.font = '500 22px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(card.subtitle, 54, footerY + 111);
}

/** Generates a procedural high-contrast studio reflection environment for dark smoked crystal rims. */
function createStudioEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x05060c);

  const addStrip = (
    w: number,
    h: number,
    color: number,
    pos: [number, number, number],
    look: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    mesh.position.set(...pos);
    mesh.lookAt(...look);
    envScene.add(mesh);
  };

  addStrip(18, 2.5, 0xffffff, [0, 10, 4], [0, 0, 0]);
  addStrip(4, 14, 0xd8e0ff, [12, 1, 6], [0, 0, 0]);
  addStrip(6, 14, 0x8b5cf6, [-10, 2, 4], [0, 0, 0]);
  addStrip(14, 3, 0x4c1d95, [0, -9, 3], [0, 0, 0]);

  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  return rt.texture;
}

interface CardRig {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  rimMat: THREE.MeshPhysicalMaterial;
  faceShader: THREE.ShaderMaterial;
  card: HeroGlassCard;
  hoverAmt: number;
}

/**
 * Awwwards-grade Three.js WebGL 3D Glass Hero:
 * - Living GLSL silk-nebula fluid background + fading perspective architectural floor grid
 * - Closed 3D elliptical orbital deck of real extruded smoked-crystal glass cards with custom GLSL
 *   Fresnel rim glow, edge chromatic aberration, and animated diagonal studio light sweep
 * - Continuous seamless one-direction 3D loop (no pop-in, no Z-clipping, no grab hand cursor)
 * - 3D raycast hover pull-forward & slow-down micro-reactions, scroll-linked 3D orbital tilt,
 *   soft GLSL bokeh particles, and IntersectionObserver GPU pause when off-screen.
 */
export function WebGLHero({
  cards,
  label = 'Interactive 3D glass card showcase',
  interactiveHint = 'Hover or click any 3D glass card',
  exploreLabel = 'Explore',
}: {
  cards: HeroGlassCard[];
  label?: string;
  interactiveHint?: string;
  exploreLabel?: string;
}) {
  const router = useRouter();
  const hostRef = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);
  const [activeCard, setActiveCard] = useState<HeroGlassCard | null>(null);

  const visibleCards = cards.slice(0, 8);
  const cardsKey = visibleCards.map((c) => `${c.slug}:${c.image ?? ''}`).join('|');

  useEffect(() => {
    const host = hostRef.current;
    if (!host || visibleCards.length === 0) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallback(true);
      return;
    }

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.className = 'block h-full w-full touch-pan-y select-none';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const envMap = createStudioEnv(renderer);
    scene.environment = envMap;

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 80);

    /* 1. Living GLSL Silk-Nebula Backdrop */
    const backdropMat = new THREE.ShaderMaterial({
      vertexShader: BACKDROP_VERT,
      fragmentShader: BACKDROP_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uMouse: { value: new THREE.Vector2(0.5, 0.5) },
        uScroll: { value: 0 },
        uAspect: { value: 1.8 },
      },
      depthWrite: false,
      depthTest: false,
    });
    const backdropGeo = new THREE.PlaneGeometry(2, 2);
    const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
    backdropMesh.frustumCulled = false;
    backdropMesh.renderOrder = -10;
    scene.add(backdropMesh);

    /* 2. Architectural Studio Perspective Floor Grid */
    const floorGeo = new THREE.PlaneGeometry(36, 36);
    const floorMat = new THREE.ShaderMaterial({
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector2(1.9, 0) },
      },
      transparent: true,
      depthWrite: false,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -2.25;
    scene.add(floorMesh);

    /* 3. Studio Lighting (quiet monochrome key + single Arcedia Violet moving point light) */
    scene.add(new THREE.AmbientLight(0xd8e0ff, 0.35));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
    keyLight.position.set(5, 8, 9);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8b5cf6, 2.6);
    rimLight.position.set(-8, 3, -4);
    scene.add(rimLight);

    const cursorLight = new THREE.PointLight(0x7c3aed, 7.0, 18, 1.5);
    cursorLight.position.set(2.2, 1.4, 5.2);
    scene.add(cursorLight);

    /* 4. Real 3D Smoked Crystal-Glass Card Deck (Closed Elliptical 3D Orbit) */
    const deckGroup = new THREE.Group();
    scene.add(deckGroup);

    const bezelGeo = new THREE.ExtrudeGeometry(roundedRectShape(CARD_W, CARD_H, CARD_RADIUS), {
      depth: CARD_DEPTH,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.02,
      bevelSegments: 4,
      curveSegments: 16,
    });
    bezelGeo.center();

    const faceGeo = roundedFaceGeometry(CARD_W - 0.04, CARD_H - 0.04, CARD_RADIUS - 0.02);
    const backMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b0d18,
      roughness: 0.14,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.6,
    });

    const disposables: Array<() => void> = [];
    const rigs: CardRig[] = [];
    const total = visibleCards.length;
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    visibleCards.forEach((card, i) => {
      const group = new THREE.Group();

      // Razor-thin dark smoked crystal bezel (catches sharp white + violet studio edge highlights)
      const rimMat = new THREE.MeshPhysicalMaterial({
        color: 0x16192b,
        emissive: 0x5b21b6,
        emissiveIntensity: 0.16,
        metalness: 0.48,
        roughness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        ior: 1.52,
        reflectivity: 1.0,
        envMapIntensity: 2.6,
      });
      group.add(new THREE.Mesh(bezelGeo, rimMat));

      // HiDPI Artwork + Smoked Glass UI texture
      const texCanvas = document.createElement('canvas');
      texCanvas.width = 512;
      texCanvas.height = 720;
      paintCardCanvas(texCanvas, card, i, null);
      const texture = new THREE.CanvasTexture(texCanvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = maxAniso;
      texture.needsUpdate = true;

      if (card.image) {
        const img = new window.Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          paintCardCanvas(texCanvas, card, i, img);
          texture.needsUpdate = true;
        };
        img.src = card.image;
      }

      // Custom GLSL Optical Glass Front Face (Fresnel + Chromatic Aberration + Light Sweep)
      const faceShader = new THREE.ShaderMaterial({
        vertexShader: GLASS_CARD_VERT,
        fragmentShader: GLASS_CARD_FRAG,
        uniforms: {
          uMap: { value: texture },
          uTime: { value: 0 },
          uHover: { value: 0 },
          uFocus: { value: 1 },
          uSeed: { value: i / Math.max(1, total) },
        },
        transparent: true,
      });
      const frontMesh = new THREE.Mesh(faceGeo, faceShader);
      frontMesh.position.z = CARD_DEPTH / 2 + 0.025;
      frontMesh.userData = { cardIndex: i };
      group.add(frontMesh);

      // Sleek dark obsidian mirror back plate (visible when card sweeps along back of 3D orbit)
      const backMesh = new THREE.Mesh(faceGeo, backMat);
      backMesh.position.z = -(CARD_DEPTH / 2 + 0.025);
      backMesh.rotation.y = Math.PI;
      group.add(backMesh);

      deckGroup.add(group);
      rigs.push({ group, hitMesh: frontMesh, rimMat, faceShader, card, hoverAmt: 0 });

      disposables.push(() => {
        texture.dispose();
        faceShader.dispose();
        rimMat.dispose();
      });
    });

    /* 5. Soft Circular GLSL Bokeh Light Motes */
    const moteCount = 54;
    const mPos = new Float32Array(moteCount * 3);
    const mScale = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      mPos[i * 3] = (Math.random() - 0.5) * 16;
      mPos[i * 3 + 1] = (Math.random() - 0.5) * 7.5;
      mPos[i * 3 + 2] = -5 + Math.random() * 8;
      mScale[i] = 0.4 + Math.random() * 0.9;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    moteGeo.setAttribute('aScale', new THREE.BufferAttribute(mScale, 1));
    const moteMat = new THREE.ShaderMaterial({
      vertexShader: BOKEH_VERT,
      fragmentShader: BOKEH_FRAG,
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    /* Responsive Camera & Framing */
    let isDesktop = true;
    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      isDesktop = w >= 900;
      const aspect = w / h;
      camera.aspect = aspect;
      backdropMat.uniforms.uAspect.value = aspect;
      floorMat.uniforms.uCenter.value.set(isDesktop ? 3.25 : 0, 0);
      camera.position.set(isDesktop ? -0.85 : 0, isDesktop ? 0.55 : 0.45, isDesktop ? 11.1 : 10.2);
      camera.lookAt(isDesktop ? 0.85 : 0, -0.08, 0);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(host);

    /* Clean Raycast Hover & Click (NO grab hand cursor) */
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2(99, 99);
    const hitMeshes = rigs.map((r) => r.hitMesh);

    let hoveredIndex = -1;
    let pointerX = 0.5;
    let pointerY = 0.5;
    let scrollNorm = 0;
    let inView = true;

    const updateHovered = () => {
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      const next = hits.length > 0 ? ((hits[0].object.userData.cardIndex as number) ?? -1) : -1;
      if (next !== hoveredIndex) {
        hoveredIndex = next;
        renderer.domElement.style.cursor = next >= 0 ? 'pointer' : 'default';
        setActiveCard(next >= 0 ? rigs[next].card : null);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      pointerNdc.set(nx * 2 - 1, -(ny * 2 - 1));
      pointerX = nx;
      pointerY = ny;
      updateHovered();
    };

    const onClick = () => {
      updateHovered();
      if (hoveredIndex >= 0) {
        const target = rigs[hoveredIndex]?.card;
        if (target) router.push(target.href);
      }
    };

    const onPointerLeave = () => {
      pointerNdc.set(99, 99);
      pointerX = 0.5;
      pointerY = 0.5;
      if (hoveredIndex !== -1) {
        hoveredIndex = -1;
        setActiveCard(null);
      }
      renderer.domElement.style.cursor = 'default';
    };

    const onScroll = () => {
      scrollNorm = Math.min(1, Math.max(0, window.scrollY / 560));
    };

    renderer.domElement.style.cursor = 'default';
    renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true });
    renderer.domElement.addEventListener('click', onClick);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    /* Pause WebGL GPU render loop automatically when Hero scrolls out of view */
    let raf = 0;
    let lastNow = performance.now();
    let elapsed = 0;
    let orbitAngle = 0;
    let smMx = 0.5;
    let smMy = 0.5;
    let smScroll = 0;

    const animate = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;

      if (!reduced) {
        elapsed += dt;
        // Continuous unidirectional 3D orbital loop; gently slows on hover for effortless inspection
        const angularSpeed = hoveredIndex >= 0 ? 0.08 : 0.34;
        orbitAngle += dt * angularSpeed;
      }

      smMx += (pointerX - smMx) * 0.06;
      smMy += (pointerY - smMy) * 0.06;
      smScroll += (scrollNorm - smScroll) * 0.08;

      const normX = (smMx - 0.5) * 2;
      const normY = (smMy - 0.5) * 2;

      // Feed uniforms into living fluid backdrop, floor sheen & bokeh motes
      backdropMat.uniforms.uTime.value = elapsed;
      backdropMat.uniforms.uMouse.value.set(smMx, 1 - smMy);
      backdropMat.uniforms.uScroll.value = smScroll;
      floorMat.uniforms.uTime.value = elapsed;
      moteMat.uniforms.uTime.value = elapsed;

      // Moving Arcedia Violet studio key reflection light
      cursorLight.position.x = (isDesktop ? 3.2 : 0) + normX * 4.2;
      cursorLight.position.y = 1.2 - normY * 2.4;
      cursorLight.position.z = 5.4;

      // Whole 3D orbital deck framing + subtle pointer parallax + scroll-linked tilt
      deckGroup.position.x = isDesktop ? 3.25 - smScroll * 0.35 : 0;
      deckGroup.position.y = (isDesktop ? 0.05 : 0.12) + smScroll * 0.5;
      deckGroup.rotation.x = 0.14 - normY * 0.07 + smScroll * 0.22;
      deckGroup.rotation.y = normX * 0.1 - smScroll * 0.32;
      deckGroup.rotation.z = -0.1 + smScroll * 0.08;

      // Closed 3D Elliptical Card-Deck Orbit — ZERO sudden fade, ZERO Z-clipping, clear of left headline!
      const rx = isDesktop ? 2.9 : 2.8;
      const rz = isDesktop ? 2.45 : 2.3;

      for (let i = 0; i < total; i++) {
        const rig = rigs[i];
        const theta = (i / total) * Math.PI * 2 + orbitAngle;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta); // +1 = closest foreground spotlight, -1 = far smoky back
        const focus = (cosT + 1) * 0.5; // 0..1

        const targetHover = i === hoveredIndex ? 1 : 0;
        rig.hoverAmt += (targetHover - rig.hoverAmt) * 0.14;

        // Smooth radial outward lift on hover + gentle ambient wave
        const liftR = rig.hoverAmt * 0.72;
        const x = sinT * (rx + liftR);
        const z = cosT * (rz + liftR);
        const y =
          Math.sin(theta + 0.6) * 0.36 +
          Math.sin(elapsed * 1.1 + i * 0.7) * 0.05 +
          rig.hoverAmt * 0.38;

        rig.group.position.set(x, y, z);

        // Card angles smoothly tangent-outward along the 3D ellipse, straightening slightly on hover
        const targetYaw = Math.atan2(sinT * 0.72, cosT + 1.45);
        rig.group.rotation.set(
          -0.06 * (1 - rig.hoverAmt),
          targetYaw * (1 - rig.hoverAmt * 0.75),
          -sinT * 0.08 * (1 - rig.hoverAmt),
        );

        const s = (0.86 + 0.16 * focus) * (1 + rig.hoverAmt * 0.1);
        rig.group.scale.set(s, s, s);

        rig.faceShader.uniforms.uTime.value = elapsed;
        rig.faceShader.uniforms.uHover.value = rig.hoverAmt;
        rig.faceShader.uniforms.uFocus.value = Math.min(1, focus + rig.hoverAmt * 0.5);
        rig.rimMat.emissiveIntensity = 0.14 + focus * 0.16 + rig.hoverAmt * 0.85;
      }

      if (pointerNdc.x < 10) updateHovered();

      motes.rotation.y = elapsed * 0.03 + smScroll * 0.28;
      motes.position.y = smScroll * 0.7;

      renderer.render(scene, camera);

      if (!reduced && inView) {
        raf = window.requestAnimationFrame(animate);
      }
    };

    const startLoop = () => {
      if (!raf) {
        lastNow = performance.now();
        raf = window.requestAnimationFrame(animate);
      }
    };

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              inView = entries[0]?.isIntersecting ?? true;
              if (inView) startLoop();
              else if (raf) {
                window.cancelAnimationFrame(raf);
                raf = 0;
              }
            },
            { threshold: 0.01 },
          )
        : null;
    io?.observe(host);
    startLoop();

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      io?.disconnect();
      ro?.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('click', onClick);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('scroll', onScroll);
      disposables.forEach((fn) => fn());
      bezelGeo.dispose();
      faceGeo.dispose();
      backMat.dispose();
      backdropGeo.dispose();
      backdropMat.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      envMap.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardsKey]);

  return (
    <div ref={hostRef} role="img" aria-label={label} className="relative h-full w-full">
      {fallback && (
        <div className="grid h-full w-full place-items-center bg-night p-6">
          <div className="h-52 w-40 rotate-6 rounded-2xl border border-white/20 bg-white/[0.06] backdrop-blur-xl" />
        </div>
      )}

      {/* Sleek floating frosted-glass HUD readout */}
      <div className="pointer-events-none absolute right-4 bottom-4 z-20 hidden sm:block lg:right-8 lg:bottom-6">
        <div
          className={`flex items-center gap-2.5 rounded-full border px-4 py-2 text-xs font-medium backdrop-blur-xl transition-all duration-300 ${
            activeCard
              ? 'border-accent-500/80 bg-night/85 text-white shadow-[0_12px_36px_-8px_rgba(124,58,237,0.65)]'
              : 'border-white/15 bg-night/60 text-stone-300'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full transition-colors ${
              activeCard ? 'bg-accent-500' : 'bg-white/40'
            }`}
          />
          {activeCard ? (
            <>
              <span className="font-semibold text-white">{activeCard.title}</span>
              <span className="text-stone-400">·</span>
              <span className="text-stone-300">{activeCard.subtitle}</span>
              <span className="ml-1 inline-flex items-center gap-0.5 text-accent-100">
                {exploreLabel} <ArrowUpRight className="h-3.5 w-3.5" />
              </span>
            </>
          ) : (
            <span>{interactiveHint}</span>
          )}
        </div>
      </div>
    </div>
  );
}
