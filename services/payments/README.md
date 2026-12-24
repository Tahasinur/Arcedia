# Payments service

NestJS + PostgreSQL (Drizzle). Takes the buyer's money once per order and pays each creator
once their trade is completed.

| | |
| --- | --- |
| Port | 4004 |
| Database | PostgreSQL `payments` |
| Processor | **Stripe** (test mode, Connect Express) when `STRIPE_SECRET_KEY=sk_test_…` is set, otherwise a **simulated processor**. In production that needs `SIMULATED_PAYMENTS=true`, and a live key is refused |
| Publishes | `payment.succeeded`, `payment.failed`, `refund.succeeded`, `payout.released` (outbox), `store.payouts_enabled` |
| Consumes | `order.cancelled`, `trade.completed`, `trade.refund_due` |

## Money flow

1. `POST /payments/intents` creates a Stripe PaymentIntent for the order total (or a simulated
   intent). The web app confirms it with Stripe Elements, or with the test form in simulated mode.
2. On success (Stripe webhook `payment_intent.succeeded`, signature-verified and deduplicated)
   the money of each trade is recorded as a **held transfer**, with the 8 % commission set apart.
3. `trade.completed` pays the creator: a Stripe `Transfer` to their Connect account, grouped by
   `transfer_group = orderId`. If a dispute was settled halfway, the buyer's part goes back first and
   the commission shrinks with the sale.
4. `trade.refund_due` sends the full price back to the buyer. A cancelled order that was already paid
   does the same for every trade still held.

### Never both

```
held ─▶ releasing ─▶ released
held ─▶ refunding ─▶ reversed   (or back to held after a partial refund)
```

- Leaving `held` is one conditional database update, so only a payout or a refund can win. The
  provider is called after that claim, never before.
- Once a trade is due to be paid out, a full refund is refused.
- If the provider fails or the server stops halfway, the claim stays. A recovery job repeats the
  call with the same idempotency key, so nothing is sent twice.
- The database refuses a row where creator's share + commission + refunded is not the price.

`test/held-money.e2e-spec.ts` attempts both on the same trade at once, 60 times.

## Saved cards

Buyers can keep cards to pay in one click. Only the processor reference, brand, last 4 digits
and expiry are stored: never the number or the CVC.

| Method | Path | |
| --- | --- | --- |
| GET | `/payments/methods` | Saved cards (default first) |
| POST | `/payments/methods/setup` | Stripe SetupIntent client secret (the browser confirms it with Elements) |
| POST | `/payments/methods/complete` | Stores the card of a confirmed SetupIntent (checked against the buyer's Stripe Customer) |
| POST | `/payments/methods/test-card` | Simulated processor: validates and saves a test card |
| POST | `/payments/methods/:id/default` · DELETE `/payments/methods/:id` | Default card, remove (detaches it in Stripe) |
| POST | `/payments/:id/pay-saved` | Pays an order with a saved card; returns a 3-D Secure step when the bank asks for one |

Each buyer gets a Stripe Customer on first use. The demo seed gives every demo buyer a saved
Visa (`pm_card_visa` in Stripe test mode).

## Simulated processor

The demo runs without Stripe credentials, using Stripe's own test numbers:

| Card | Result |
| --- | --- |
| `4242 4242 4242 4242` | Approved (Visa) |
| `5555 5555 5555 4444` | Approved (Mastercard) |
| `4000 0000 0000 0002` | `card_declined` |
| `4000 0000 0000 9995` | `insufficient_funds` |

Numbers are validated with Luhn, expiry and CVC checks; only the last 4 digits are stored.

```bash
npm test -w @arcedia/payments   # 22 tests (held money, payout and refund at once, recovery, test cards, saved cards)
```
