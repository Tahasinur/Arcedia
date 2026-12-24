# Arcedia architecture

Arcedia is a marketplace where gamers sell game accounts and items. Its headline feature is
**SafeTrade**: the buyer's payment is held until the account has been handed over, checked and
secured, so neither side has to trust the other first.

Status labels used below: **exists** (in the code today), **change** (existing code to modify),
**new** (to be built).

## 1. The problem SafeTrade solves

| Scam | Who loses | Protection |
|---|---|---|
| Seller takes the money and never delivers | Buyer | Payment is held; automatic refund if the handover deadline passes |
| Account is not as described | Buyer | Inspection period before any money moves; dispute freezes the payment |
| Seller recovers the account later through the original email or game support | Buyer | Required security checklist, plus a protection period before payout |
| Buyer takes the account, then claims a refund | Seller | A refund after handover requires the account to be returned first |
| Buyer goes silent | Seller | Inspection timer accepts the trade automatically |
| Login details leak or are swapped in chat | Both | Encrypted vault; every reveal is logged; chat warns about credentials |
| Either side pushes the deal off the platform | Both | Chat warning, report button |

No design removes the recovery risk completely: a game company can always restore an account to
its original owner. The protection period, seller verification and reputation reduce it.

## 2. Trade lifecycle

One account = one trade = one held payment. Every trade has exactly one state.

```mermaid
stateDiagram-v2
    [*] --> awaiting_payment
    awaiting_payment --> cancelled: not paid in 30 min
    awaiting_payment --> funded: payment captured and held
    funded --> refunded: seller misses handover deadline
    funded --> inspecting: seller submits login to the vault
    inspecting --> protected: buyer confirms, or timer ends
    inspecting --> disputed: buyer reports a problem
    protected --> completed: protection period ends, seller is paid
    protected --> disputed: account was recovered or locked
    disputed --> return_pending: refund decided
    disputed --> protected: seller wins
    return_pending --> refunded: seller confirms return, or admin decides
    return_pending --> protected: buyer does not return the account
    completed --> [*]
    refunded --> [*]
    cancelled --> [*]
```

If a dispute opens because the login never worked, or the account was recovered by the seller,
there is nothing to return: the admin moves it straight to `refunded`.

| Timer | Default | Demo setting |
|---|---|---|
| Seller must hand over | 24 hours | 5 minutes |
| Buyer inspects | 72 hours | 5 minutes |
| Protection period before payout | 7 days | 2 minutes |
| Seller answers a dispute | 72 hours | 5 minutes |

**How both parties are satisfied:** the seller confirms the handover, the buyer confirms receipt
and the security checklist. Money moves only after both, or after a timer that was shown to both
from the start, or after an admin decision.

## 3. System overview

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
    OR -. events .- TR
    TR -. events .- PA
    TR -. events .- EN
