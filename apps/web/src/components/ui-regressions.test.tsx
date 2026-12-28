// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../messages/en.json';
import { CartClient } from './commerce/CartClient';
import { DisputeThread } from './commerce/DisputeThread';
import { PaymentOverlay } from './payments/PaymentOverlay';
import { TestCardForm } from './payments/TestCardForm';
import { TradeActions } from './trade/TradeActions';
import { ConfirmButton } from './ui/ConfirmButton';

const pushMock = vi.fn();
const refreshMock = vi.fn();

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
});
