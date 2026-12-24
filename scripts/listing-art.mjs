/**
 * Draws the pixel-art covers of the demo listings into apps/web/public/listings.
 * Everything is generated from the listing's name, so running it again gives the same pictures:
 *   npm run build:packages && node scripts/listing-art.mjs
 */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { demoProducts } from '@arcedia/demo-data';

const W = 128;
const H = 96;
const SCALE = 7;
const OUT = fileURLToPath(new URL('../apps/web/public/listings/', import.meta.url));

// ---------- drawing ----------

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => {
  const [x, y] = [hex(a), hex(b)];
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i] - v) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
};

class Canvas {
  constructor() {
    this.data = Buffer.alloc(W * H * 3);
  }
  dot(x, y, color) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    this.data.set(hex(color), (y * W + x) * 3);
  }
  rect(x, y, w, h, color) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.dot(x + i, y + j, color);
  }
  /** Rectangle with an outline, a lit top edge and a dark bottom edge. */
  panel(x, y, w, h, color, ink) {
    this.rect(x + 1, y, w - 2, h, ink);
    this.rect(x, y + 1, w, h - 2, ink);
    this.rect(x + 1, y + 1, w - 2, h - 2, color);
    this.rect(x + 1, y + 1, w - 2, 1, mix(color, '#ffffff', 0.4));
    this.rect(x + 1, y + h - 2, w - 2, 1, mix(color, ink, 0.4));
  }
  disc(cx, cy, r, color) {
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++)
        if (x * x + y * y <= r * r + r * 0.6) this.dot(cx + x, cy + y, color);
  }
  poly(points, color) {
    const ys = points.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
      const xs = [];
      points.forEach(([x1, y1], i) => {
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y))
          xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      });
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2)
        for (let x = Math.round(xs[i]); x <= Math.round(xs[i + 1]); x++) this.dot(x, y, color);
    }
  }
  /** Rows of characters; each character is looked up in `colors`, spaces are skipped. */
  sprite(rows, x, y, colors, size = 1) {
    rows.forEach((row, j) =>
      [...row].forEach((ch, i) => {
        if (colors[ch]) this.rect(x + i * size, y + j * size, size, size, colors[ch]);
      }),
    );
  }
  /** Two-color dithered gradient from top to bottom, through every color given. */
  sky(colors) {
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const t = (y / (H - 1)) * (colors.length - 1);
        const step = Math.min(colors.length - 2, Math.floor(t));
        const threshold = (bayer[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
        this.dot(x, y, t - step > threshold ? colors[step + 1] : colors[step]);
      }
  }
}

function random(text) {
  let seed = [...text].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) | 0, 7);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** ink, night, deep, main, light, glow, second */
const PALETTES = {
  violet: ['#0a1628', '#1d1147', '#3b1d78', '#8246c1', '#c9a2f2', '#ffcc1f', '#1e86ae'],
  moss: ['#0b1a1c', '#12302b', '#1f5a43', '#4f9a4b', '#b9dd7a', '#ffd95a', '#7a5a3c'],
  frost: ['#0b1730', '#143763', '#2b6ca3', '#63b7dd', '#d6f4ff', '#fff3a8', '#7b6bd6'],
  ember: ['#1b0d14', '#4a1626', '#8d2a2b', '#e0602c', '#ffb457', '#fff0a6', '#5b4a7a'],
  dusk: ['#150f38', '#3c2169', '#8a3b86', '#e06c8a', '#ffc09a', '#fff1c4', '#3f7fb8'],
  sea: ['#071c2c', '#0c3f55', '#157a88', '#3fc0ae', '#c5f5dc', '#ffd166', '#e2725b'],
  sand: ['#22140f', '#54301d', '#94602f', '#d9a04a', '#f8dfa0', '#fff8dc', '#4b8a86'],
  neon: ['#0b0a24', '#1a1450', '#4322a0', '#e23c9d', '#ffa3d7', '#4ff0e2', '#ffcc1f'],
};
const BY_WORD = [
  [/moss|forest|villag|farm|blockhaven|mill/i, 'moss'],
  [/frost|rain|orbit|drift nova: rain|mountain/i, 'frost'],
  [/ember|boss|tavern|monster|ashen|dungeon/i, 'ember'],
  [/night|neon|retro|lo-fi|hover|eight/i, 'neon'],
  [/boat|harbor|water|sunken|archipelago|sea|slime/i, 'sea'],
  [/cozy|quest|lantern|fantasy|save|world/i, 'sand'],
  [/float|rooftop|portrait|key art|creature/i, 'dusk'],
];