```

| Service | Responsibility | Work needed |
|---|---|---|
| `identity` | Accounts, roles, 2FA, stores, audit log | **change**: seller verification level; 2FA required to sell |
| `catalog` | Listings, search, stock | **change**: gaming attributes, rating filter |
| `orders` | Cart, checkout, order history | **change**: one seller order per account; delivery details instead of a postal address |
| `payments` | Card payments, held transfers, refunds, payouts | **change**: pay out on `trade.completed`, not on delivery; lock transfers |
| `trades` | Trade state, vault, timers, disputes | **new**, evolved from `fulfillment` (its disputes and deadline code are reused) |
| `engagement` | Chat, notifications, reviews, reputation | **change**: trade chat, credential warning, trade notifications |
| `gateway` | Single entry point, rate limits | **change**: routes for `/trades` |
| `ai` | Shopping assistant, search | **change**: gaming prompts; optional |

We evolve `fulfillment` into `trades` instead of adding an eighth backend service. Shipping has no
purpose for digital goods, while its disputes, deadlines and authorisation checks are what a
trade needs.

## 4. What must change in the existing payment flow

The base code already records each seller's share as a `held` transfer. Three behaviours are
unsafe for account trading:

1. **Payout happens on delivery.** `payments.saga.ts` releases the money as soon as a seller order
   becomes `delivered`, without asking the buyer. Disputes stay open for 30 days after delivery, so
   a later refund would come out of the platform's pocket. Payout must wait for `trade.completed`.
2. **Payout and refund can collide.** `release()` reads a held transfer, calls the payment
   provider, then marks it released. A refund at the same moment could pay both sides. Add a
   `releasing` status claimed by one conditional database update, and make refunds respect it.
3. **One seller order can contain several accounts.** Checkout groups lines by store, so two
   accounts from one seller would share one held payment. Group by account instead.

### Rules that must always hold

- For each trade: paid out + refunded + held + fee = amount paid.
- A transfer goes to the seller or back to the buyer, never both.
- Nothing is paid out while a dispute is open.
- Only `payments` moves money. `trades` decides, and sends an event.
- Handling the same event twice has the same result as handling it once.

## 5. Trades service design

### Tables (PostgreSQL, `trades` database)

| Table | Main fields |
|---|---|
| `trades` | id, order_id, seller_order_id (unique), listing_id, buyer_id, store_id, amount, currency, state, handover_due, inspect_until, protect_until, version |
| `trade_events` | trade_id, from_state, to_state, actor, reason, at. Append-only; this is the buyer's order tracking |
| `vault_items` | trade_id, direction (handover or return), ciphertext, nonce, key_version, submitted_at, deleted_at |
| `vault_access_log` | vault_item_id, user_id, action, ip, at |
| `trade_checklist` | trade_id, item, confirmed_by, confirmed_at |
| `disputes`, `dispute_messages` | **exists**; add evidence images and a link to the trade |
| `outbox` | **exists**; events are saved in the same transaction as the state change |

State changes run in one transaction: lock the row, check the move is allowed, write the new
state, add a `trade_events` row, add the outbox event. A sweeper runs every 30 seconds and applies
expired timers. Deadlines are stored in the database, so a restart does not lose them.

### API

| Endpoint | Who | Effect |
|---|---|---|
| `GET /trades`, `GET /trades/:id` | Buyer, seller, admin | List and timeline |
| `POST /trades/:id/handover` | Seller | Encrypts the login, starts inspection |
| `POST /trades/:id/reveal` | Buyer | Shows the login after re-entering the password; logged |
| `POST /trades/:id/confirm` | Buyer | Needs the full checklist; starts protection |
| `POST /trades/:id/dispute` | Buyer | Freezes the payment |
| `POST /trades/:id/return` | Buyer | Hands the account back after a refund decision |
| `POST /trades/:id/return/confirm` | Seller | Confirms return, triggers the refund |
| `POST /admin/trades/:id/resolve` | Admin | Decides a dispute |

### Events

`trade.funded`, `trade.handover_submitted`, `trade.confirmed`, `trade.disputed`,
`trade.completed` (payments pays the seller), `trade.refund_due` (payments refunds the buyer).

### Credential vault

- AES-256-GCM encryption with a random nonce per item; the trade id is authenticated with it.
- The key comes from the environment, never from the database or the repository.
- Only the buyer of that trade can reveal the login, and only after payment and handover.
- Login details never appear in events, logs, chat, notifications or error messages.
- Encrypted data is deleted 30 days after the trade closes.
- Admins see the access log, not the login details.

### Buyer security checklist

Login works; matches the listing; email changed to mine; password changed; two-factor
authentication moved to my device; other sessions signed out; linked accounts and phone removed.

## 6. Listings

| Type | Quantity | Example |
|---|---|---|
| Unique account | Always 1 | Ranked account with rare skins |
| Stackable item | 1 or more | Gift codes, in-game items |

Stackable items matter for the course: the guidelines require updating cart quantities, which a
one-of-a-kind account cannot show.

Account attributes: game, platform, region, level, rank, notable items, account age, original
email included (yes or no), linked services, previous bans, proof screenshots. A listing without
the original email shows a clear warning.

Filters: game (category), price, seller rating, platform, region, rank.

## 7. Course requirements

| Requirement | Where it is met |
|---|---|
| User accounts and roles | `identity` (exists) |
| Browse, search, filter by category, price, rating | `catalog`; rating filter is new |
| Cart with quantities and total | `orders`; stackable items |
| Checkout with shipping details and payment | Delivery details: contact email, platform, region |
| Order tracking | Trade timeline from `trade_events` |
| Product and stock management | Seller center (exists) |
| Real-time messaging | `engagement` (exists), linked to trades |
| Performance under 2 s | Load test with recorded results |
| Security and HTTPS | Argon2id passwords (exists), vault, HTTPS at the host |
| Reliability and backups | Backup and tested restore scripts |
| Scalability | Separate services, stateless API, indexed queries |
| Headline feature | SafeTrade |

## 8. Risks to settle

- **Game rules.** Many publishers forbid selling accounts and may ban traded ones. For the course,
  use fictional games or clearly labelled demo listings.
- **Real money.** Holding other people's money can require a licence, and payment providers
  restrict some gaming sales. The project stays on simulated or test payments. Legal advice comes
  before any real launch.
- **Stolen accounts.** Sellers must declare ownership; reports and an admin takedown are needed.
