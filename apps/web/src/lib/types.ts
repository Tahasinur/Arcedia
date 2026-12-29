import type {
  Currency,
  Delivery,
  License,
  ListingDetails,
  ListingType,
  PricingMode,
  Role,
  StoreSocialLinks,
  TradeActor,
  TradeFileKind,
  TradeMilestone,
  TradeMove,
  TradeState,
  VerifiedTier,
} from '@arcedia/contracts';

export type Localized = { en: string; es: string };

export interface ProductSummary {
  id: string;
  slug: string;
  title: string;
  listingType: ListingType;
  details: ListingDetails;
  category: string;
  image: string | null;
  price: number;
  compareAt: number | null;
  currency: Currency;
  pricingMode?: PricingMode;
  bundleCount?: number;
  rating: { avg: number; count: number };
  store: { id: string; name: string; slug: string };
  inStock: boolean;
}

export interface Variant {
  sku: string;
  options: Record<string, string>;
  stock: number;
}

export interface ProductPreviews {
  audioUrl?: string | null;
  model3dUrl?: string | null;
  videoUrl?: string | null;
}

export interface VersionEntry {
  version: string;
  changelog: string;
  releasedAt: string;
}

export interface ProductDetail extends ProductSummary {
  description: string;
  subcategory?: string;
  tags: string[];
  images: string[];
  previews?: ProductPreviews;
  assetVersion?: string;
  versionHistory?: VersionEntry[];
  addons?: { name: string; priceUsd: number }[];
  extraRevisionPriceUsd?: number | null;
  requireAcceptance?: boolean;
  bundleProductIds?: string[];
  options: { name: string; values: string[] }[];
  variants: Variant[];
  salesCount: number;
  store: ProductSummary['store'] & { city?: string; logoUrl?: string | null; accentColor?: string };
}

export interface Category {
  slug: string;
  name: Localized;
  icon: string;
  count: number;
  subcategories: { slug: string; name: Localized; count: number }[];
}

export interface Facet {
  slug: string;
  count: number;
}

export interface SearchResult {
  items: ProductSummary[];
  total: number;
  page: number;
  pages: number;
  currency: Currency;
  facets: {
    categories: Facet[];
    types: Facet[];
    engines: Facet[];
    games: Facet[];
    licenses: Facet[];
    price: { min: number; max: number } | null;
  };
}

export interface StoreSummary {
  id: string;
  name: string;
  slug: string;
  description: string;
  city: string;
  logoUrl: string | null;
  accentColor: string;
  vacationMode?: boolean;
  pauseCommissions?: boolean;
  maxCommissionSlots?: number;
  socialLinks?: StoreSocialLinks;
  verifiedTier?: VerifiedTier;
  completedTradesCount?: number;
  ownerName?: string;
  createdAt?: string;
}

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  locale: string;
  currency: Currency;
  roles: Role[];
  totpEnabled: boolean;
  emailVerified?: boolean;
  store: { id: string; slug: string; name: string } | null;
}

export interface HomeData {
  currency: Currency;
  categories: Category[];
  bestSellers: ProductSummary[];
  deals: ProductSummary[];
  newArrivals: ProductSummary[];
  commissions: ProductSummary[];
  stores: StoreSummary[];
}

export interface CartLine {
  productId: string;
  sku: string;
  title: string;
  image: string | null;
  options: Record<string, string>;
  listingType: ListingType;
  quantity: number;
  unitPrice: number;
  total: number;
  available: boolean;
  stock: number;
  brief?: string | null;
  referenceUrls?: string[];
}

export interface CartStore {
  storeId: string;
  storeName: string;
  lines: CartLine[];
  subtotal: number;
}

export interface CartView {
  currency: 'BDT' | 'USD';
  stores: CartStore[];
  unavailable: { productId: string; sku: string; reason: string }[];
  needsBrief: boolean;
  subtotal: number;
  couponCode?: string | null;
  discount?: number;
  tax?: number;
  count: number;
  total?: number;
}

export interface OrderLineView {
  id: number;
  productId: string;
  sku: string;
  title: string;
  image: string | null;
  options: Record<string, string>;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface SellerOrderView {
  id: string;
  storeId: string;
  storeName: string;
  status: string;
  subtotal: number;
  total: number;
  commission: number;
  refunded: number;
  lines: OrderLineView[];
}

export interface OrderView {
  id: string;
  number: number;
  status: string;
  currency: 'BDT' | 'USD';
  subtotal: number;
  total: number;
  cancelReason: string | null;
  /** Sellers do not get the buyer's email. */
  delivery: Partial<Delivery>;
  createdAt: string;
  paymentDeadline: string;
  sellerOrders: SellerOrderView[];
  history: {
    id: number;
    status: string;
    note: string | null;
    at: string;
    sellerOrderId: string | null;
  }[];
}

export interface TradeEventView {
  reason: TradeMove;
  actor: TradeActor;
  at: string;
  note?: string | null;
}

export type TradeAction =
  | 'accept_commission'
  | 'decline_commission'
  | 'deliver'
  | 'request_changes'
  | 'approve'
  | 'dispute';

export interface TradeFileItem {
  id: string;
  tradeId: string;
  deliveryId: string | null;
  kind: TradeFileKind;
  filename: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  scanStatus: string;
  watermarked: boolean;
  createdAt: string;
  locked: boolean;
}

export interface LibraryItem {
  tradeId: string;
  reference: string;
  orderId: string;
  orderNumber: number;
  productId: string;
  title: string;
  image: string | null;
  type: ListingType;
  state: TradeState;
  storeName: string;
  license: License;
  assetVersion: string;
  updatedAt: string;
  files: { id: string; filename: string; sizeBytes: number; sha256: string; createdAt: string }[];
}

export interface TradeView {
  id: string;
  reference: string;
  orderId: string;
  orderNumber: number;
  sellerOrderId: string;
  title: string;
  image: string | null;
  quantity: number;
  type: ListingType;
  buyerName: string;
  storeName: string;
  amount: number;
  refundAmount: number;
  currency: 'BDT' | 'USD';
  state: TradeState;
  brief: string | null;
  referenceUrls?: string[];
  license?: License;
  assetVersion?: string | null;
  revisionsLeft: number;
  acceptBy?: string | null;
  deliverBy: string | null;
  reviewUntil: string | null;
  extensionDays?: number | null;
  extensionReason?: string | null;
  cancelRequestedBy?: 'buyer' | 'seller' | null;
  cancelReason?: string | null;
  milestones?: TradeMilestone[];
  tipAmount?: number;
  settledAt: string | null;
}

export interface TradeDetail extends TradeView {
  viewerRole: 'buyer' | 'seller' | 'admin';
  allowed: TradeAction[];
  disputeId: string | null;
  events: TradeEventView[];
}

export interface TrackingView {
  reference: string;
  storeName: string;
  state: TradeState;
  deadline: string | null;
  events: TradeEventView[];
}

export interface DisputeView {
  id: string;
  tradeId: string;
  orderId: string;
  sellerOrderId: string;
  reason: string;
  description: string;
  requestedAmount: number;
  maxAmount: number;
  currency: 'BDT' | 'USD';
  status: 'open' | 'seller_rejected' | 'escalated' | 'resolved';
  resolution: 'refund' | 'partial_refund' | 'rejected' | null;
  refundAmount: number | null;
  sellerDeadline: string;
  createdAt: string;
  viewerRole?: 'buyer' | 'seller' | 'admin';
  messages?: { id: number; authorRole: string; text: string; at: string }[];
}
