/** Ready-made file(s), or custom work made to order. */
export const LISTING_TYPES = ['asset', 'commission'] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

/** Fixed paid price, free indie release, or pay-what-you-want (BIZ-14). */
export const PRICING_MODES = ['fixed', 'free', 'pwyw'] as const;
export type PricingMode = (typeof PRICING_MODES)[number];

/** What the buyer may do with the work. */
export const LICENSES = ['personal', 'commercial'] as const;
export type License = (typeof LICENSES)[number];

/** Whether AI tools were used to make it. Sellers must say, and buyers see the answer. */
export const AI_USES = ['none', 'assisted', 'generated'] as const;
export type AiUse = (typeof AI_USES)[number];

/** `any` means the files are not tied to one engine (images, sound, plain models). */
export const ENGINES = ['any', 'godot', 'unity', 'unreal', 'gamemaker', 'rpg-maker'] as const;
export type Engine = (typeof ENGINES)[number];

export const ENGINE_NAMES: Record<Engine, string> = {
  any: 'Any engine',
  godot: 'Godot',
  unity: 'Unity',
  unreal: 'Unreal Engine',
  gamemaker: 'GameMaker',
  'rpg-maker': 'RPG Maker',
};

/**
 * Games whose publisher permits paid mods. The catalog refuses a mod for any other game.
 * These games are invented for the demo. Before adding a real one, read the publisher's current
 * rules and put the link in `source`.
 */
export const APPROVED_GAMES: { slug: string; name: string; source: string }[] = [
  { slug: 'blockhaven', name: 'Blockhaven', source: 'Invented for the demo' },
  { slug: 'emberfall-online', name: 'Emberfall Online', source: 'Invented for the demo' },
  { slug: 'starhold-frontier', name: 'Starhold Frontier', source: 'Invented for the demo' },
  { slug: 'drift-nova', name: 'Drift Nova', source: 'Invented for the demo' },
];

export const gameName = (slug: string) => APPROVED_GAMES.find((g) => g.slug === slug)?.name ?? slug;

export const MODS_CATEGORY = 'mods';
export const MAX_DELIVERY_DAYS = 90;
export const MAX_REVISIONS = 10;

export interface ListingDetails {
  license: License;
  engines: Engine[];
  /** File formats the buyer receives, e.g. PNG, WAV. */
  formats: string[];
  aiUse: AiUse;
  /** Approved game, for mods only. */
  game: string | null;
  /** Commissions only. */
  deliveryDays: number | null;
  /** Rounds of changes included in the price, commissions only. */
  revisions: number | null;
}

/** Rules that depend on several fields at once. Returns what is wrong, or null. */
export function listingProblem(
  type: ListingType,
  category: string,
  details: ListingDetails,
): string | null {
  if (category === MODS_CATEGORY) {
    if (!details.game) return 'Choose the game this mod is for';
    if (!APPROVED_GAMES.some((g) => g.slug === details.game))
      return 'Mods can only be sold for games on the approved list';
  } else if (details.game) {
    return 'Only mods can name a game';
  }
  const { deliveryDays, revisions } = details;
  if (type === 'commission') {
    if (
      typeof deliveryDays !== 'number' ||
      !Number.isInteger(deliveryDays) ||
      deliveryDays < 1 ||
      deliveryDays > MAX_DELIVERY_DAYS
    )
      return `Delivery time must be between 1 and ${MAX_DELIVERY_DAYS} days`;
    if (
      typeof revisions !== 'number' ||
      !Number.isInteger(revisions) ||
      revisions < 0 ||
      revisions > MAX_REVISIONS
    )
      return `Revisions must be between 0 and ${MAX_REVISIONS}`;
  } else if (deliveryDays !== null || revisions !== null) {
    return 'Only commissions have a delivery time and revisions';
  }
  return null;
}

/** Where digital work is delivered, and what a commission should be. */
export interface Delivery {
  email: string;
  brief?: string;
}

export const MIN_BRIEF_LENGTH = 20;
export const MAX_BRIEF_LENGTH = 2000;
