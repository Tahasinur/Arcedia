# Trades service

NestJS + PostgreSQL (Drizzle). SafeTrade: the state of every trade, its deadlines, its timeline and
its disputes. This service decides what happens to the money. It never moves money: `payments` does.

| | |
| --- | --- |
| Port | 4005 |
| Database | PostgreSQL `trades` |
| Publishes (outbox) | `trade.funded`, `trade.delivered`, `trade.changes_requested`, `trade.disputed`, `trade.completed`, `trade.refund_due`, `trade.settled`, `dispute.opened`, `dispute.resolved` |
| Consumes | `order.placed`, `order.paid`, `order.cancelled`, `payout.released`, `refund.succeeded` |

One order line = one trade = one held payment.

## States

| From | To | When |
| --- | --- | --- |
| `awaiting_payment` | `in_progress` | A commission is paid |
| `awaiting_payment` | `reviewing` | A ready-made asset is paid |
| `awaiting_payment` | `cancelled` | The order is cancelled before payment |
| `in_progress` | `reviewing` | The creator marks the work as ready |
| `in_progress` | `refunded` | The creator misses the deadline |
| `reviewing` | `in_progress` | The buyer uses one of the changes included in the price |
| `reviewing` | `completed` | The buyer approves, or the review ends |
| `in_progress`, `reviewing` | `disputed` | The buyer reports a problem |
| `disputed` | `completed` or `refunded` | The creator or an admin settles it |

The rules are in `src/trades/trade-moves.ts`. Every change goes through `TradesService.move()`, in
one transaction: lock the row, check the move and its deadline, write the new state, add a timeline
row, save the event. Two people acting at once are served one after the other.

A dispute settled halfway ends as `completed` with a `refundAmount`.

## Deadlines

A sweeper applies deadlines that have passed. They are stored in the database, so a restart loses
none, and an action after its deadline is refused even if the sweeper has not run yet.

| Setting (minutes) | Normal | `TRADES_DEMO_TIMERS=true` |
| --- | --- | --- |
| `TRADES_DELIVERY_MINUTES` | Days promised in the listing | 5 |
| `TRADES_ASSET_REVIEW_MINUTES` | 48 hours | 2 |
| `TRADES_COMMISSION_REVIEW_MINUTES` | 72 hours | 5 |
| `TRADES_SELLER_RESPONSE_MINUTES` | 72 hours | 5 |
| `TRADES_SWEEP_SECONDS` | 30 | 5 |

The sweeper also repeats a decision that payments has not confirmed after two minutes, and asks
orders about trades that stay unpaid. A lost event therefore delays a trade but does not strand it.

## Endpoints

| Endpoint | Who |
| --- | --- |
| `GET /trades?as=buyer\|seller`, `GET /trades/orders/:orderId`, `GET /trades/:id` | Buyer, creator, admin |
| `POST /trades/:id/deliver` | Creator |
| `POST /trades/:id/request-changes`, `POST /trades/:id/approve` | Buyer |
| `GET /trades/track/:reference` | Anyone with the number; no names, messages or brief |
| `POST /disputes`, `GET /disputes`, `/disputes/:id/...` | Buyer, creator |
| `GET /admin/disputes`, `POST /admin/disputes/:id/resolve` | Admin |

The timeline (`trade_events`) can only be added to: a database trigger refuses changes.

## Not built yet

Files. The creator writes a message when the work is ready, but nothing is uploaded, so approval
does not unlock anything. That is Phase 3 in [PLAN.md](../../PLAN.md). Evidence pictures and
disputes opened by the creator are Phase 4.

```bash
npm test -w @arcedia/trades   # 23 tests (states, deadlines, simultaneous actions, disputes)
```
