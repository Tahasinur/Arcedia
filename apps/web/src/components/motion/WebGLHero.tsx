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

const CARD_W = 2.05;
const CARD_H = 2.95;
const CARD_RADIUS = 0.2;
const CARD_DEPTH = 0.1;

/** Builds a rounded-rectangle 2D shape centered at (0, 0) for extruded 3D glass slabs. */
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

/** Builds a rounded-rectangle ShapeGeometry with normalized [0..1] UVs for crisp front textures. */
function roundedFaceGeometry(w: number, h: number, r: number): THREE.ShapeGeometry {
  const geo = new THREE.ShapeGeometry(roundedRectShape(w, h, r), 12);
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) + w / 2) / w;
    uv[i * 2 + 1] = (pos.getY(i) + h / 2) / h;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** Draws a crisp HiDPI frosted-glass card face canvas (artwork + dark smoked glass UI footer). */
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

  // Base smoked obsidian-violet glass substrate
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#181a2c');
  bg.addColorStop(0.55, '#111322');
  bg.addColorStop(1, '#0b0c15');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Artwork zone (top 72%)
  const artH = Math.round(H * 0.72);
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
    // Rich geometric gradient fallback while cover art loads
    const g = ctx.createLinearGradient(0, 0, W, artH);
    g.addColorStop(0, index % 2 === 0 ? '#4c1d95' : '#1e2238');
    g.addColorStop(1, '#111322');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, artH);
  }

  // Smooth glass vignette blending artwork into the smoked glass footer
  const fade = ctx.createLinearGradient(0, artH * 0.42, 0, artH + 40);
  fade.addColorStop(0, 'rgba(13, 14, 23, 0)');
  fade.addColorStop(0.7, 'rgba(13, 14, 23, 0.78)');
  fade.addColorStop(1, 'rgba(13, 14, 23, 0.96)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, artH * 0.42, W, H - artH * 0.42);

  // Subtle diagonal glass specular reflection across the card face
  const sheen = ctx.createLinearGradient(0, 0, W * 0.9, H * 0.7);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  sheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.04)');
  sheen.addColorStop(0.52, 'rgba(124, 58, 237, 0.08)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // Top-left frosted index pill (01..08)
  const pillX = 32;
  const pillY = 30;
  ctx.fillStyle = 'rgba(13, 14, 23, 0.62)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, 82, 40, 20);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ede9fe';
  ctx.font = '600 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(String(index + 1).padStart(2, '0'), pillX + 27, pillY + 27);

  // Top-right glass arrow circle
  const cx = W - 54;
  const cy = 50;
  ctx.fillStyle = 'rgba(124, 58, 237, 0.88)';
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 7, cy + 7);
  ctx.lineTo(cx + 7, cy - 7);
  ctx.moveTo(cx - 2, cy - 7);
  ctx.lineTo(cx + 7, cy - 7);
  ctx.lineTo(cx + 7, cy + 2);
  ctx.stroke();

  // Horizontal glass hairline above footer
  const footerY = Math.round(H * 0.72);
  const lineGrad = ctx.createLinearGradient(28, footerY, W - 28, footerY);
  lineGrad.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
  lineGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.28)');
  lineGrad.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(28, footerY);
  ctx.lineTo(W - 28, footerY);
  ctx.stroke();

  // Crisp Category Title
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 38px system-ui, -apple-system, Segoe UI, sans-serif';
  let title = card.title;
  while (title.length > 4 && ctx.measureText(title).width > W - 64) {
    title = `${title.slice(0, -2)}…`;
  }
  ctx.fillText(title, 32, footerY + 62);

  // Listing count + subtle Arcedia Violet status dot
  ctx.fillStyle = '#7c3aed';
  ctx.beginPath();
  ctx.arc(40, footerY + 106, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#b4b9cf';
  ctx.font = '500 24px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(card.subtitle, 58, footerY + 114);

  // Crisp inner glass border stroke
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, W - 4, H - 4);
}

/** Creates a procedural studio softbox HDRI reflection environment (zero external files). */
function createStudioEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x090a12);

  const addPanel = (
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

  // Overhead white studio softbox strip (creates crisp top glass highlights)
  addPanel(16, 4, 0xffffff, [0, 9, 2], [0, 0, 0]);
  // Front-right cool silver key strip (illuminates beveled 3D slab edges)
  addPanel(8, 12, 0xdbe4ff, [10, 2, 7], [0, 0, 0]);
  // Left Arcedia Violet rim strip (single brand accent reflections)
  addPanel(9, 12, 0x8b5cf6, [-9, 1, 5], [0, 0, 0]);
  // Subtle lower bounce strip
  addPanel(14, 5, 0x3b2a6e, [2, -8, 4], [0, 0, 0]);

  const target = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  return target.texture;
}

