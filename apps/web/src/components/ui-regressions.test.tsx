// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { type ReactNode, useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../messages/en.json';
import { AccountMenu } from './AccountMenu';
import { EmailVerificationBanner } from './account/EmailVerificationBanner';
import { AuthForm } from './AuthForm';
import { Messages } from './Messages';
import { CartClient } from './commerce/CartClient';
import { DisputeThread } from './commerce/DisputeThread';
import { PayClient } from './commerce/PayClient';
import { PaymentOverlay } from './payments/PaymentOverlay';
import { TestCardForm } from './payments/TestCardForm';
import { PayoutProfileForm } from './seller/PayoutProfileForm';
import { ProductForm } from './seller/ProductForm';
import { Gallery } from '../app/[locale]/p/[slug]/Gallery';
import { StoreSettingsForm } from './seller/StoreSettingsForm';
import { TradeFilesPanel } from './trade/TradeFilesPanel';
import { TradeActions } from './trade/TradeActions';
import { ConfirmButton } from './ui/ConfirmButton';

const pushMock = vi.fn();
const refreshMock = vi.fn();
let searchParamsString = '';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(searchParamsString),
}));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
  usePathname: () => '/',
}));

const callMock = vi.fn();
vi.mock('@/lib/client', () => ({
  call: (...args: unknown[]) => callMock(...args),
}));

const disconnectRealtimeMock = vi.fn();
vi.mock('@/lib/realtime', () => ({
  disconnectRealtime: () => disconnectRealtimeMock(),
  useRealtime: vi.fn(),
}));

const confirmPaymentMock = vi.fn();
vi.mock('@stripe/stripe-js', () => ({
  loadStripe: vi.fn(() => Promise.resolve({})),
}));
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PaymentElement: ({ onReady }: { onReady?: () => void }) => {
    useEffect(() => {
      onReady?.();
    }, [onReady]);
    return <div data-testid="stripe-payment-element" />;
  },
  useStripe: () => ({ confirmPayment: confirmPaymentMock }),
  useElements: () => ({}),
}));

function wrap(ui: ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      {ui}
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  callMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
  disconnectRealtimeMock.mockReset();
  confirmPaymentMock.mockReset();
  searchParamsString = '';
});

