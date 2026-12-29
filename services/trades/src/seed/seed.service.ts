import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { TradeActor, TradeMilestone, TradeMove, TradeState } from '@arcedia/contracts';
import { BUYERS, demoOrders, STORES, type DemoOrderLine } from '@arcedia/demo-data';
import { CONFIG, type TradesConfig } from '../config.js';
import { DB, type Database } from '../db/database.module.js';
import { trades } from '../db/schema.js';
import { ObjectStorageService } from '../files/object-storage.service.js';
import { MOVES, type MoveName } from '../trades/trade-moves.js';
import { TradesService } from '../trades/trades.service.js';

const HOUR = 3_600_000;

const PROBLEMS = [
  {
    reason: 'files_broken',
    status: 'open',
    text: 'Two of the files will not open. I tried on two computers.',
  },
  {
    reason: 'not_as_described',
    status: 'escalated',
    text: 'The style is quite different from the preview pictures.',
  },
];

/** The moves that lead to each demo state, with hours after the purchase. */
function story(line: DemoOrderLine): [MoveName, TradeActor, number][] {
  const commission = line.listingType === 'commission';
  const start: [MoveName, TradeActor, number][] = commission
    ? [['fund_commission', 'system', 0.1]]
    : [['fund_asset', 'system', 0.1]];
  if (line.state === 'in_progress') return start;
  if (line.state === 'refunded')
    return [...start, ['deadline_missed', 'system', (line.deliveryDays ?? 1) * 24]];
  const delivered: typeof start = commission ? [...start, ['deliver', 'seller', 72]] : start;
  if (line.state === 'completed') return [...delivered, ['approve', 'buyer', commission ? 90 : 20]];
  if (line.state === 'disputed') return [...delivered, ['dispute', 'buyer', commission ? 80 : 12]];
  return delivered;
}

