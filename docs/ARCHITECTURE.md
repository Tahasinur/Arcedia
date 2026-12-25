# Arcedia architecture

Arcedia is a marketplace where creators sell their own game work: ready-made assets, mods for games
that allow paid mods, and custom commissions. Its headline feature is **SafeTrade**: the buyer's
payment is held until the work has been delivered and approved, so neither side has to trust the
other first.

Status labels used below: **exists** (in the code today), **change** (existing code to modify),
**new** (to be built). Section 3 describes the finished design; files arrive with Phase 3.

## 1. What can be sold

The first idea was a marketplace for game accounts. We dropped it because game publishers forbid
selling accounts and can close them. In-game items have the same problem, and selling modified save
files is restricted by law in some countries. Arcedia only lists work that the seller owns.

| Allowed | Not allowed |
|---|---|
| Original art, models, music, interfaces, tools and levels | Game accounts, in-game currency and items |
| Mods for games on the approved list | Mods for any other game |
| Custom work made to order | Save files, cheats, cracks, license keys |
| | Anything copied or extracted from a game or another creator |

How this is enforced:

- Every listing needs the seller's statement that the work is their own.
- A mod must name a game on the **approved list**: games whose publisher permits paid mods. The
  server refuses anything else. The demo list contains invented games.
- Sellers say whether AI tools were used, and buyers see it.
- Admins can block a listing (**exists**). Reports by users come in Phase 5.

## 2. The problem SafeTrade solves

| Problem | Who loses | Protection |
|---|---|---|
| Creator takes the money and never delivers | Buyer | Payment is held; automatic refund after the deadline |
| The work is not what was described | Buyer | Review period before the creator is paid; a dispute freezes the payment |
| Buyer takes the finished files and refuses to pay | Creator | The money is already held, and final files stay locked until approval |
| Buyer keeps asking for more changes | Creator | The number of revisions is fixed in the listing |
| Buyer goes silent | Creator | A timer, shown from the start, approves the work |
| The work was copied from someone else | Both | Ownership statement, reports and an admin decision |

No design stops a file from being copied after delivery. The license, reviews and disputes reduce
the damage; they do not remove it.

## 3. Trade lifecycle

One order line = one trade = one held payment. Every trade has exactly one state.

```mermaid
stateDiagram-v2
    [*] --> awaiting_payment
    awaiting_payment --> cancelled: not paid in 30 min
    awaiting_payment --> reviewing: asset paid, files unlock
    awaiting_payment --> in_progress: commission paid
    in_progress --> refunded: delivery deadline missed
    in_progress --> reviewing: creator sends preview and locked files
    reviewing --> in_progress: buyer uses a revision
    reviewing --> completed: buyer approves, or timer ends
    reviewing --> disputed: buyer reports a problem
    in_progress --> disputed: either side asks for help
    disputed --> completed: decided for the creator
    disputed --> refunded: decided for the buyer
    completed --> [*]
    refunded --> [*]
    cancelled --> [*]
```

| Timer | Default | Demo setting |
|---|---|---|
| Creator delivers a commission | Days promised in the listing | 5 minutes |
| Buyer reviews an asset | 48 hours | 2 minutes |
| Buyer reviews a commission | 72 hours | 5 minutes |
| Creator answers a dispute | 72 hours | 5 minutes |

**How both parties are satisfied:** for a commission, the creator uploads a preview and the final
files together. The buyer sees only the preview. Approval does two things as one step: it unlocks
the final files and releases the payment. Neither side can get theirs without the other.

A ready-made asset unlocks when it is paid for, because the buyer has to open the files to check
them. The payment stays held during the review period.

## 4. System overview

```mermaid
flowchart LR
    B[Browser] --> W[Website - Next.js]
    B <-->|live updates| G
    W --> G[API gateway]
    G --> ID[identity]
    G --> CA[catalog]
    G --> OR[orders]
    G --> PA[payments]
    G --> TR[trades]
    G --> EN[engagement]
    G --> AI[ai]
    ID & OR & PA & TR --> PG[(PostgreSQL)]
    CA & EN & AI --> MG[(MongoDB)]
    TR --> FS[(Private file storage)]
    OR -. events .- TR
    TR -. events .- PA
    TR -. events .- EN
```

| Service | Responsibility | Work needed |
|---|---|---|
| `identity` | Accounts, roles, 2FA, stores, audit log | **change**: creator verification level |
| `catalog` | Listings, search, stock | **exists**: listing types, licenses, approved games, filters |
| `orders` | Cart, checkout, order history | **exists**: delivery email, brief, one trade per line |
| `payments` | Card payments, held transfers, refunds, payouts | **exists**: pays only on `trade.completed`, with a lock |
| `trades` | Trade state, files, timers, disputes | **exists** without files (Phase 3) |
| `engagement` | Chat, notifications, reviews, reputation | **exists**: trade notifications. **new**: trade chat, reports |
| `gateway` | Single entry point, rate limits | **exists** |
| `ai` | Shopping assistant, search | **exists** |

`trades` replaced the base code's `fulfillment` service, so there are still seven services besides the
website and the assistant. Services talk through events that are saved in the same database
transaction as the change they describe.

## 5. What Phase 2 changed in the payment flow

The base code already recorded each seller's share as a `held` transfer. Three behaviours were
unsafe for SafeTrade, and are fixed:

| Before | Now |
|---|---|
| The seller was paid on delivery, without asking the buyer | Payout waits for `trade.completed` |
| A payout and a refund at the same moment could both go through | One conditional database update claims the transfer as `releasing` or `refunding`; the other is refused |
| Two listings from one store shared one held payment | One order line, one trade, one held payment |

