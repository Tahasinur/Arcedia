export interface Names {
  en: string;
  es: string;
}

export interface DemoCategory {
  slug: string;
  name: Names;
  icon: string;
  subcategories: string[];
}

export const CATEGORIES: DemoCategory[] = [
  {
    slug: 'mods',
    name: { en: 'Mods', es: 'Mods' },
    icon: 'puzzle',
    subcategories: ['gameplay-mods', 'cosmetic-mods'],
  },
  {
    slug: 'maps',
    name: { en: 'Maps and levels', es: 'Mapas y niveles' },
    icon: 'map',
    subcategories: ['levels', 'worlds'],
  },
  {
    slug: 'characters',
    name: { en: 'Characters', es: 'Personajes' },
    icon: 'user',
    subcategories: ['sprites', 'portraits'],
  },
  {
    slug: 'art-2d',
    name: { en: '2D art', es: 'Arte 2D' },
    icon: 'palette',
    subcategories: ['tilesets', 'icons', 'backgrounds'],
  },
  {
    slug: 'models-3d',
    name: { en: '3D models', es: 'Modelos 3D' },
    icon: 'box',
    subcategories: ['props', 'vehicles', 'environments'],
  },
  {
    slug: 'audio',
    name: { en: 'Music and sound', es: 'Música y sonido' },
    icon: 'music',
    subcategories: ['music', 'sound-effects'],
  },
  {
    slug: 'ui',
    name: { en: 'Interface kits', es: 'Interfaces' },
    icon: 'layout',
    subcategories: ['hud', 'menus'],
  },
  {
    slug: 'tools',
    name: { en: 'Scripts and tools', es: 'Scripts y herramientas' },
    icon: 'code',
    subcategories: ['scripts', 'shaders'],
  },
];

export const SUBCATEGORY_NAMES: Record<string, Names> = {
  'gameplay-mods': { en: 'Gameplay mods', es: 'Mods de juego' },
  'cosmetic-mods': { en: 'Cosmetic mods', es: 'Mods cosméticos' },
  levels: { en: 'Levels', es: 'Niveles' },
  worlds: { en: 'World maps', es: 'Mapas del mundo' },
  sprites: { en: 'Sprites', es: 'Sprites' },
  portraits: { en: 'Portraits', es: 'Retratos' },
  tilesets: { en: 'Tilesets', es: 'Tilesets' },
  icons: { en: 'Icons', es: 'Iconos' },
  backgrounds: { en: 'Backgrounds', es: 'Fondos' },
  props: { en: 'Props', es: 'Objetos' },
  vehicles: { en: 'Vehicles', es: 'Vehículos' },
  environments: { en: 'Environments', es: 'Entornos' },
  music: { en: 'Music', es: 'Música' },
  'sound-effects': { en: 'Sound effects', es: 'Efectos de sonido' },
  hud: { en: 'In-game HUD', es: 'HUD' },
  menus: { en: 'Menus', es: 'Menús' },
  scripts: { en: 'Scripts', es: 'Scripts' },
  shaders: { en: 'Shaders', es: 'Shaders' },
};

export function parentCategory(subcategory: string): DemoCategory {
  const found = CATEGORIES.find((c) => c.subcategories.includes(subcategory));
  if (!found) throw new Error(`Unknown subcategory ${subcategory}`);
  return found;
}
