# Fulfillment service

NestJS + PostgreSQL (Drizzle). Everything after payment: simulated digital delivery
with tracking, and disputes. There are no postal addresses or shipping prices.

| | |
| --- | --- |
| Port | 4005 |
| Database | PostgreSQL `fulfillment` |
| Publishes (outbox) | `shipment.status_changed`, `dispute.opened`, `dispute.resolved` |
| Consumes | `seller_order.status_changed` (local read model of seller orders) |

## Deliveries

The creator starts the delivery (`POST /seller/shipments`) and a **simulation** moves it
through `label_created → in_transit → out_for_delivery → delivered`. The step length is
configurable (`TRACKING_STEP_SECONDS`) so the demo moves in minutes. Each step publishes
`shipment.status_changed`:

- orders marks the seller order as being delivered or delivered and completes the order;
- payments **releases the seller's escrow** on delivery;
- engagement notifies the buyer.

`GET /shipments/track/:number` is a public tracking page without personal data.

## Disputes

1. The buyer opens a case for a seller order that is on its way or delivered (within 30 days of
   delivery, one open case at a time). The amount is capped at what is still refundable.
2. The seller answers within 72 h. **Accepting** resolves it with a refund; **rejecting** lets
   the buyer escalate. If the seller does not answer in time, the case escalates automatically.
3. An **admin** decides: full refund, partial refund or rejection.
4. `dispute.resolved` makes payments refund the buyer, taking the money from the seller's held
   funds first.

Both parties and the admin share a message thread per case.

```bash
npm test -w @arcedia/fulfillment   # 9 tests (delivery simulation, disputes)
```