// ---------- one scene per subcategory ----------

const stars = (c, r, color, n = 40) => {
  for (let i = 0; i < n; i++) c.dot(r() * W, r() * H * 0.6, color);
};
const hills = (c, r, base, height, color) => {
  const [a, b] = [r() * 6, r() * 6];
  for (let x = 0; x < W; x++) {
    const y = base - Math.sin(x / 17 + a) * height - Math.sin(x / 7 + b) * height * 0.35;
    c.rect(x, Math.round(y), 1, H, color);
  }
};
const block = (c, x, y, s, p) => {
  c.rect(x, y, s, s, p[2]);
  c.rect(x, y, s, 3, p[3]);
  for (let i = 0; i < s; i += 3) c.rect(x + i, y + 3, 1, 1 + ((x + i) % 3), p[3]);
  c.rect(x + 2, y + s - 4, 3, 1, p[1]);
  c.rect(x + s - 5, y + s - 7, 2, 1, p[1]);
};

const HERO = [
  '    ooooo   ',
  '   ohhhhho  ',
  '  ohhhhhhho ',
  '  ohssssso  ',
  '  osesseso  ',
  '  osssssso  ',
  '   ossssso  ',
  '  oobbbboo  ',
  ' obbbbbbbbo ',
  ' osbbggbbso ',
  ' osbbbbbbso ',
  '  oollolloo ',
  '   ollolloo ',
  '   ooo ooo  ',
];
const BLOB = [
  '    oooo    ',
  '  oohhhhoo  ',
  ' ohhbbbbbbo ',
  ' ohbebbebbo ',
  'obbbebbebbbo',
  'obbbbbbbbbbo',
  'obbbboobbbbo',
  ' oooooooooo ',
];
const ICONS = [
  ['      oo', '     olo', '    olo ', 'oo olo  ', 'odolo   ', ' odo    ', 'odoo    ', 'oo      '],
  ['  oooo  ', '   oo   ', '  o  o  ', ' o gg o ', 'oggggggo', 'oggglggo', ' oggggo ', '  oooo  '],
  [' oooooo ', 'ommllmmo', 'ommllmmo', 'ommllmmo', ' ommmmo ', ' ommmmo ', '  ommo  ', '   oo   '],
  ['  ooo   ', ' oyyyo  ', ' oyoyo  ', ' oyyyo  ', '  oyo   ', '  oyyo  ', '  oyo   ', '  oyyo  '],
  ['   oo   ', '  oddo  ', ' orrrro ', 'orrlrrro', 'orrrrrro', 'orrrrrro', ' orrrro ', '  oooo  '],
  ['  oooo  ', ' oyyyyo ', 'oyylyyyo', 'oylyyydo', 'oyyyyydo', 'oyyyyddo', ' oydddo ', '  oooo  '],
  ['oooooooo', 'odddyddo', 'odddyddo', 'oooyyooo', 'oddyyddo', 'oddddddo', 'oddddddo', 'oooooooo'],
  ['   oo   ', '  olmo  ', ' olmmmo ', 'olmmmmmo', 'ommmmmdo', ' ommmdo ', '  omdo  ', '   oo   '],
];