If the server stops between claiming and confirming, a recovery job finishes the same direction with
the same idempotency key. If an event is lost, `trades` repeats its decision until `payments` confirms.

### Rules that must always hold

- For each trade: paid out + refunded + held + fee = amount paid.
- A transfer goes to the creator or back to the buyer, never both.
- Nothing is paid out while a dispute is open.
- Final files of a commission are never downloadable before approval.
- Only `payments` moves money. `trades` decides, and sends an event.
- Handling the same event twice has the same result as handling it once.

## 6. Trades service design

### Tables (PostgreSQL, `trades` database)

| Table | Main fields |
|---|---|
| `trades` | **exists**: id, reference, order_id, seller_order_id (unique, one per order line), product_id, type, buyer_id, store_id, amount, refund_amount, currency, state, brief, revisions_left, deliver_by, review_until, settled_at, version |
| `trade_events` | **exists**: trade_id, from_state, to_state, actor, reason, note, at. A database trigger refuses changes; this is the buyer's order tracking |
| `deliveries` | **new**: trade_id, round, message, submitted_at |
| `trade_files` | **new**: delivery_id, kind (preview or final), storage_key, name, size, sha256, unlocked_at |
| `download_log` | **new**: file_id, user_id, ip, at |
| `disputes`, `dispute_messages` | **exists**, linked to the trade; evidence images are **new** |
| `outbox` | **exists**; events are saved in the same transaction as the state change |

State changes run in one transaction: lock the row, check the move is allowed, write the new
state, add a `trade_events` row, add the outbox event. A sweeper runs every 30 seconds and applies
expired timers. Deadlines are stored in the database, so a restart does not lose them.

### API

| Endpoint | Who | Effect |
|---|---|---|
| `GET /trades`, `GET /trades/:id` | Buyer, creator, admin | List and timeline |
| `POST /trades/:id/deliver` | Creator | Starts the review with a message; uploads preview and final files from Phase 3 |
| `POST /trades/:id/request-changes` | Buyer | Uses one revision |
| `POST /trades/:id/approve` | Buyer | Pays the creator; unlocks the final files from Phase 3 |
| `GET /trades/:id/files/:fileId` | Buyer, creator, admin | **new**: short-lived download link, checked against the state |
| `POST /disputes` | Buyer (creator from Phase 4) | Freezes the payment |
| `POST /admin/disputes/:id/resolve` | Admin | Decides a dispute |

### Events

`trade.funded`, `trade.delivered`, `trade.changes_requested`, `trade.disputed`,
`trade.completed` (payments pays the creator), `trade.refund_due` (payments refunds the buyer).
`payments` answers with `payout.released` or `refund.succeeded`, and `trades` then sends `trade.settled`.

### Files

- Files live in private storage, never in a public folder. Every download checks the trade state
  and is logged.
- Allowed file types and a size limit; the checksum is recorded so both sides can prove what was
  delivered.
- Uploaded files are never run or opened by the server. Mods and tools can contain harmful code, so
  a virus scan is needed before any real launch.

## 7. Listings

| Type | Quantity | Example |
|---|---|---|
| Ready-made asset | Number of licenses; the seller sets how many are for sale | Tileset, music pack, mod |
| Commission | 1 per order; the seller sets how many open slots they have | Custom character, boss theme |

**Categories:** mods, maps and levels, characters, 2D art, 3D models, music and sound, interface
kits, scripts and tools.

**Details on every listing:** license (personal or commercial), engines it works with, file formats,
AI use, ownership statement. Mods add the approved game. Commissions add delivery days and
the number of revisions.

**Filters:** category, price, rating, type, engine, game, license.

**Prices:** US dollars or Bangladeshi taka. A price set in taka is kept exactly as the creator typed it.

**Checkout:** a delivery email, and a brief that is required when the cart contains a commission.

## 8. Course requirements

| Requirement | Where it is met |
|---|---|
| User accounts and roles | `identity` (exists) |
| Browse, search, filter by category, price, rating | `catalog` (Phase 1) |
| Cart with quantities and total | `orders`; quantity = number of licenses |
| Checkout with shipping details and payment | Delivery email and brief, card payment |
| Order tracking | Live trade timeline and a public status page |
| Product and stock management | Seller center; stock = licenses or open slots |
| Real-time messaging | `engagement` (exists), linked to trades later |
| Performance under 2 s | Load test with recorded results |
| Security and HTTPS | Argon2id passwords (exists), private files, HTTPS at the host |
| Reliability and backups | Backup and tested restore scripts |
| Scalability | Separate services, stateless API, indexed queries |
| Headline feature | SafeTrade |

## 9. Risks to settle

- **Mod rules differ per game and change.** Before a real launch, someone has to read each
  publisher's current rules and record the source next to the game on the approved list.
- **Copied work.** A statement does not prove ownership. Reports, takedowns and seller history are
  needed.
- **Real money.** Holding other people's money can require a license. The project stays on simulated
  or test payments. Legal advice comes before any real launch.

## 10. Known security limits

- **Email addresses are not verified** at sign-up, so someone can register with another person's
  address. Signing in with Google takes such an account back.
- **Reviews.** Owners cannot buy or review their own listings, but a second account still can.
- **One brief per order.** Every creator with a commission in the same checkout reads the same brief.
- **Suspensions** of an account take up to 5 minutes, until its access token runs out. A suspended
  store stops selling as soon as the catalog receives the event.
- **Inline scripts** are allowed by the page's content rules, because Next.js needs them without
  per-request keys.
- **Uploads.** File type and picture size are enforced by a signature. The 10 MB file limit is only
  checked in the browser.
