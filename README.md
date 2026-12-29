# Arcedia

<img src="docs/logo.svg" alt="Arcedia logo" width="420">

A marketplace where creators sell their own game work: ready-made assets, mods for approved games,
and custom commissions. The buyer's payment is held until they approve the work. Built for GED 1005.

It does not sell game accounts, in-game items or save files, because many publishers forbid it.

## Headline feature: SafeTrade

Buying custom work online means one side has to trust the other first. With SafeTrade:

1. The buyer pays, and Arcedia holds the money.
2. The creator uploads a preview and the final files, which stay locked.
3. The buyer approves the work or asks for one of the agreed changes.
4. Approval unlocks the files and pays the creator in the same step.

If something goes wrong, the buyer opens a dispute and the money stays frozen until it is settled.

> **Status:** the money part works: one held payment per item, deadlines, changes, approval, automatic
> refunds and disputes. The file part (steps 2 and 4) is not built yet: the creator can only write that
> the work is ready, and nothing is uploaded or unlocked. All payments are simulated or in test mode.
> See the [build pipeline](docs/PLAN.md) for progress and the [architecture](docs/ARCHITECTURE.md) for the
> design.

## What works today

- Creators publish ready-made assets and commissions, with license, engine, file types and AI use
- Mods are accepted only for games on an approved list, checked by the server
- Search by category, price, rating, type, engine, game and license
- Prices in US dollars or Bangladeshi taka, in English or Spanish
- Checkout with a delivery email, and a written brief for commissions; simulated card payments
- SafeTrade: a page for each trade with a countdown, a live timeline and the buttons for each side
- Automatic refund when a creator misses the deadline; the creator is paid when a review ends
- Problem reports that freeze the payment, settled by the creator or an admin
- Creator center with listings, orders, sales and payouts
- Accounts for buyers, creators and admins, with optional two-factor sign-in
- Real-time chat, live notifications, reviews and wishlist
- An AI shopping assistant and listing writer, which work without an API key in a simpler mode

The demo creators, listings, covers and games are invented for this project.

## Run it on Windows without Docker

You need [Node.js 24](https://nodejs.org), [PostgreSQL 17](https://www.postgresql.org/download/windows/),
[MongoDB 8.0](https://www.mongodb.com/try/download/community) and, for the AI assistant,
[Python 3.13](https://www.python.org/downloads/).

On Windows 10, use MongoDB **8.0**: version 8.3 does not start there. The portable zip works; unpack
it so that `mongod.exe` is at `.local/mongodb/bin/mongod.exe`.

```powershell
git clone https://github.com/Tahasinur/Arcedia.git
cd Arcedia
npm ci
npm run build
node scripts/local.mjs
```

Optional AI assistant, before starting:

```powershell
cd services/ai
py -3.13 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

Open http://localhost:3000/en and use the Buyer, Seller or Admin demo buttons on the sign-in page. To
pay, use the test card `4242 4242 4242 4242` with any future date and any CVC. The script creates its
own databases in `.local/` and does not touch other databases on your computer.

To see a whole trade in a few minutes, start with short deadlines (2 to 5 minutes instead of days):

```powershell
node scripts/local.mjs --demo-timers
```

Uploading pictures needs a free Cloudinary account (its address goes in the `CLOUDINARY_URL` setting). Without one, paste an image
address or pick one of the plain covers in the listing form.

## Run it with Docker

```bash
docker compose up --build
```

## Tests

```powershell
npm test
```

Some tests need the databases and Redis (`npm run infra:up`). They run automatically on GitHub for every pull request.

## Project layout

| Folder | Contents |
|---|---|
| `apps/web` | Website (Next.js) |
| `services/` | Backend services (NestJS) and the AI service (FastAPI) |
| `packages/` | Shared types, shared service code, demo data |
| `scripts/`, `deploy/` | Local start script and deployment |
| `docs/` | Architecture and the team report (PDF) |

## License

MIT, see [LICENSE](LICENSE). AI tools were used during development; see the
[prompts log](docs/PROMPTS.md).