interface CardRig {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  bezelMat: THREE.MeshPhysicalMaterial;
  card: HeroGlassCard;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  hoverAmt: number;
  spreadAmt: number;
}

/**
 * Industry-grade Three.js WebGL 3D Physical Glass Cards Hero:
 * - Renders real 3D extruded rounded-bevel glass slabs (`MeshPhysicalMaterial` + procedural studio
 *   PMREM reflections) arranged along a sweeping non-intersecting 3D spiral arc.
 * - Composites Arcedia's real category artwork & typography onto HiDPI textures under a physical
 *   specular glass coat.
 * - Supports true 3D raycast hover lift + magnetic neighbor parting, drag-to-orbit inertia,
 *   click-to-navigate, cursor-tracking violet point light, and scroll-linked 3D arc motion.
 */
export function WebGLHero({
  cards,
  label = 'Interactive 3D glass card showcase',
  interactiveHint = 'Hover, drag or click any 3D glass card',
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
        alpha: true,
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
    renderer.toneMappingExposure = 1.18;
    renderer.domElement.className = 'block h-full w-full touch-pan-y select-none';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const envMap = createStudioEnv(renderer);
    scene.environment = envMap;

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);

    // Studio Lighting — quiet monochrome white/silver + single Arcedia Violet accent light
    const ambient = new THREE.AmbientLight(0xdce2ff, 0.45);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
    keyLight.position.set(5, 7, 8);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8b5cf6, 2.2);
    rimLight.position.set(-7, 3, -4);
    scene.add(rimLight);

    const cursorLight = new THREE.PointLight(0x7c3aed, 6.5, 16, 1.6);
    cursorLight.position.set(2.5, 1.5, 5.5);
    scene.add(cursorLight);

    // Root 3D deck container (tilts with mouse, drag, and scroll)
    const deckGroup = new THREE.Group();
    scene.add(deckGroup);

    // Shared 3D slab geometries (allocated once, reused cleanly across all cards)
    const bezelGeo = new THREE.ExtrudeGeometry(roundedRectShape(CARD_W, CARD_H, CARD_RADIUS), {
      depth: CARD_DEPTH,
      bevelEnabled: true,
      bevelThickness: 0.038,
      bevelSize: 0.035,
      bevelSegments: 5,
      curveSegments: 16,
    });
    bezelGeo.center();

    const faceGeo = roundedFaceGeometry(CARD_W - 0.06, CARD_H - 0.06, CARD_RADIUS - 0.03);
    const glassCoatMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.05,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      envMapIntensity: 2.1,
    });

    const disposables: Array<() => void> = [];
    const rigs: CardRig[] = [];
    const total = visibleCards.length;
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    visibleCards.forEach((card, i) => {
      const t = total > 1 ? i / (total - 1) : 0.5; // 0 (back-top-left) -> 1 (front-bottom-right)
      const centered = t - 0.5; // -0.5 .. +0.5

      const group = new THREE.Group();

      // Physical sculpted 3D crystal-glass bezel slab
      const bezelMat = new THREE.MeshPhysicalMaterial({
        color: 0xdbe4ff,
        emissive: 0x4c1d95,
        emissiveIntensity: 0.14,
        metalness: 0.22,
        roughness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        transmission: 0.32,
        thickness: 0.45,
        ior: 1.52,
        reflectivity: 1.0,
        transparent: true,
        opacity: 0.84,
        envMapIntensity: 2.2,
      });
      const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
      group.add(bezelMesh);

      // HiDPI Artwork + Glass UI CanvasTexture
      const texCanvas = document.createElement('canvas');
      texCanvas.width = 512;
      texCanvas.height = 736;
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

      const faceMat = new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.24,
        metalness: 0.08,
        envMapIntensity: 0.9,
      });
      const frontMesh = new THREE.Mesh(faceGeo, faceMat);
      frontMesh.position.z = CARD_DEPTH / 2 + 0.041;
      frontMesh.userData = { cardIndex: i };
      group.add(frontMesh);

      // Physical clearcoat glass veneer over artwork face
      const coatMesh = new THREE.Mesh(faceGeo, glassCoatMat);
      coatMesh.position.z = CARD_DEPTH / 2 + 0.045;
      group.add(coatMesh);

      // Strictly monotonic Z-depth helical arc: >=0.48 unit spacing between every consecutive
      // physical slab guarantees zero 3D Z-clipping across rest, hover, drag, and scroll states.
      const arcAngle = -0.78 + t * 1.56;
      const basePos = new THREE.Vector3(
        Math.sin(arcAngle) * 2.15 + centered * 0.72,
        (0.46 - t) * 1.55 - Math.abs(centered) * 0.28,
        -1.95 + t * 3.4,
      );
      const baseRot = new THREE.Euler(
        0.09 - centered * 0.12,
        -0.48 + centered * 0.26,
        -0.14 - centered * 0.34,
      );

      group.position.copy(basePos);
      group.rotation.copy(baseRot);
      deckGroup.add(group);

      rigs.push({
        group,
        hitMesh: frontMesh,
        bezelMat,
        card,
        basePos,
        baseRot,
        hoverAmt: 0,
        spreadAmt: 0,
      });

      disposables.push(() => {
        texture.dispose();
        faceMat.dispose();
        bezelMat.dispose();
      });
    });

    // Ambient floating 3D glass dust particles for studio depth
    const particleCount = 64;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      pPositions[i * 3] = (Math.random() - 0.5) * 14;
      pPositions[i * 3 + 1] = (Math.random() - 0.5) * 8;
      pPositions[i * 3 + 2] = -4.5 + Math.random() * 6;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0xa78bfa,
      size: 0.06,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    // Responsive sizing & camera framing (desktop shifts deck right; mobile centers cleanly)
    let isDesktop = true;
    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      isDesktop = w >= 900;
      camera.aspect = w / h;
      camera.position.set(isDesktop ? -1.55 : 0, isDesktop ? 0.12 : 0.05, isDesktop ? 9.8 : 11.0);
      camera.lookAt(isDesktop ? 0.35 : 0, -0.05, 0);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(host);

    // Pointer raycasting, drag-to-orbit inertia & scroll-linked 3D choreography
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2(99, 99);
    const hitMeshes = rigs.map((r) => r.hitMesh);

    let hoveredIndex = -1;
    let pointerX = 0;
    let pointerY = 0;
    let dragging = false;
    let dragMoved = false;
    let dragStartX = 0;
    let dragYaw = 0;
    let targetDragYaw = 0;
    let scrollNorm = 0;

    const updateHovered = () => {
      if (dragging) return;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      const next = hits.length > 0 ? ((hits[0].object.userData.cardIndex as number) ?? -1) : -1;
      if (next !== hoveredIndex) {
        hoveredIndex = next;
        renderer.domElement.style.cursor = next >= 0 ? 'pointer' : 'grab';
        setActiveCard(next >= 0 ? rigs[next].card : null);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      pointerNdc.set(nx * 2 - 1, -(ny * 2 - 1));
      pointerX = (nx - 0.5) * 2;
      pointerY = (ny - 0.5) * 2;

      if (dragging) {
        const dx = e.clientX - dragStartX;
        if (Math.abs(dx) > 5) dragMoved = true;
        targetDragYaw = Math.max(-0.55, Math.min(0.55, targetDragYaw + e.movementX * 0.004));
      } else {
        updateHovered();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      dragMoved = false;
      dragStartX = e.clientX;
      renderer.domElement.style.cursor = 'grabbing';
    };

    const onPointerUp = () => {
      if (!dragging) return;
      dragging = false;
      renderer.domElement.style.cursor = hoveredIndex >= 0 ? 'pointer' : 'grab';
      if (!dragMoved && hoveredIndex >= 0) {
        const target = rigs[hoveredIndex]?.card;
        if (target) router.push(target.href);
      }
    };

    const onPointerLeave = () => {
      dragging = false;
      pointerNdc.set(99, 99);
      pointerX = 0;
      pointerY = 0;
      if (hoveredIndex !== -1) {
        hoveredIndex = -1;
        setActiveCard(null);
      }
      renderer.domElement.style.cursor = 'grab';
    };

    const onScroll = () => {
      scrollNorm = Math.min(1, Math.max(0, window.scrollY / 560));
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true });
    renderer.domElement.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    renderer.domElement.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // 60fps Animation Loop (spring-damped hover, neighbor spread, scroll-linked sweep, idle float)
    let raf = 0;
    const start = performance.now();
    let smX = 0;
    let smY = 0;
    let smScroll = 0;

    const animate = (now: number) => {
      const elapsed = reduced ? 0 : (now - start) / 1000;
      smX += (pointerX - smX) * 0.06;
      smY += (pointerY - smY) * 0.06;
      smScroll += (scrollNorm - smScroll) * 0.08;
      if (!dragging) targetDragYaw *= 0.96;
      dragYaw += (targetDragYaw - dragYaw) * 0.1;

      // Dynamic cursor-tracking violet specular light across the 3D glass bezels
      cursorLight.position.x = (isDesktop ? 2.2 : 0) + smX * 3.8;
      cursorLight.position.y = 0.8 - smY * 2.6;
      cursorLight.position.z = 5.2;

      // Whole 3D deck subtle breath + pointer tilt + drag orbit + scroll-linked camera sweep
      deckGroup.position.x = isDesktop ? 2.15 - smScroll * 0.45 : 0;
      deckGroup.position.y = Math.sin(elapsed * 0.85) * 0.08 + smScroll * 0.55;
      deckGroup.rotation.y = dragYaw + smX * 0.14 - smScroll * 0.42;
      deckGroup.rotation.x = -smY * 0.09 + smScroll * 0.2;
      deckGroup.rotation.z = smScroll * 0.08;

      // Per-card spring micro-reactions (pull forward on hover, gentle non-colliding neighbor shift)
      for (let i = 0; i < rigs.length; i++) {
        const rig = rigs[i];
        const targetHover = i === hoveredIndex ? 1 : 0;
        let targetSpread = 0;
        if (hoveredIndex >= 0 && i !== hoveredIndex) {
          const dist = i - hoveredIndex;
          targetSpread = Math.sign(dist) * (0.22 / Math.max(1, Math.abs(dist) * 0.65));
        }
        rig.hoverAmt += (targetHover - rig.hoverAmt) * 0.14;
        rig.spreadAmt += (targetSpread - rig.spreadAmt) * 0.12;

        const scrollFan = smScroll * (i - (rigs.length - 1) / 2) * 0.22;
        const floatY = Math.sin(elapsed * 1.15 + i * 0.72) * 0.05;

        rig.group.position.set(
          rig.basePos.x + rig.spreadAmt + scrollFan + rig.hoverAmt * 0.22,
          rig.basePos.y + floatY + rig.hoverAmt * 0.42,
          rig.basePos.z + rig.hoverAmt * 1.15,
        );
        rig.group.rotation.set(
          rig.baseRot.x * (1 - rig.hoverAmt * 0.6),
          rig.baseRot.y * (1 - rig.hoverAmt * 0.72),
          rig.baseRot.z * (1 - rig.hoverAmt * 0.75) - scrollFan * 0.16,
        );
        const s = 1 + rig.hoverAmt * 0.08;
        rig.group.scale.set(s, s, s);
        rig.bezelMat.emissiveIntensity = 0.12 + rig.hoverAmt * 0.62;
      }

      particles.rotation.y = elapsed * 0.04 + smScroll * 0.3;
      particles.position.y = smScroll * 0.8;

      renderer.render(scene, camera);
      if (!reduced) {
        raf = window.requestAnimationFrame(animate);
      }
    };

    raf = window.requestAnimationFrame(animate);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      ro?.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('scroll', onScroll);
      disposables.forEach((fn) => fn());
      bezelGeo.dispose();
      faceGeo.dispose();
      glassCoatMat.dispose();
      pGeo.dispose();
      pMat.dispose();
      envMap.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardsKey]);

  return (
    <div ref={hostRef} role="img" aria-label={label} className="relative h-full w-full">
      {fallback && (
        <div className="grid h-full w-full place-items-center p-6">
          <div className="h-52 w-40 rotate-6 rounded-2xl border border-white/20 bg-white/[0.06] backdrop-blur-xl" />
        </div>
      )}

      {/* Sleek floating frosted-glass HUD readout reacting live to the 3D hovered glass card */}
      <div className="pointer-events-none absolute right-4 bottom-4 z-20 hidden sm:block lg:right-8 lg:bottom-6">
        <div
          className={`flex items-center gap-2.5 rounded-full border px-4 py-2 text-xs font-medium backdrop-blur-xl transition-all duration-300 ${
            activeCard
              ? 'border-accent-500/70 bg-night/80 text-white shadow-[0_12px_32px_-8px_rgba(124,58,237,0.55)]'
              : 'border-white/12 bg-night/55 text-stone-300'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full transition-colors ${
              activeCard ? 'bg-accent-500' : 'bg-white/35'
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
