import { demoId } from './ids.js';

/** Password for every demo account (shown on the login page). */
export const DEMO_PASSWORD = 'Arcedia2026!';

export interface DemoUser {
  id: string;
  email: string;
  name: string;
  roles: ('buyer' | 'seller' | 'admin')[];
  locale: 'es' | 'en';
}

export interface DemoStore {
  id: string;
  ownerId: string;
  slug: string;
  name: string;
  city: string;
  description: { en: string; es: string };
  accent: string;
}

const user = (key: string, name: string, roles: DemoUser['roles']): DemoUser => ({
  id: demoId('user', key),
  email: `${key}@arcedia.dev`,
  name,
  roles,
  locale: 'en',
});

export const ADMIN = user('admin', 'Arcedia Admin', ['buyer', 'admin']);
export const BUYERS = [
  user('maya', 'Maya Chen', ['buyer']),
  user('leo', 'Leo Martins', ['buyer']),
  user('sofia', 'Sofia Reyes', ['buyer']),
];

const creator = (
  slug: string,
  name: string,
  [ownerKey, ownerName]: [string, string],
  city: string,
  accent: string,
  en: string,
  es: string,
) => ({
  store: {
    id: demoId('store', slug),
    ownerId: demoId('user', ownerKey),
    slug,
    name,
    city,
    accent,
    description: { en, es },
  } satisfies DemoStore,
  owner: user(ownerKey, ownerName, ['buyer', 'seller']),
});

/** Invented creators; any resemblance to a real studio is accidental. */
const CREATORS = [
  creator(
    'pixel-foundry',
    'Pixel Foundry',
    ['nora', 'Nora Lindqvist'],
    'Gothenburg',
    '#8246c1',
    'Hand-placed pixel art: tilesets, sprites and icons that share one palette.',
    'Pixel art hecho a mano: tilesets, sprites e iconos con una misma paleta.',
  ),
  creator(
    'forge-and-fable',
    'Forge & Fable',
    ['omar', 'Omar Haddad'],
    'Amman',
    '#c2410c',
    'Mods that add new things to do, tested against the current game version.',
    'Mods con contenido nuevo, probados con la versión actual del juego.',
  ),
  creator(
    'mapwright',
    'Mapwright',
    ['elena', 'Elena Petrova'],
    'Sofia',
    '#15803d',
    'Levels and world maps, playtested with real players before release.',
    'Niveles y mapas probados con jugadores antes de publicarse.',
  ),
  creator(
    'inkwell-portraits',
    'Inkwell Portraits',
    ['priya', 'Priya Nair'],
    'Kochi',
    '#be185d',
    'Character portraits and painted backgrounds for story games.',
    'Retratos y fondos pintados para juegos narrativos.',
  ),
  creator(
    'low-tide-studio',
    'Low Tide Studio',
    ['kofi', 'Kofi Mensah'],
    'Accra',
    '#1e86ae',
    'Low-poly models with clean topology and one shared texture.',
    'Modelos low-poly con topología limpia y una sola textura.',
  ),
  creator(
    'chiptune-harbor',
    'Chiptune Harbor',
    ['yuki', 'Yuki Tanabe'],
    'Kobe',
    '#4f46e5',
    'Game music and sound effects, recorded and mixed to loop cleanly.',
    'Música y efectos de sonido que se repiten sin cortes.',
  ),
  creator(
    'glass-button',
    'Glass Button',
    ['tomas', 'Tomás Rivera'],
    'Valparaíso',
    '#0f766e',
    'Menus and in-game displays that stay readable on small screens.',
    'Menús e interfaces legibles también en pantallas pequeñas.',
  ),
  creator(
    'tiny-scripts',
    'Tiny Scripts',
    ['hannah', 'Hannah Weiss'],
    'Leipzig',
    '#a16207',
    'Small, documented scripts and shaders. Every one ships with an example scene.',
    'Scripts y shaders pequeños y documentados, con escena de ejemplo.',
  ),
];

export const STORES: DemoStore[] = CREATORS.map((c) => c.store);
export const SELLERS: DemoUser[] = CREATORS.map((c) => c.owner);
export const USERS: DemoUser[] = [ADMIN, ...BUYERS, ...SELLERS];

export function storeBySlug(slug: string): DemoStore {
  const found = STORES.find((s) => s.slug === slug);
  if (!found) throw new Error(`Unknown store ${slug}`);
  return found;
}
