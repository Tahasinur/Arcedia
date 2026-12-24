# Arcedia build pipeline

Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Each phase ends with something that can be
shown working. Phases marked with the same letter can be built at the same time.

| # | Phase | Can run with |
|---|---|---|
| 0 | Foundation | - |
| 1 | Creator listings | A |
| 2 | Safe held payments and trade states | A |
| 3 | Files and approval | after 2 |
| 4 | Disputes and returns | after 2, B |
| 5 | Trust and chat safety | B |
| 6 | Quality and launch | last |

## Where we stopped (24 December 2026)
Phases 1 and 2 are finished, on the branch `phase-2/trades`. Phase 3 has not been started. The work
is paused here; the steps below are recorded so anyone on the team can pick them up.

Before Phase 3:
- [ ] Open a pull request from `phase-2/trades` to `main`, so the automatic checks run
- [ ] A teammate reviews it and it is merged
- [ ] Decide where files are stored: a private folder on the server, or cloud storage

Then Phase 3, 4 and 6 in that order. Phase 5 does not depend on them and can start at any time.

## Phase 0: Foundation
- [x] Runs locally without Docker (`node scripts/local.mjs`)
- [x] Arcedia name and logo
- [x] Architecture written
- [ ] Architecture agreed by the team
- [ ] Team can clone, run and open pull requests

## Phase 1: Creator listings
- [x] Replace the general categories and demo products with creators' own work
- [x] Listing types: ready-made asset and commission; license, engine, format and AI-use details
- [x] Approved-games list, checked by the server for every mod
- [x] Filters by category, price, rating, type, engine, game and license
- [x] English first, prices in US dollars or Bangladeshi taka; no postal address, tax or pesos
- [x] New look for the home, search and listing pages

Done when: a creator can publish an asset and a commission, and a buyer can find them by category,
price and rating.

## Phase 2: Safe held payments and trade states
- [x] Turn `services/fulfillment` into `services/trades`; add `trades` and `trade_events`
- [x] One trade per order line at checkout
- [x] Pay out only on `trade.completed`; add the `releasing` lock
- [x] Timers and sweeper, with short demo values
- [x] Trade page with a live timeline

Done when: tests prove a trade can never be both paid out and refunded, even when both are
attempted at once, and that a missed deadline refunds the buyer.

## Phase 3: Files and approval
Today the creator can only write that the work is ready, and approval only moves the money.
- [ ] Private file storage
- [ ] Tables for deliveries, files and downloads in `services/trades`
- [ ] Creator uploads a preview and the final files when the work is ready
- [ ] Buyer sees the preview; the final files stay locked
- [x] Buyer approves or uses a revision; approval pays the creator
- [ ] Approval also unlocks the final files, in the same step
- [ ] Every download checks the trade state and is written to a log
- [ ] Test that tries to download a locked file

Done when: a commission works end to end, and a test proves the final files cannot be downloaded
before approval.

## Phase 4: Disputes
- [x] Buyer reports a problem during work or review; the payment freezes; creator or admin decides
- [ ] Creator can open a dispute
- [ ] Evidence images, using the file storage from Phase 3
- [ ] List of open trades for admins

Done when: both the dishonest-buyer and the dishonest-creator story end correctly.

## Phase 5: Trust
- [ ] Creator verification level and completed-trade count on profiles
- [ ] Report a listing; admin takedown queue
- [ ] Chat linked to the trade; warning when a message asks to pay outside Arcedia

Done when: a creator's profile shows why a buyer can trust them.

## Phase 6: Quality and launch
- [ ] Backup script and a tested restore
- [ ] Load test with several simultaneous users, results recorded
- [ ] Deploy with HTTPS
- [ ] Final README, prompts log and demo script

Done when: pages load in under 2 seconds and a backup has been restored.

## Team workflow
1. `main` always works. Nobody pushes to it directly after the first import.
2. One branch per task, for example `phase-2/release-lock`.
3. Open a pull request. The automatic checks must pass and one teammate reviews.
4. Anything that moves money or touches buyers' files needs a second reviewer and tests.
5. Record AI prompts in [PROMPTS.md](PROMPTS.md) in the same pull request.

## Suggested split
| Area | Phases | Main folders |
|---|---|---|
| Listings and design | 1 | `services/catalog`, `packages/demo-data`, `apps/web` |
| Payments, trades and files | 2 (done), 3 | `services/trades`, `services/payments`, `services/orders` |
| Trust, chat and disputes | 4, 5 | `services/engagement`, `services/identity` |

## Decisions needed
- Instructor's approval to build on an open-source base
- Which real games go on the approved list; the demo uses invented ones
- Team members and deadline
