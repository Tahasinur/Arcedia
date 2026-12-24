import type { ListingDetails, ListingType } from '@arcedia/contracts';
import { parentCategory } from './categories.js';
import { demoId } from './ids.js';
import { RAW_LISTINGS, type RawListing } from './listings.js';
import { storeBySlug } from './people.js';
import { prng } from './random.js';

export interface DemoVariant {
  sku: string;
  options: Record<string, string>;
  stock: number;
}

export interface DemoProduct {
  id: string;
  storeId: string;
  slug: string;
  title: string;
  description: string;
  listingType: ListingType;
  details: ListingDetails;
  category: string;
  subcategory: string;
  tags: string[];
  /** Paths served by the web app; drawn by scripts/listing-art.mjs. */
  images: string[];
  /** Price in USD cents. */
  priceUsd: number;
  /** Previous price when the listing is on sale. */
  compareAtUsd: number | null;
  options: { name: string; values: string[] }[];
  variants: DemoVariant[];
  salesCount: number;
  createdAt: string;
}

export interface DemoReview {
  id: string;
  productId: string;
  storeId: string;
  rating: number;
  comment: string;
  authorName: string;
  createdAt: string;
}

const DAY = 86_400_000;
const FIRST_LISTING = Date.UTC(2026, 2, 2);

const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-');

export function demoProducts(): DemoProduct[] {
  return RAW_LISTINGS.map((l, index) => {
    const slug = slugify(l.title);
    return {
      id: demoId('product', slug),
      storeId: storeBySlug(l.store).id,
      slug,
      title: l.title,
      description: l.description,
      listingType: l.type,
      details: {
        license: l.license,
        engines: l.engines,
        formats: l.formats,
        aiUse: l.aiUse,
        game: l.game,
        deliveryDays: l.days,
        revisions: l.revisions,
      },
      category: parentCategory(l.subcategory).slug,
      subcategory: l.subcategory,
      tags: l.tags,
      images: [`/listings/${slug}.webp`, `/listings/${slug}-2.webp`],
      priceUsd: l.price * 100,
      compareAtUsd: l.was ? l.was * 100 : null,
      options: [],
      variants: [{ sku: slug.toUpperCase().slice(0, 40), options: {}, stock: l.stock }],
      salesCount: l.type === 'commission' ? 3 + ((index * 7) % 19) : 12 + ((index * 53) % 170),
      // Mixes the creators, so "newest" does not list one store at a time.
      createdAt: new Date(FIRST_LISTING + ((index * 27) % 64) * 4.5 * DAY).toISOString(),
    };
  });
}

const AUTHORS = [
  'Ana P.',
  'Ben O.',
  'Chloe D.',
  'Dmitri S.',
  'Esther K.',
  'Farid N.',
  'Grace L.',
  'Hugo B.',
  'Ines M.',
  'Jonas W.',
  'Kemi A.',
  'Lucia F.',
];

/** What buyers say, by rating. Commissions and assets are judged on different things. */
const COMMENTS: Record<RawListing['type'], Record<number, string[]>> = {
  asset: {
    5: [
      'Exactly as described. I had it in my project ten minutes after downloading.',
      'Well organized files and clear names. That alone saved me an hour.',
      'Better than the preview. I will buy from this creator again.',
      'I asked a question before buying and got an answer the same day.',
    ],
    4: [
      'Good work. A few more variations would have made it perfect.',
      'Does what it says. The instructions could be longer.',
      'Great quality, but I had to rename some files to fit my project.',
    ],
    3: [
      'Usable, but I changed the colors to match the rest of my game.',
      'Fine for a prototype. I expected a little more for the price.',
    ],
    2: ['It works, but setting it up took me a full evening.'],
  },
  commission: {
    5: [
      'Listened to what I needed and showed me a sketch first. Finished two days early.',
      'The first version was already close, and the changes were done quickly.',
      'Felt like working with a teammate. My game looks better for it.',
    ],
    4: [
      'Very good result. It arrived on the last day, but it arrived.',
      'Happy with it. I should have written a clearer brief.',
    ],
    3: ['Good quality, but we needed both revisions to get there.'],
    2: ['The result was fine in the end, but updates were slow.'],
  },
};

const RATING_MIX = [5, 5, 4, 5, 4, 3, 5, 4, 5, 2];

/** Between zero and six reviews per listing, the same ones every time. */
export function demoReviews(): DemoReview[] {
  const random = prng(1005);
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  return demoProducts().flatMap((p, index) => {
    const count = p.listingType === 'commission' ? index % 4 : 1 + ((index * 5) % 6);
    return Array.from({ length: count }, (_, i): DemoReview => {
      const rating = pick(RATING_MIX);
      const listed = new Date(p.createdAt).getTime();
      return {
        id: demoId('review', `${p.slug}-${i}`),
        productId: p.id,
        storeId: p.storeId,
        rating,
        comment: pick(COMMENTS[p.listingType][rating]),
        authorName: AUTHORS[(index * 3 + i) % AUTHORS.length],
        createdAt: new Date(listed + (4 + i * 2 + random()) * DAY).toISOString(),
      };
    });
  });
}