const SCENES = {
  tilesets(c, r, p, alt) {
    c.sky([p[1], p[2]]);
    const s = 16;
    for (let ty = 0; ty < 6; ty++)
      for (let tx = 0; tx < 8; tx++) {
        const x = tx * s;
        const y = ty * s;
        const ground = ty > 3 + Math.round(Math.sin(tx * 1.1 + r() * 0.4) * (alt ? 1.6 : 1));
        if (ground) block(c, x, y, s, p);
        else if (r() > 0.86) {
          c.panel(x + 2, y + 2, 12, 12, p[6], p[0]);
          c.rect(x + 5, y + 5, 6, 6, p[5]);
        } else if (r() > 0.9) block(c, x, y, s, p);
      }
    if (alt) for (let i = 0; i < W; i += 16) for (let j = 0; j < H; j += 2) c.dot(i, j, p[4]);
    if (alt) for (let j = 0; j < H; j += 16) for (let i = 0; i < W; i += 2) c.dot(i, j, p[4]);
  },
  icons(c, r, p, alt) {
    c.sky([p[1], p[1], p[2]]);
    const [cols, rows, size, step] = alt ? [3, 2, 4, 40] : [5, 4, 2, 23];
    const ox = Math.round((W - cols * step) / 2);
    const oy = Math.round((H - rows * step) / 2);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const [x, y] = [ox + i * step + 1, oy + j * step + 1];
        c.panel(x, y, step - 2, step - 2, mix(p[1], p[2], 0.7), p[0]);
        const colors = { o: p[0], l: p[4], m: p[6], d: p[2], g: p[3], y: p[5], r: '#e2504c' };
        const pad = Math.round((step - 2 - size * 8) / 2);
        c.sprite(
          ICONS[(i + j * cols + Math.floor(r() * 2)) % ICONS.length],
          x + pad,
          y + pad,
          colors,
          size,
        );
      }
  },
  sprites(c, r, p, alt, item) {
    c.sky([p[1], p[2], p[3]]);
    stars(c, r, p[4], 25);
    c.rect(0, 76, W, 20, p[1]);
    for (let x = 0; x < W; x += 8) c.rect(x, 76, 7, 3, p[2]);
    const blob = /slime|critter/i.test(item.title);
    const looks = [
      [p[3], p[5]],
      ['#e2504c', p[4]],
      [p[6], '#f3f0ff'],
      ['#3aa06b', '#5c3a21'],
    ];
    const list = alt ? [0] : [0, 1, 2];
    list.forEach((k) => {
      const size = alt ? 5 : 3;
      const [body, hair] = looks[(k + Math.floor(r() * 4)) % 4];
      const x = alt ? 34 : 6 + k * 41;
      const rows = blob ? BLOB : HERO;
      const y = 77 - rows.length * size;
      c.rect(x + size, 77, size * 10, 2, p[0]);
      c.sprite(
        rows,
        x,
        y,
        {
          o: p[0],
          b: body,
          h: blob ? mix(body, '#ffffff', 0.5) : hair,
          s: '#f1c49b',
          e: p[0],
          g: p[5],
          l: mix(body, p[0], 0.5),
        },
        size,
      );
    });
  },
  portraits(c, r, p, alt, item) {
    c.sky([p[2], p[3], p[4]]);
    const monster = /monster/i.test(item.title);
    const n = alt ? 1 : 2;
    for (let k = 0; k < n; k++) {
      const w = alt ? 76 : 52;
      const x = alt ? 26 : 8 + k * 60;
      c.panel(x, 8, w, 80, p[1], p[0]);
      const cx = x + w / 2;
      const m = alt ? 1.35 : 1;
      const skin = monster
        ? [p[3], p[6]][k % 2]
        : ['#f3c8a0', '#a9683f', '#e0a878', '#7b4a2f'][Math.floor(r() * 4)];
      const hair = ['#2a1a2e', '#b5502d', '#e8c667', '#d8d5e6'][Math.floor(r() * 4)];
      const cloth = [p[5], p[6], p[3], '#e2504c'][Math.floor(r() * 4)];
      const eye = 45;
      c.poly(
        [
          [cx - 22 * m, 87],
          [cx - 15 * m, 68],
          [cx + 15 * m, 68],
          [cx + 22 * m, 87],
        ],
        cloth,
      );
      if (!monster) c.disc(cx, eye - 5, Math.round(17 * m), hair);
      if (!monster && r() > 0.5) c.rect(cx - 17 * m, eye - 4, 34 * m, 24, hair);
      c.rect(cx - 5 * m, 58, 10 * m, 12, mix(skin, p[0], 0.25));
      c.disc(cx, eye + 2, Math.round(13 * m), skin);
      if (monster) {
        c.poly(
          [
            [cx - 15 * m, 26],
            [cx - 4, 36],
            [cx - 12 * m, 44],
          ],
          p[4],
        );
        c.poly(
          [
            [cx + 15 * m, 26],
            [cx + 4, 36],
            [cx + 12 * m, 44],
          ],
          p[4],
        );
      } else c.rect(cx - 13 * m, eye - 13 * m, 26 * m, 8 * m, hair);
      for (const side of [-1, 1]) {
        c.rect(cx + side * 6 * m - 2, eye, 4, 4, '#ffffff');
        c.rect(cx + side * 6 * m - 1, eye, 2, 4, p[0]);
      }
      c.rect(cx - 4, eye + 10 * m, 8, monster ? 3 : 1, p[0]);
      if (monster)
        for (let i = 0; i < 3; i++) c.rect(cx - 3 + i * 3, eye + 10 * m, 1, 2, '#ffffff');
      if (/crew/i.test(item.title)) c.rect(cx - 14 * m, eye - 14 * m, 28 * m, 4, p[5]);
    }
  },
  backgrounds(c, r, p, alt, item) {
    c.sky([p[1], p[2], p[3], p[4]]);
    stars(c, r, p[5], 30);
    c.disc(alt ? 30 : 94, 26, 11, p[5]);
    if (/room/i.test(item.title)) {
      c.rect(0, 0, W, H, p[2]);
      for (let y = 66; y < H; y += 6) c.rect(0, y, W, 5, p[1]);
      c.panel(alt ? 14 : 66, 10, 46, 38, p[6], p[0]);
      c.disc(alt ? 36 : 90, 26, 7, p[5]);
      c.rect(alt ? 36 : 88, 11, 2, 36, p[0]);
      c.panel(alt ? 70 : 10, 48, 48, 24, p[3], p[0]);
      c.rect(alt ? 72 : 12, 72, 3, 8, p[0]);
      c.rect(alt ? 113 : 53, 72, 3, 8, p[0]);
      c.panel(alt ? 84 : 24, 38, 8, 10, p[5], p[0]);
      return;
    }
    hills(c, r, 58, 13, mix(p[3], p[2], 0.6));
    hills(c, r, 69, 9, p[2]);
    if (/harbor/i.test(item.title)) {
      c.rect(0, 76, W, 20, mix(p[2], p[1], 0.3));
      for (let i = 0; i < 40; i++) c.rect(r() * W, 78 + r() * 17, 5, 1, p[4]);
      for (let i = 0; i < 6; i++) {
        const [x, h] = [4 + i * 20, 14 + Math.floor(r() * 14)];
        c.rect(x, 76 - h, 16, h, i % 2 ? p[4] : p[3]);
        c.poly(
          [
            [x - 2, 76 - h],
            [x + 8, 66 - h],
            [x + 18, 76 - h],
          ],
          p[1],
        );
        c.rect(x + 6, 82 - h, 4, 4, p[5]);
      }
      return;
    }
    hills(c, r, 80, 6, p[1]);
    for (let i = 0; i < 9; i++) {
      const [x, y] = [i * 15 + r() * 8, 80 + r() * 8];
      for (let k = 0; k < 3; k++)
        c.poly(
          [
            [x - 6 + k, y - k * 6],
            [x, y - 10 - k * 6],
            [x + 6 - k, y - k * 6],
          ],
          p[0],
        );
    }
  },
  levels(c, r, p, alt) {
    c.sky([p[1], p[2], p[3]]);
    stars(c, r, p[4], 20);
    let y = 5;
    for (let tx = 0; tx < 11; tx++) {
      if (r() > 0.45) y = Math.max(2, Math.min(6, y + (r() > 0.5 ? 1 : -1)));
      if (tx === 4 || tx === 8) continue;
      for (let ty = y; ty < 8; ty++) {
        if (ty === y) block(c, tx * 12, ty * 12, 12, p);
        else c.rect(tx * 12, ty * 12, 12, 12, (tx + ty) % 2 ? p[2] : mix(p[2], p[1], 0.35));
      }
      if (tx % 3 === 1) c.disc(tx * 12 + 5, y * 12 - 9, 3, p[5]);
    }
    c.panel(alt ? 60 : 44, 26, 24, 7, p[6], p[0]);
    c.rect(alt ? 118 : 114, 14, 2, 26, p[0]);
    c.poly(
      [
        [alt ? 104 : 100, 18],
        [alt ? 118 : 114, 14],
        [alt ? 118 : 114, 24],
      ],
      '#e2504c',
    );
  },
  worlds(c, r, p, alt) {
    const waves = Array.from({ length: 7 }, () => [r() * 6.3, 7 + r() * 22, 7 + r() * 22]);
    const colors = [p[1], mix(p[1], p[6], 0.5), p[6], p[4], p[3], p[2], '#f6f3ff'];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const edge = Math.hypot((x - W / 2) / (W / 2), (y - H / 2) / (H / 2));
        const v =
          waves.reduce((n, [a, b, d]) => n + Math.sin(x / b + a) * Math.cos(y / d + a * 2), 0) / 3 +
          0.95 -
          edge * (alt ? 1 : 1.5);
        const level =
          v < -0.35 ? 0 : v < 0 ? 1 : v < 0.16 ? 2 : v < 0.3 ? 3 : v < 0.8 ? 4 : v < 1.25 ? 5 : 6;
        c.dot(x, y, colors[level]);
      }
    for (let i = 0; i < 5; i++) {
      const [x, y] = [24 + r() * 80, 20 + r() * 56];
      c.panel(x, y, 7, 7, '#e2504c', p[0]);
    }
    c.panel(5, 72, 18, 18, p[4], p[0]);
    c.poly(
      [
        [14, 75],
        [11, 82],
        [17, 82],
      ],
      '#e2504c',
    );
    c.poly(
      [
        [14, 88],
        [11, 82],
        [17, 82],
      ],
      p[0],
    );
  },
  props(c, r, p, alt) {
    c.sky([p[4], p[3]]);
    c.poly(
      [
        [0, 70],
        [64, 44],
        [128, 70],
        [64, 98],
      ],
      p[2],
    );
    const cube = (x, y, s, h, color) => {
      c.poly(
        [
          [x, y - h],
          [x + s, y - s / 2 - h],
          [x + 2 * s, y - h],
          [x + s, y + s / 2 - h],
        ],
        mix(color, '#ffffff', 0.35),
      );
      c.poly(
        [
          [x, y - h],
          [x + s, y + s / 2 - h],
          [x + s, y + s / 2],
          [x, y],
        ],
        color,
      );
      c.poly(
        [
          [x + s, y + s / 2 - h],
          [x + 2 * s, y - h],
          [x + 2 * s, y],
          [x + s, y + s / 2],
        ],
        mix(color, p[0], 0.45),
      );
    };
    const spots = alt
      ? [[34, 62, 30, 34]]
      : [
          [50, 46, 13, 18],
          [18, 58, 14, 16],
          [80, 60, 15, 26],
          [50, 76, 13, 12],
        ];
    spots.forEach(([x, y, s, h], i) => {
      const color = [p[6], p[5], '#b8683a', p[3]][(i + Math.floor(r() * 2)) % 4];
      cube(x, y, s, h, color);
      c.poly(
        [
          [x, y - h * 0.6],
          [x + s, y + s / 2 - h * 0.6],
          [x + s, y + s / 2 - h * 0.45],
          [x, y - h * 0.45],
        ],
        p[0],
      );
    });
  },
  vehicles(c, r, p, alt, item) {
    c.sky([p[1], p[2], p[3]]);
    stars(c, r, p[4], 30);
    if (/boat/i.test(item.title)) {
      c.disc(98, 24, 9, p[5]);
      c.rect(0, 66, W, 30, mix(p[2], p[6], 0.2));
      for (let i = 0; i < 46; i++) c.rect(r() * W, 68 + r() * 27, 6, 1, p[4]);
      const x = alt ? 40 : 28;
      c.poly(
        [
          [x - 10, 56],
          [x + 70, 56],
          [x + 58, 74],
          [x + 2, 74],
        ],
        '#a4532f',
      );
      c.rect(x - 9, 56, 78, 3, p[4]);
      c.rect(x + 28, 14, 3, 42, p[0]);
      c.poly(
        [
          [x + 32, 16],
          [x + 62, 50],
          [x + 32, 50],
        ],
        p[4],
      );
      c.poly(
        [
          [x + 26, 20],
          [x + 26, 50],
          [x + 6, 50],
        ],
        p[5],
      );
      return;
    }
    c.rect(0, 74, W, 22, p[0]);
    for (let x = 0; x < W; x += 22) c.rect(x + (alt ? 8 : 0), 84, 12, 2, p[5]);
    for (let i = 0; i < 7; i++) c.rect(r() * 40, 36 + i * 5, 14 + r() * 14, 1, p[4]);
    const x = alt ? 26 : 34;
    c.poly(
      [
        [x, 58],
        [x + 20, 46],
        [x + 62, 44],
        [x + 78, 56],
        [x + 66, 66],
        [x + 8, 66],
      ],
      p[3],
    );
    c.poly(
      [
        [x + 26, 46],
        [x + 36, 34],
        [x + 54, 34],
        [x + 60, 45],
      ],
      p[6],
    );
    c.rect(x + 6, 60, 66, 3, p[5]);
    c.rect(x + 8, 69, 18, 3, p[4]);
    c.rect(x + 48, 69, 18, 3, p[4]);
    c.rect(x - 10, 56, 10, 5, '#ffef9a');
    c.rect(x + 74, 54, 4, 4, '#ffffff');
  },
  environments(c, r, p, alt, item) {
    c.sky([p[1], p[2], p[3], p[4]]);
    if (/station/i.test(item.title)) {
      c.rect(0, 0, W, H, p[1]);
      for (let i = 0; i < 5; i++) {
        const d = i * 11;
        const shade = mix(p[2], p[0], i * 0.16);
        c.rect(d, d * 0.75, W - 2 * d, H - d * 1.5, p[0]);
        c.rect(d + 2, d * 0.75 + 2, W - 2 * d - 4, H - d * 1.5 - 4, shade);
      }
      c.panel(50, 34, 28, 30, p[6], p[0]);
      c.rect(63, 35, 2, 28, p[0]);
      for (const x of [14, 104]) c.rect(x, 20, 8, 3, p[5]);
      c.panel(alt ? 88 : 12, 56, 24, 16, p[3], p[0]);
      c.rect(alt ? 91 : 15, 59, 18, 5, p[5]);
      return;
    }
    stars(c, r, p[5], 24);
    const island = (x, y, w) => {
      c.poly(
        [
          [x, y],
          [x + w, y],
          [x + w * 0.62, y + w * 0.5],
          [x + w * 0.45, y + w * 0.58],
          [x + w * 0.2, y + w * 0.3],
        ],
        p[1],
      );
      c.rect(x - 1, y - 4, w + 2, 5, '#55a85a');
      c.rect(x + w * 0.3, y - 16, 3, 13, '#6b442b');
      c.disc(x + w * 0.3 + 1, y - 19, Math.round(w / 9) + 2, '#7fce6b');
    };
    if (alt) island(20, 46, 86);
    else
      [
        [12, 40, 46],
        [70, 30, 40],
        [54, 68, 34],
      ].forEach((i) => island(...i));
  },
  music(c, r, p, alt) {
    c.sky([p[1], p[2], p[3]]);
    c.panel(16, 16, 96, 64, p[6], p[0]);
    c.panel(23, 22, 82, 30, p[4], p[0]);
    c.rect(26, 26, 76, 3, p[3]);
    c.rect(26, 31, 50, 2, p[2]);
    for (const x of [45, 83]) {
      c.disc(x, 43, 7, p[0]);
      c.disc(x, 43, 3, '#ffffff');
    }
    c.poly(
      [
        [34, 79],
        [40, 60],
        [88, 60],
        [94, 79],
      ],
      mix(p[6], p[0], 0.4),
    );
    for (let i = 0; i < 16; i++) {
      const h = 2 + Math.abs(Math.sin(i * 0.9 + r() * 2)) * (alt ? 14 : 9);
      c.rect(17 + i * 6, 15 - h, 4, h, p[5]);
    }
  },
  'sound-effects'(c, r, p, alt) {
    c.sky([p[1], p[1], p[2]]);
    const lanes = alt ? 1 : 3;
    for (let k = 0; k < lanes; k++) {
      const [mid, amp] = alt ? [48, 36] : [20 + k * 28, 11];
      c.rect(0, mid, W, 1, p[3]);
      const [a, b] = [r() * 6, 0.05 + r() * 0.05];
      for (let x = 4; x < W - 4; x += 3) {
        const env = Math.abs(Math.sin(x * b + a)) * (0.4 + r() * 0.6);
        const h = Math.max(1, Math.round(env * amp));
        c.rect(x, mid - h, 2, h * 2 + 1, [p[5], p[4], p[3]][k]);
      }
    }
  },
  hud(c, r, p, alt) {
    c.sky([p[2], p[1]]);
    hills(c, r, 70, 8, mix(p[1], p[0], 0.4));
    c.panel(5, 5, 54, 9, p[0], p[4]);
    c.rect(7, 7, 24 + r() * 24, 5, '#e2504c');
    c.panel(5, 16, 44, 7, p[0], p[4]);
    c.rect(7, 18, 14 + r() * 22, 3, p[6]);
    c.disc(108, 20, 15, p[4]);
    c.disc(108, 20, 13, p[1]);
    for (let i = 0; i < 5; i++) c.rect(99 + r() * 18, 12 + r() * 16, 2, 2, p[5]);
    const n = alt ? 4 : 6;
    for (let i = 0; i < n; i++) {
      c.panel(64 - (n * 17) / 2 + i * 17, 74, 15, 15, i === 1 ? p[3] : p[2], i === 1 ? p[5] : p[4]);
      c.sprite(ICONS[i % ICONS.length], 67.5 - (n * 17) / 2 + i * 17, 77, {
        o: p[0],
        l: p[4],
        m: p[6],
        d: p[3],
        g: p[3],
        y: p[5],
        r: '#e2504c',
      });
    }
    c.rect(63, 40, 2, 5, p[5]);
    c.rect(63, 50, 2, 5, p[5]);
    c.rect(56, 47, 5, 2, p[5]);
    c.rect(67, 47, 5, 2, p[5]);
  },
  menus(c, r, p, alt) {
    c.sky([p[2], p[1]]);
    c.panel(20, 7, 88, 82, p[4], p[0]);
    c.panel(23, 10, 82, 13, p[3], p[0]);
    c.rect(44, 15, 40, 3, '#ffffff');
    for (let i = 0; i < 4; i++) {
      const y = 28 + i * 14;
      if (alt) {
        c.rect(30, y + 3, 26, 3, p[2]);
        c.panel(62, y + 1, 36, 7, p[1], p[0]);
        c.rect(64, y + 3, 6 + r() * 26, 3, p[5]);
      } else {
        const on = i === Math.floor(r() * 2);
        c.panel(34, y, 60, 11, on ? p[5] : p[6], p[0]);
        c.rect(46, y + 4, 22 + r() * 14, 3, on ? p[0] : '#ffffff');
      }
    }
  },
  scripts(c, r, p, alt) {
    c.sky([p[3], p[2]]);
    c.panel(10, 8, 108, 80, p[1], p[0]);
    c.rect(11, 9, 106, 8, p[2]);
    ['#e2504c', p[5], '#55c07a'].forEach((k, i) => c.rect(15 + i * 6, 11, 4, 4, k));
    let depth = 0;
    for (let i = 0; i < 11; i++) {
      const y = 22 + i * 6;
      c.rect(14, y, 3, 2, p[3]);
      let x = 22 + depth * 7;
      for (let k = 0; k < 1 + r() * 3 && x < 100; k++) {
        const w = 6 + r() * 18;
        c.rect(x, y, Math.min(w, 112 - x), 3, [p[4], p[5], p[6], '#ff9ac2'][Math.floor(r() * 4)]);
        x += w + 4;
      }
      depth = Math.max(0, Math.min(3, depth + Math.floor(r() * 3) - 1));
    }
    if (alt) {
      c.panel(74, 54, 48, 36, p[4], p[0]);
      c.poly(
        [
          [90, 62],
          [90, 82],
          [108, 72],
        ],
        p[3],
      );
    }
  },
  shaders(c, r, p, alt) {
    const [a, b] = [r() * 6, r() * 6];
    const colors = [p[1], p[2], p[6], p[3], p[4], p[5]];
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const d = Math.hypot(x - 64, y - 48);
        const v = alt
          ? Math.sin(d / 7 + a) + Math.sin(x / 13 + b)
          : Math.sin(x / 11 + a + Math.sin(y / 9) * 1.4) + Math.sin(y / 8 + b);
        const t = ((v + 2) / 4) * (colors.length - 1);
        const i = Math.min(colors.length - 2, Math.floor(t));
        c.dot(x, y, t - i > (bayer[(y % 4) * 4 + (x % 4)] + 0.5) / 16 ? colors[i + 1] : colors[i]);
      }
  },
  'gameplay-mods'(c, r, p, alt, item) {
    if (/boat/i.test(item.title)) return SCENES.vehicles(c, r, p, alt, item);
    if (/season/i.test(item.title)) return SCENES.backgrounds(c, r, p, alt, item);
    if (/nova/i.test(item.title)) {
      SCENES.vehicles(c, r, p, alt, item);
      for (let i = 0; i < 90; i++) {
        const [x, y] = [r() * W, r() * H];
        c.rect(x, y, 1, 4, p[4]);
      }
      return;
    }
    if (/starhold/i.test(item.title)) {
      c.sky([p[0], p[1], p[2]]);
      stars(c, r, '#ffffff', 90);
      c.disc(96, 28, 17, p[3]);
      c.disc(91, 23, 9, p[4]);
      c.poly(
        [
          [20, 62],
          [46, 48],
          [84, 56],
          [96, 64],
          [84, 70],
          [40, 74],
        ],
        '#8b90a8',
      );
      c.poly(
        [
          [44, 50],
          [54, 34],
          [62, 52],
        ],
        p[6],
      );
      c.rect(66, 58, 12, 4, p[5]);
      for (let i = 0; i < 9; i++) c.rect(r() * 40, 60 + r() * 30, 3, 3, '#8b90a8');
      return;
    }
    c.sky([p[6], p[4]]);
    for (let tx = 0; tx < 8; tx++) block(c, tx * 16, 80, 16, p);
    const x = alt ? 64 : 44;
    c.poly(
      [
        [x - 13, 80],
        [x - 8, 36],
        [x + 8, 36],
        [x + 13, 80],
      ],
      '#f0e2c4',
    );
    c.poly(
      [
        [x - 11, 37],
        [x, 22],
        [x + 11, 37],
      ],
      '#b8502f',
    );
    c.rect(x - 4, 66, 8, 14, p[0]);
    for (let k = 0; k < 4; k++) {
      const t = (k * Math.PI) / 2 + (alt ? 0.3 : 0.78);
      for (let i = 4; i < 27; i++)
        c.rect(
          x + Math.cos(t) * i - 1,
          40 + Math.sin(t) * i - 1,
          3,
          3,
          i % 5 === 0 ? p[0] : '#ffffff',
        );
    }
    c.disc(x, 40, 3, p[5]);
    for (let i = 0; i < (alt ? 2 : 4); i++)
      block(c, 80 + (i % 3) * 14, 66 - Math.floor(i / 3) * 14, 14, p);
  },
  'cosmetic-mods'(c, r, p, alt, item) {
    c.sky([p[1], p[2], p[3]]);
    if (/nova/i.test(item.title)) {
      for (let k = 0; k < (alt ? 1 : 3); k++) {
        const [y, s] = alt ? [24, 1.6] : [8 + k * 29, 0.9];
        const x = alt ? 14 : 30;
        const color = [p[3], p[5], p[6]][k];
        c.poly(
          [
            [x, y + 14 * s],
            [x + 14 * s, y + 4 * s],
            [x + 48 * s, y + 3 * s],
            [x + 66 * s, y + 13 * s],
            [x + 60 * s, y + 22 * s],
            [x + 3 * s, y + 22 * s],
          ],
          color,
        );
        c.poly(
          [
            [x + 30 * s, y + 3 * s],
            [x + 36 * s, y + 3 * s],
            [x + 28 * s, y + 22 * s],
            [x + 20 * s, y + 22 * s],
          ],
          '#ffffff',
        );
        for (const w of [14, 50]) c.disc(x + w * s, y + 22 * s, Math.round(5 * s), p[0]);
      }
      return;
    }
    c.disc(64, 46, 38, mix(p[3], p[5], 0.35));
    const [x, s] = [64, alt ? 1.3 : 1];
    c.poly(
      [
        [x - 34 * s, 92],
        [x - 26 * s, 64],
        [x + 26 * s, 64],
        [x + 34 * s, 92],
      ],
      '#59607c',
    );
    c.poly(
      [
        [x - 17 * s, 30],
        [x, 12],
        [x + 17 * s, 30],
        [x + 15 * s, 62],
        [x, 72],
        [x - 15 * s, 62],
      ],
      '#9aa3bf',
    );
    c.poly(
      [
        [x, 12],
        [x + 17 * s, 30],
        [x + 15 * s, 62],
        [x, 72],
      ],
      '#6c7594',
    );
    c.rect(x - 13 * s, 38, 26 * s, 5, p[0]);
    c.rect(x - 1, 43, 3, 20, p[0]);
    c.rect(x - 9 * s, 39, 4, 2, p[5]);
    c.rect(x + 6 * s, 39, 4, 2, p[5]);
    c.poly(
      [
        [x - 3, 13],
        [x + 12, 2],
        [x + 26, 8],
        [x + 10, 14],
      ],
      '#e2504c',
    );
  },
};

