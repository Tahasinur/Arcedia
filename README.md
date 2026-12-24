# Arcedia

<img src="docs/logo.png" alt="Arcedia logo" width="420">

A marketplace where gamers sell game accounts and items, with the buyer's payment held until the
trade is done. Built for GED 1005.

## Headline feature: SafeTrade

Buying a game account normally means one side has to trust the other first. With SafeTrade:

1. The buyer pays, and Arcedia holds the money.
2. The seller hands over the login through an encrypted vault.
3. The buyer checks the account, secures it and confirms.
4. After a short protection period, the seller is paid.

If something goes wrong, the buyer opens a dispute and the money stays frozen until it is settled.

> **Status:** SafeTrade is designed and not built yet. Today the code is a working general
> marketplace that holds payments until delivery, still with general demo products. See the
> [build pipeline](PLAN.md) for progress and the [architecture](docs/ARCHITECTURE.md) for the design.

## What works today

- Accounts for buyers, sellers and admins, with optional two-factor sign-in
- Product search with category and price filters, reviews and wishlist
- Cart, checkout and simulated card payments
- Order tracking, returns and disputes
- Seller center with product, stock and order management
- Real-time chat between buyers and sellers, and live notifications
- An AI shopping assistant, which works without an API key in a simpler mode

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

## Run it with Docker

```bash
docker compose up --build
```

## Tests

```powershell
npm test
```

Some tests need Redis. They run automatically on GitHub for every pull request.

## Project layout

| Folder | Contents |
|---|---|
| `apps/web` | Website (Next.js) |
| `services/` | Backend services (NestJS) and the AI service (FastAPI) |
| `packages/` | Shared types, shared service code, demo data |
| `scripts/`, `deploy/` | Local start script and deployment |
| `docs/` | Architecture |

## License

MIT, see [LICENSE](LICENSE). AI tools were used during development; see the
[prompts log](PROMPTS.md).