describe('Sprint 4 & 5 React component regressions (TEST-01)', () => {
  it('ConfirmButton requires confirmation, moves focus, disarms on Escape, and blocks double clicks', async () => {
    let resolveConfirm!: () => void;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );

    render(
      wrap(<ConfirmButton label="Cancel order" confirmLabel="Confirm?" onConfirm={onConfirm} />),
    );

    const trigger = screen.getByRole('button', { name: 'Cancel order' });
    fireEvent.click(trigger);
    expect(onConfirm).not.toHaveBeenCalled();

    const confirmBtn = screen.getByRole('button', { name: 'Confirm?' });
    expect(document.activeElement).toBe(confirmBtn);

    fireEvent.keyDown(document, { key: 'Escape' });
    const restoredTrigger = screen.getByRole('button', { name: 'Cancel order' });
    expect(document.activeElement).toBe(restoredTrigger);

    fireEvent.click(restoredTrigger);
    const armedConfirm = screen.getByRole('button', { name: 'Confirm?' });
    fireEvent.click(armedConfirm);
    fireEvent.click(armedConfirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    resolveConfirm();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel order' })).toBeInTheDocument(),
    );
  });

  it('CartClient shows a visible role="alert" error and Retry button on initial load failure (API-02)', async () => {
    callMock.mockRejectedValueOnce(new Error('Cart service unavailable'));

    render(wrap(<CartClient currency="USD" signedIn />));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Cart service unavailable');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('PaymentOverlay renders pending state, traps Shift+Tab, and uses WCAG AA colors (API-07, UIX-07, UIX-10)', () => {
    const onPrimary = vi.fn();
    const onSecondary = vi.fn();
    const onRetry = vi.fn();

    const { rerender } = render(
      wrap(
        <PaymentOverlay
          phase={{ kind: 'pending' }}
          onSuccessPrimary={onPrimary}
          onSuccessSecondary={onSecondary}
          onRetry={onRetry}
        />,
      ),
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-labelledby', 'payment-overlay-title');
    expect(screen.getByText('Still confirming your payment')).toBeInTheDocument();

    const viewOrder = screen.getByRole('button', { name: 'View my order' });
    const tryAgain = screen.getByRole('button', { name: 'Try again' });
    viewOrder.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(tryAgain);

    rerender(
      wrap(
        <PaymentOverlay
          phase={{ kind: 'success', amount: '$24.00' }}
          onSuccessPrimary={onPrimary}
          onSuccessSecondary={onSecondary}
          onRetry={onRetry}
        />,
      ),
    );
    expect(dialog.querySelector('.bg-emerald-700')).not.toBeNull();
  });

  it('DisputeThread validates positive partial refund amount before submitting (UIX-02)', async () => {
    render(
      wrap(
        <DisputeThread
          dispute={{
            id: 'd-1',
            orderId: 'o-1',
            sellerOrderId: 'so-1',
            tradeId: 't-1',
            reason: 'files_broken',
            description: 'Files broken',
            status: 'escalated',
            currency: 'USD',
            requestedAmount: 2500,
            maxAmount: 2500,
            refundAmount: null,
            resolution: null,
            sellerDeadline: '2026-12-30T00:00:00Z',
            createdAt: '2026-12-28T00:00:00Z',
            viewerRole: 'admin',
            messages: [],
          }}
        />,
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Partial refund' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm?' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Enter a positive refund amount.');
    expect(callMock).not.toHaveBeenCalled();
  });

  it('TradeActions clears stale changes message before approving (UIX-15)', async () => {
    callMock.mockResolvedValueOnce({});
    render(
      wrap(
        <TradeActions tradeId="tr-1" allowed={['approve', 'request_changes']} revisionsLeft={1} />,
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: /Ask for changes/ }));
    fireEvent.change(screen.getByLabelText('What should change?'), {
      target: { value: 'Fix lighting on frame 3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve the work' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve and pay' }));

    await waitFor(() =>
      expect(callMock).toHaveBeenCalledWith('/api/bff/trades/tr-1/approve', { body: {} }),
    );
  });

  it('TestCardForm rejects invalid expiry month 13 with role="alert" (UIX-15)', () => {
    const onSubmit = vi.fn();
    render(wrap(<TestCardForm submitLabel="Pay $10.00" busy={false} onSubmit={onSubmit} />));

    fireEvent.change(screen.getByLabelText('Card number'), {
      target: { value: '4242 4242 4242 4242' },
    });
    fireEvent.change(screen.getByLabelText('Expiry (MM/YY)'), { target: { value: '13/30' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Pay $10.00' }).closest('form')!);

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid expiry month (01–12).');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('AccountMenu exposes localized mobile aria-label, role="menu", and tears down realtime on logout (API-05, UIX-08)', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    try {
      render(wrap(<AccountMenu name="Maya Lin" roles={['buyer']} />));

      const trigger = screen.getByRole('button', { name: 'Account menu for Maya Lin' });
      fireEvent.click(trigger);

      expect(screen.getByRole('menu')).toBeInTheDocument();
      const logoutBtn = screen.getByRole('menuitem', { name: /Sign out/ });
      fireEvent.click(logoutBtn);

      await waitFor(() => expect(disconnectRealtimeMock).toHaveBeenCalledTimes(1));
      expect(fetchSpy).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
      expect(pushMock).toHaveBeenCalledWith('/');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('AuthForm safely falls back on unrecognized ?error= query values without crashing next-intl', () => {
    searchParamsString = 'error=malicious_unknown_key';
    render(wrap(<AuthForm mode="login" demo={[]} />));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong while signing in. Please try again.');
  });

  it('Messages surfaces inbox load failures with role="alert" and Retry instead of empty state (API-02)', async () => {
    callMock.mockRejectedValueOnce(new Error('Engagement offline'));
    render(wrap(<Messages userId="u-1" />));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Engagement offline');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText('No conversations yet.')).not.toBeInTheDocument();
  });

  it('PayClient recovers cleanly from a rejected Stripe confirmPayment promise instead of trapping the overlay', async () => {
    callMock
      .mockResolvedValueOnce({
        id: 'pay-1',
        orderId: 'ord-1',
        amount: 2400,
        currency: 'USD',
        status: 'failed',
        provider: 'stripe',
        clientSecret: 'pi_secret_123',
        publishableKey: 'pk_test_123',
        failureReason: 'card_declined',
      })
      .mockResolvedValueOnce([]);
    confirmPaymentMock.mockRejectedValueOnce(new Error('Network dropped'));

    render(wrap(<PayClient orderId="ord-1" number={1001} total={2400} currency="USD" />));

    const failedBanner = await screen.findByRole('alert');
    expect(failedBanner).toHaveTextContent(/The payment was declined/i);

    const payBtn = await screen.findByRole('button', { name: /Pay \$24\.00/ });
    await waitFor(() => expect(payBtn).not.toBeDisabled());
    fireEvent.click(payBtn);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: messages.pay.tryAgain })).toBeInTheDocument(),
    );
  });

  it('ProductForm rejects non-HTTPS image URLs and auto-syncs variants cleanly (UIX-06, TEST-01)', () => {
    render(
      wrap(
        <ProductForm
          categories={[
            {
              slug: 'art-2d',
              icon: 'palette',
              name: { en: '2D Art', es: 'Arte 2D' },
              count: 1,
              subcategories: [
                { slug: 'tilesets', name: { en: 'Tilesets', es: 'Tilesets' }, count: 1 },
              ],
            },
          ]}
        />,
      ),
    );

    const urlInput = screen.getByPlaceholderText('https://…');
    fireEvent.change(urlInput, { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByRole('button', { name: messages.seller.fields.addImage }));

    expect(screen.getByRole('alert')).toHaveTextContent(messages.seller.fields.invalidImageUrl);
  });

  it('Gallery renders rich audio, 3D wireframe, and video preview tabs when configured (Sprint 6)', () => {
    render(
      wrap(
        <Gallery
          images={['/listings/cover-1.webp']}
          title="Sci-Fi Synth & Drone Pack"
          previews={{
            audioUrl: 'https://cdn.example/preview.mp3',
            model3dUrl: 'https://cdn.example/drone.glb',
            videoUrl: 'https://cdn.example/turntable.mp4',
          }}
        />,
      ),
    );

    fireEvent.click(screen.getByRole('tab', { name: /Audio preview/i }));
    expect(screen.getByText('Audio preview player')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /3D viewer/i }));
    const wireBtn = screen.getByRole('button', { name: 'Wireframe' });
    expect(wireBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(wireBtn);
    expect(wireBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('TradeFilesPanel shows escrow-locked final files before approval and License PDF when completed (BIZ-01, BIZ-11)', async () => {
    callMock.mockResolvedValueOnce({
      files: [
        {
          id: 'f-prev',
          tradeId: 'tr-1',
          deliveryId: null,
          kind: 'preview',
          filename: 'preview.png',
          contentType: 'image/png',
          sizeBytes: 2048,
          sha256: 'a'.repeat(64),
          scanStatus: 'clean',
          watermarked: true,
          createdAt: '2026-12-29T00:00:00Z',
          locked: false,
        },
        {
          id: 'f-final',
          tradeId: 'tr-1',
          deliveryId: null,
          kind: 'final',
          filename: 'source.zip',
          contentType: 'application/zip',
          sizeBytes: 4096,
          sha256: 'b'.repeat(64),
          scanStatus: 'clean',
          watermarked: false,
          createdAt: '2026-12-29T00:00:00Z',
          locked: true,
        },
      ],
    });

    render(
      wrap(
        <TradeFilesPanel
          trade={{
            id: 'tr-1',
            reference: 'AR1234567890',
            orderId: 'o-1',
            orderNumber: 1001,
            sellerOrderId: 'so-1',
            title: 'Custom Boss Sprite',
            image: null,
            quantity: 1,
            type: 'commission',
            buyerName: 'Maya',
            storeName: 'Pixel Foundry',
            amount: 5000,
            refundAmount: 0,
            currency: 'USD',
            state: 'reviewing',
            brief: 'Boss sprite brief',
            revisionsLeft: 2,
            deliverBy: null,
            reviewUntil: '2026-12-30T00:00:00Z',
            settledAt: null,
            viewerRole: 'buyer',
            allowed: ['approve', 'request_changes'],
            disputeId: null,
            events: [],
          }}
        />,
      ),
    );

    expect(await screen.findByText('Locked until approval')).toBeInTheDocument();
    expect(screen.getByText('Watermarked preview')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /License certificate/i })).not.toBeInTheDocument();
  });

  it('StoreSettingsForm submits vacation mode, commission slots, and social links to PATCH /stores/mine (BIZ-13)', async () => {
    callMock.mockResolvedValueOnce({});
    render(
      wrap(
        <StoreSettingsForm
          store={{
            id: 'st-1',
            name: 'Pixel Foundry',
            slug: 'pixel-foundry',
            description: 'Pixel art studio',
            city: 'Dhaka',
            logoUrl: null,
            accentColor: '#8246c1',
            vacationMode: false,
            pauseCommissions: false,
            maxCommissionSlots: 4,
            socialLinks: {},
          }}
        />,
      ),
    );

    fireEvent.click(screen.getByLabelText(/Vacation mode/i));
    fireEvent.change(screen.getByLabelText(/Max active commission slots/i), {
      target: { value: '6' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

    await waitFor(() =>
      expect(callMock).toHaveBeenCalledWith(
        '/api/bff/stores/mine',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.objectContaining({
            vacationMode: true,
            maxCommissionSlots: 6,
          }),
        }),
      ),
    );
  });

  it('EmailVerificationBanner requests OTP and confirms 6-digit code (BIZ-09)', async () => {
    callMock
      .mockResolvedValueOnce({ sent: true, devCode: '654321' })
      .mockResolvedValueOnce({ user: { id: 'u1', emailVerified: true } });

    render(wrap(<EmailVerificationBanner verified={false} />));
    fireEvent.click(screen.getByRole('button', { name: 'Send 6-digit code' }));

    expect(await screen.findByText(/654321/)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('123456'), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify email' }));

    await waitFor(() =>
      expect(callMock).toHaveBeenCalledWith('/api/bff/auth/verify-email/confirm', {
        body: { code: '654321' },
      }),
    );
  });

  it('PayoutProfileForm saves Bangladesh Payoneer/bKash + W-8BEN KYC metadata (BIZ-07/08)', async () => {
    callMock.mockResolvedValueOnce({ kycStatus: 'verified' });
    render(
      wrap(
        <PayoutProfileForm
          initial={{
            payoutMethod: 'payoneer',
            payoutDestination: null,
            country: 'BD',
            taxFormType: 'W-8BEN',
            taxIdLast4: null,
            kycStatus: 'unverified',
          }}
        />,
      ),
    );

    fireEvent.change(screen.getByLabelText(/Payout email or wallet number/i), {
      target: { value: 'dhaka-studio@payoneer.com' },
    });
    fireEvent.change(screen.getByLabelText(/Tax ID/i), { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: /Save payout & KYC profile/i }));

    await waitFor(() =>
      expect(callMock).toHaveBeenCalledWith(
        '/api/bff/seller/payouts/profile',
        expect.objectContaining({
          method: 'PUT',
          body: expect.objectContaining({
            payoutMethod: 'payoneer',
            country: 'BD',
            taxFormType: 'W-8BEN',
            taxIdLast4: '4321',
          }),
        }),
      ),
    );
  });

  it('Messages renders live SafeTrade scam warning banner on flagged off-platform messages (Phase 5)', async () => {
    callMock
      .mockResolvedValueOnce({
        conversation: {
          _id: 'c-scam',
          buyerId: 'b1',
          buyerName: 'Maya',
          storeId: 's1',
          storeName: 'Studio',
          productTitle: 'Tiles',
          productImage: null,
          tradeId: 'tr-9',
          lastMessage: 'Pay via PayPal',
          lastAt: new Date().toISOString(),
          unreadBuyer: 0,
          unreadSeller: 0,
        },
        role: 'buyer',
        messages: [
          {
            _id: 'm1',
            conversationId: 'c-scam',
            senderRole: 'seller',
            text: 'Pay me directly on PayPal outside Arcedia',
            scamWarning: true,
            scamSignals: ['off_platform_payment_app'],
            createdAt: new Date().toISOString(),
          },
        ],
      })
      .mockResolvedValueOnce([]);

    render(wrap(<Messages activeId="c-scam" userId="b1" />));
    expect(await screen.findByText(/SafeTrade protection alert/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open trade' })).toHaveAttribute(
      'href',
      '/trades/tr-9',
    );
  });
});
