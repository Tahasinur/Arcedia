// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../../../messages/en.json';
import StorePage from './page';

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: 'en',
      messages,
      namespace: namespace as keyof typeof messages,
    }),
}));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
  currency: async () => 'USD',
  session: async () => null,
  api: async (path: string) => {
    if (path.startsWith('/stores/')) {
      return {
        id: 'store-1',
        name: 'Pixel Foundry',
        slug: 'pixel-foundry',
        description: 'Handcrafted pixel art tilesets.',
        city: 'Dhaka',
        logoUrl: null,
        accentColor: '#8246c1',
        verifiedTier: 'verified',
        completedTradesCount: 12,
        ownerName: 'Nora Lin',
      };
    }
    if (path.startsWith('/products')) {
      return { total: 0, items: [] };
    }
    if (path.startsWith('/follows/')) {
      return { count: 4, following: false };
    }
    return { avg: 4.9, count: 12, replyRate: 0.92 };
  },
}));

describe('StorePage (UIX-01 / TEST-01 regression)', () => {
  it('renders store heading with {name} interpolation and empty state without crashing', async () => {
    const jsx = await StorePage({
      params: Promise.resolve({ locale: 'en', slug: 'pixel-foundry' }),
      searchParams: Promise.resolve({}),
    });
    render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {jsx}
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Pixel Foundry', level: 1 })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Work by Pixel Foundry (0)', level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByText('This creator has no active listings yet.')).toBeInTheDocument();
  });
});