// ---------- output ----------

mkdirSync(OUT, { recursive: true });
for (const file of readdirSync(OUT)) if (file.endsWith('.webp')) rmSync(OUT + file);

const save = (canvas, file) =>
  sharp(canvas.data, { raw: { width: W, height: H, channels: 3 } })
    .resize(W * SCALE, H * SCALE, { kernel: 'nearest' })
    .webp({ lossless: true })
    .toFile(OUT + file);

const names = Object.keys(PALETTES);
const jobs = demoProducts().flatMap((item, index) => {
  const word = BY_WORD.find(([pattern]) => pattern.test(item.title))?.[1];
  const palette = PALETTES[word ?? names[(index * 3) % names.length]];
  return item.images.map(async (path, view) => {
    const canvas = new Canvas();
    SCENES[item.subcategory](canvas, random(item.slug + view), palette, view === 1, item);
    await save(canvas, path.split('/').pop());
  });
});
// Plain covers that a creator can pick when they have no picture yet (see ProductForm.tsx).
[
  ['violet', 5],
  ['sea', 2],
  ['ember', 0],
  ['moss', 7],
].forEach(([name, icon], i) => {
  const p = PALETTES[name];
  const canvas = new Canvas();
  canvas.sky([p[1], p[2], p[3]]);
  stars(canvas, random(name), p[4], 30);
  const colors = { o: p[0], l: p[4], m: p[6], d: p[2], g: p[3], y: p[5], r: '#e2504c' };
  canvas.sprite(ICONS[icon], 40, 24, colors, 6);
  jobs.push(save(canvas, `cover-${i + 1}.webp`));
});
await Promise.all(jobs);
console.log(`${jobs.length} covers drawn`);
