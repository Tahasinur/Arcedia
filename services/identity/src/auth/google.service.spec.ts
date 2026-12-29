import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { config } from '../config.js';
import { GoogleService } from './google.service.js';

describe('GoogleService OAuth perimeter (SEC-05)', () => {
  const svc = new GoogleService({
    ...config(),
    googleClientId: 'cid.apps.googleusercontent.com',
    googleClientSecret: 'csecret',
    googleRedirectUris: ['https://arcedia.example/api/auth/google/callback'],
    siteUrl: 'https://shop.arcedia.example',
  });

  it('embeds PKCE S256 challenge and allows configured/local callback URIs', () => {
    const url = new URL(
      svc.authorizationUrl(
        'https://arcedia.example/api/auth/google/callback',
        'state123456',
        'A'.repeat(43),
      ),
    );
    expect(url.searchParams.get('code_challenge')).toBe('A'.repeat(43));
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://arcedia.example/api/auth/google/callback',
    );
    expect(() =>
      svc.authorizationUrl('https://shop.arcedia.example/api/auth/google/callback', 'state123456'),
    ).not.toThrow();
  });

  it('rejects unlisted origins, extra paths, and query strings on redirectUri', () => {
    for (const bad of [
      'https://evil.example/api/auth/google/callback',
      'https://arcedia.example/api/auth/google/callback?next=https://evil.example',
      'https://arcedia.example/other',
      'not-a-url',
    ]) {
      expect(() => svc.authorizationUrl(bad, 'state123456', 'A'.repeat(43)), bad).toThrow(
        BadRequestException,
      );
    }
  });

  it('enforces HTTPS redirect URIs in production even if http is configured (SEC-05)', () => {
    const base = config();
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodSvc = new GoogleService({
        ...base,
        googleClientId: 'cid',
        googleClientSecret: 'csecret',
        googleRedirectUris: ['http://arcedia.example/api/auth/google/callback'],
        corsOrigins: ['https://arcedia-7u3.pages.dev'],
      });
      expect(() =>
        prodSvc.authorizationUrl(
          'http://arcedia.example/api/auth/google/callback',
          'state123456',
          'A'.repeat(43),
        ),
      ).toThrow(BadRequestException);
      expect(() =>
        prodSvc.authorizationUrl(
          'https://ARCEDIA-7U3.pages.dev:443/api/auth/google/callback',
          'state123456',
          'A'.repeat(43),
        ),
      ).not.toThrow();
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
});
