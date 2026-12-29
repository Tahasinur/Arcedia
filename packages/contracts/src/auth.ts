export const ROLES = ['buyer', 'seller', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const VERIFIED_TIERS = ['none', 'verified', 'partner'] as const;
export type VerifiedTier = (typeof VERIFIED_TIERS)[number];

/** Claims carried by the access token issued by the identity service. */
export interface AccessTokenClaims {
  sub: string;
  email: string;
  name: string;
  roles: Role[];
  /** Whether the user has confirmed ownership of their email address (BIZ-09). */
  emailVerified?: boolean;
  /** Present when the user owns a store. */
  storeId?: string;
  /** Profile photo URL, when the user has one. */
  picture?: string;
}

export const JWT_ISSUER = 'arcedia-identity';
export const JWT_AUDIENCE = 'arcedia';
