# Arcedia build pipeline

Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Each phase ends with something that can be
shown working. Phases marked with the same letter can be built at the same time.

| # | Phase | Can run with |
|---|---|---|
| 0 | Foundation | - |
| 1 | Gaming listings | A |
| 2 | Safe held payments and trade states | A |
| 3 | Vault and handover | after 2 |
| 4 | Disputes and returns | after 2, B |
| 5 | Trust and chat safety | B |
| 6 | Quality and launch | last |

## Phase 0: Foundation
- [x] Runs locally without Docker (`node scripts/local.mjs`)
- [x] Arcedia name and logo
- [x] Architecture written
- [ ] Architecture agreed by the team
- [ ] Team can clone, run and open pull requests

## Phase 1: Gaming listings
- Replace the general categories and demo products with games, accounts and items
- Add the account attributes and the unique or stackable listing types
- Add rating, platform, region and rank filters
- English first, USD first; remove the Colombian address, tax and peso assumptions
- Restyle the home, search and listing pages for gamers

Done when: a seller can publish an account and a buyer can find it by game, price and rating.

## Phase 2: Safe held payments and trade states
- Turn `services/fulfillment` into `services/trades`; add `trades` and `trade_events`
- One seller order per account at checkout
- Pay out only on `trade.completed`; add the `releasing` lock
- Timers and sweeper, with short demo values
- Trade page with a live timeline

Done when: tests prove a trade can never be both paid out and refunded, even when both are
attempted at once, and that a missed handover refunds the buyer.

## Phase 3: Vault and handover
- Encrypted handover, password check on reveal, access log
- Buyer checklist and confirmation; automatic acceptance

Done when: a full sale works end to end, and a search of the database, logs and events finds no
plain-text login.

## Phase 4: Disputes and returns
- Dispute from inspection or protection; evidence images; admin decision
- Return of the account before a refund

Done when: both dishonest-buyer and dishonest-seller stories end correctly.

## Phase 5: Trust and chat safety
- Seller verification level, 2FA required to sell, completed-trade count on profiles
- Chat linked to the trade; warning when a message looks like login details or an outside payment

## Phase 6: Quality and launch
- Backup script and a tested restore
- Load test with several simultaneous users, results recorded
- Deploy with HTTPS; final README, prompts log and demo script

## Team workflow
1. `main` always works. Nobody pushes to it directly after the first import.
2. One branch per task, for example `phase-2/release-lock`.
3. Open a pull request. The automatic checks must pass and one teammate reviews.
4. Anything that moves money or touches the vault needs a second reviewer and tests.
5. Record AI prompts in [PROMPTS.md](PROMPTS.md) in the same pull request.

## Suggested split
| Area | Phases | Main folders |
|---|---|---|
| Listings and design | 1 | `services/catalog`, `packages/demo-data`, `apps/web` |
| Payments and trades | 2, 3 | `services/trades`, `services/payments`, `services/orders` |
| Trust, chat and disputes | 4, 5 | `services/engagement`, `services/identity` |

## Decisions needed
- Instructor's approval to build on an open-source base
- Which games to show, real or fictional
- Team members and deadline
