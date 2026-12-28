import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { isProduction } from '@arcedia/service-kit';
import { CONFIG, type IdentityConfig } from '../config.js';

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
  picture?: string;
}

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const CALLBACK_PATH = '/api/auth/google/callback';

/** OAuth 2.0 authorization-code + PKCE (S256) flow with Google, done server side. */
@Injectable()
export class GoogleService {
  constructor(@Inject(CONFIG) private readonly config: IdentityConfig) {}

  get enabled() {
    return Boolean(this.config.googleClientId && this.config.googleClientSecret);
  }

  /** Rejects arbitrary redirect URIs to prevent open-redirect / code interception (RFC 9700). */
  assertAllowedRedirectUri(redirectUri: string): string {
    let parsed: URL;
    try {
      parsed = new URL(redirectUri);
    } catch {
      throw new BadRequestException('Invalid redirect URI');
    }
    if (isProduction() && parsed.protocol !== 'https:') {
      throw new BadRequestException('HTTPS redirect URI required in production');
    }
    if (parsed.pathname !== CALLBACK_PATH || parsed.search || parsed.hash) {
      throw new BadRequestException('Redirect URI not allowed');
    }
    const normalized = parsed.toString();
    const allowlist = new Set<string>();
    const addAllowed = (candidate: string) => {
      try {
        allowlist.add(new URL(candidate).toString());
      } catch {
        // Ignore malformed configuration entries
      }
    };
    for (const uri of this.config.googleRedirectUris) addAllowed(uri);
    if (this.config.siteUrl) addAllowed(`${this.config.siteUrl}${CALLBACK_PATH}`);
    for (const origin of this.config.corsOrigins ?? []) {
      addAllowed(`${origin.replace(/\/$/, '')}${CALLBACK_PATH}`);
    }
    if (!isProduction()) {
      const localHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (parsed.protocol === 'http:' && localHost) return normalized;
    }
    if (allowlist.has(normalized)) return normalized;
    throw new BadRequestException('Redirect URI not allowed');
  }

  authorizationUrl(redirectUri: string, state: string, codeChallenge?: string) {
    if (!this.enabled) throw new ServiceUnavailableException('Google sign-in is not configured');
    const safeRedirect = this.assertAllowedRedirectUri(redirectUri);
    const params = new URLSearchParams({
      client_id: this.config.googleClientId!,
      redirect_uri: safeRedirect,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
      ...(codeChallenge && {
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      }),
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  }

  async exchange(code: string, redirectUri: string, codeVerifier?: string): Promise<GoogleProfile> {
    if (!this.enabled) throw new ServiceUnavailableException('Google sign-in is not configured');
    const safeRedirect = this.assertAllowedRedirectUri(redirectUri);
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.config.googleClientId!,
        client_secret: this.config.googleClientSecret!,
        redirect_uri: safeRedirect,
        grant_type: 'authorization_code',
        ...(codeVerifier && { code_verifier: codeVerifier }),
      }),
      signal: AbortSignal.timeout(8000),
    });
    const body = (await response.json()) as { id_token?: string; error_description?: string };
    if (!response.ok || !body.id_token) {
      throw new BadRequestException(body.error_description ?? 'Google sign-in failed');
    }
    const { payload } = await jwtVerify(body.id_token, GOOGLE_JWKS, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: this.config.googleClientId,
    });
    if (!payload.email || payload.email_verified !== true) {
      throw new BadRequestException('Google account email is not verified');
    }
    return {
      sub: payload.sub!,
      email: String(payload.email),
      name: String(payload.name ?? payload.email),
      picture: payload.picture as string | undefined,
    };
  }
}