/** One trade with its timeline for every line of the demo orders, and two open problems. */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CONFIG) private readonly config: TradesConfig,
    private readonly service: TradesService,
    private readonly storage: ObjectStorageService,
  ) {}

  async onApplicationBootstrap() {
    if (this.config.seed) await this.seed();
  }

  async seed() {
    const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(trades);
    if (n > 0) return;
    const stores = new Map(STORES.map((s) => [s.id, s.name]));
    const storeOwners = new Map(STORES.map((s) => [s.id, s.ownerId]));
    const now = Date.now();
    let problems = 0;
    let seededDeliverables = 0;
    const filesToPersist: Array<{ key: string; body: Buffer; contentType: string }> = [];
    await this.service.tx(async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtext('seed:trades'))");
      const { rows: existing } = await tx.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM trades',
      );
      if (existing[0].n > 0) return;
      for (const o of demoOrders())
        for (const l of o.lines) {
          const created = new Date(o.createdAt).getTime();
          const moves = story(l);
          const at = (hours: number) => new Date(Math.min(created + hours * HOUR, now));
          const last = at(moves.at(-1)![2]);
          const amount = l.unitPriceUsd * l.quantity;
          const finished = l.state === 'completed' || l.state === 'refunded';
          const isCommission = l.listingType === 'commission';
          const milestones: TradeMilestone[] =
            isCommission && (l.state === 'in_progress' || l.state === 'reviewing')
              ? [
                  {
                    title: 'Concept Sketch & Blockout',
                    status: 'approved',
                    note: 'Approved silhouette and color palette.',
                    updatedAt: at(24).toISOString(),
                  },
                  {
                    title: 'Final Production Files & Source',
                    status: l.state === 'reviewing' ? 'submitted' : 'pending',
                    ...(l.state === 'reviewing' && {
                      note: 'Final package uploaded to SafeTrade vault.',
                    }),
                    updatedAt: last.toISOString(),
                  },
                ]
              : [];
          // Open demo trades get fresh deadlines, so the sweeper does not finish them at once.
          await tx.query(
            `INSERT INTO trades (id, reference, order_id, order_number, seller_order_id, product_id,
               title, image, quantity, type, buyer_id, buyer_name, store_id, store_name, amount,
               currency, state, brief, license, asset_version, delivery_days, revisions_left,
               deliver_by, review_until, milestones, refund_amount, announced_at, settled_at, version, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'USD',$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$26,$27,$28,$29)`,
            [
              l.tradeId,
              l.tradeReference,
              o.id,
              o.number,
              l.sellerOrderId,
              l.productId,
              l.title,
              l.image,
              l.quantity,
              l.listingType,
              o.buyerId,
              o.buyerName,
              l.storeId,
              stores.get(l.storeId) ?? 'Creator',
              amount,
              l.state,
              isCommission ? o.brief : null,
              l.unitPriceUsd >= 2500 ? 'commercial' : 'personal',
              '1.2.0',
              l.deliveryDays,
              l.revisions ?? 0,
              l.state === 'in_progress' ? new Date(now + (l.deliveryDays ?? 3) * 24 * HOUR) : null,
              l.state === 'reviewing' ? new Date(now + 40 * HOUR) : null,
              JSON.stringify(milestones),
              l.state === 'refunded' ? amount : 0,
              finished ? last : null,
              moves.length + 1,
              o.createdAt,
              last,
            ],
          );
          // Seed SafeTrade Phase 3 vault files for demo buyer / demo seller trades so Library &
          // escrow-locked downloads work immediately out-of-the-box.
          const isDemoActor = o.buyerId === BUYERS[0].id || l.storeId === STORES[0].id;
          if (
            isDemoActor &&
            (l.state === 'completed' || l.state === 'reviewing') &&
            seededDeliverables < 16
          ) {
            seededDeliverables++;
            const uploader = storeOwners.get(l.storeId) ?? STORES[0].ownerId;
            const slugName = l.title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .slice(0, 40);
            const filename = `${slugName}-v1.2.0-package.txt`;
            const body = Buffer.from(
              [
                `ARCEDIA SAFETRADE VERIFIED DELIVERABLE`,
                `======================================`,
                `Product:   ${l.title}`,
                `Trade Ref: ${l.tradeReference}`,
                `Creator:   ${stores.get(l.storeId) ?? 'Creator'}`,
                `Buyer:     ${o.buyerName}`,
                `Version:   1.2.0`,
                `License:   ${l.unitPriceUsd >= 2500 ? 'Commercial' : 'Personal'}`,
                ``,
                `This package passed Arcedia SafeTrade malware scanning and is cryptographically`,
                `bound to order #${o.number}. Download verified via 60-second signed link.`,
              ].join('\n'),
              'utf8',
            );
            const sha256 = createHash('sha256').update(body).digest('hex');
            const storageKey = `trades/${l.tradeId}/${sha256.slice(0, 12)}-${filename}`;
            const { rows: delRows } = await tx.query<{ id: string }>(
              `INSERT INTO deliveries (trade_id, version, message, created_by, created_at)
               VALUES ($1, 1, $2, $3, $4) RETURNING id`,
              [
                l.tradeId,
                'Uploaded v1.2.0 verified deliverable package with documentation and license manifest.',
                uploader,
                last,
              ],
            );
            await tx.query(
              `INSERT INTO trade_files (trade_id, delivery_id, kind, filename, content_type, size_bytes, sha256, storage_key, scan_status, watermarked, uploaded_by, created_at)
               VALUES ($1, $2, 'final', $3, 'text/plain', $4, $5, $6, 'clean', false, $7, $8)`,
              [l.tradeId, delRows[0].id, filename, body.length, sha256, storageKey, uploader, last],
            );
            filesToPersist.push({ key: storageKey, body, contentType: 'text/plain' });
          }
          const problem = l.state === 'disputed' ? PROBLEMS[problems++ % PROBLEMS.length] : null;
          let from: TradeState | null = null;
          const timeline: [TradeMove, TradeActor, number][] = [['placed', 'buyer', 0], ...moves];
          for (const [move, actor, hours] of timeline) {
            const to: TradeState = move === 'placed' ? 'awaiting_payment' : MOVES[move].to;
            await tx.query(
              `INSERT INTO trade_events (trade_id, from_state, to_state, actor, reason, note, at)
               VALUES ($1,$2,$3,$4,$5,$6,$7)`,
              [
                l.tradeId,
                from,
                to,
                actor,
                move,
                move === 'dispute' ? problem!.text : null,
                at(hours),
              ],
            );
            from = to;
          }
          if (!problem) continue;
          const { rows } = await tx.query<{ id: string }>(
            `INSERT INTO disputes (trade_id, order_id, seller_order_id, store_id, buyer_id, reason, description, requested_amount, max_amount, currency, status, seller_deadline)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,'USD',$9, now() + interval '48 hours') RETURNING id`,
            [
              l.tradeId,
              o.id,
              l.sellerOrderId,
              l.storeId,
              o.buyerId,
              problem.reason,
              problem.text,
              amount,
              problem.status,
            ],
          );
          await tx.query(
            `INSERT INTO dispute_messages (dispute_id, author_id, author_role, text) VALUES ($1,$2,'buyer',$3)`,
            [rows[0].id, o.buyerId, problem.text],
          );
        }
    });
    for (const file of filesToPersist) {
      await this.storage.put(file.key, file.body, file.contentType).catch((err) => {
        this.logger.warn(
          `demo vault file write skipped for ${file.key}: ${(err as Error).message}`,
        );
      });
    }
    this.logger.log(`demo trades, problems, and ${filesToPersist.length} vault files loaded`);
  }
}
