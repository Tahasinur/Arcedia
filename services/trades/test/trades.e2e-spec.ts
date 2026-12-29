import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { ListingType } from '@arcedia/contracts';
import { addOrder, BUYER, resetDatabase, setOrderStatus, STORE, token } from './setup-env.js';

describe('Trades service (e2e)', () => {
  let app: INestApplication;
  let db: pg.Client;
  let buyer: string;
  let seller: string;
  let admin: string;
  let stranger: string;
  let trades: import('../src/trades/trades.service.js').TradesService;
  let disputes: import('../src/disputes/disputes.service.js').DisputesService;

  const http = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const post = (who: string, path: string, body: object = {}) =>
    http().post(path).set(as(who)).send(body);
  const read = async (id: string, who = buyer) =>
    (await http().get(`/trades/${id}`).set(as(who))).body;
  const events = async (tradeId: string) =>
    (
      await db.query(
        `SELECT payload->>'type' AS type, payload->'data' AS data FROM outbox
         WHERE payload->'data'->>'tradeId' = $1 ORDER BY id`,
        [tradeId],
      )
    ).rows as { type: string; data: Record<string, unknown> }[];
  /** A paid trade: a commission the creator is working on, or an asset the buyer is checking. */
  const paid = async (type: ListingType, revisions = 1) => {
    const orderId = addOrder([type], revisions);
    await trades.fundOrder(orderId);
    return (await trades.createForOrder(orderId))[0];
  };
  const passDeadline = (id: string) =>
    db.query(
      `UPDATE trades SET deliver_by = deliver_by - interval '100 days', review_until = review_until - interval '100 days' WHERE id = $1`,
      [id],
    );

  beforeAll(async () => {
    await resetDatabase();
    process.env.SEED_DEMO_DATA = 'false';
    const { AppModule } = await import('../src/app.module.js');
    const { configureService } = await import('@arcedia/service-kit');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureService(app, { name: 'trades', port: 0, title: 'Trades', description: '' });
    await app.init();
    trades = app.get((await import('../src/trades/trades.service.js')).TradesService);
    disputes = app.get((await import('../src/disputes/disputes.service.js')).DisputesService);
    db = new pg.Client({ connectionString: process.env.TRADES_DATABASE_URL });
    await db.connect();
    buyer = await token(BUYER);
    seller = await token('0f3a5c1e-4444-4a1b-8c1d-000000000004', ['buyer', 'seller'], STORE);
    admin = await token('0f3a5c1e-5555-4a1b-8c1d-000000000005', ['buyer', 'admin']);
    stranger = await token('0f3a5c1e-8888-4a1b-8c1d-000000000008');
  });

  afterAll(async () => {
    await db?.end();
    await app?.close();
  });

  describe('following an order', () => {
    it('makes one trade per line, once, even when told twice at the same time', async () => {
      const orderId = addOrder(['asset', 'commission', 'commission']);
      await Promise.all([trades.createForOrder(orderId), trades.createForOrder(orderId)]);
      const list = await trades.createForOrder(orderId);
      expect(list).toHaveLength(3);
      expect(list.every((t) => t.state === 'awaiting_payment')).toBe(true);
      // The brief belongs to the custom work only.
      expect(list.filter((t) => t.brief)).toHaveLength(2);
    });

    it('starts commissions and opens assets for checking when the order is paid', async () => {
      const orderId = addOrder(['asset', 'commission']);
      await trades.fundOrder(orderId);
      await trades.fundOrder(orderId);
      const list = await trades.createForOrder(orderId);
      const asset = list.find((t) => t.type === 'asset')!;
      const commission = list.find((t) => t.type === 'commission')!;
      expect(asset).toMatchObject({ state: 'reviewing', deliverBy: null });
      expect(commission).toMatchObject({ state: 'in_progress', reviewUntil: null });
      const hours = (d: Date | null) => Math.round((d!.getTime() - Date.now()) / 3_600_000);
      expect(hours(asset.reviewUntil)).toBe(48);
      expect(hours(commission.deliverBy)).toBe(7 * 24);
      expect((await events(asset.id)).map((e) => e.type)).toEqual(['trade.funded']);
    });

    it('cancels unpaid trades, and never a paid one', async () => {
      const unpaid = addOrder(['asset']);
      await trades.createForOrder(unpaid);
      await trades.cancelOrder(unpaid);
      expect((await trades.createForOrder(unpaid))[0].state).toBe('cancelled');
      await trades.fundOrder(unpaid);
      expect((await trades.createForOrder(unpaid))[0].state).toBe('cancelled');
      const t = await paid('asset');
      await trades.cancelOrder(t.orderId);
      expect((await read(t.id)).state).toBe('reviewing');
    });

    it('finds out by itself when the payment event was lost', async () => {
      const orderId = addOrder(['commission']);
      const [t] = await trades.createForOrder(orderId);
      setOrderStatus(orderId, 'pending_payment');
      await trades.checkUnpaid(0);
      expect((await read(t.id)).state).toBe('awaiting_payment');
      setOrderStatus(orderId, 'paid');
      await trades.checkUnpaid(0);
      expect((await read(t.id)).state).toBe('in_progress');
    });
  });

  describe('a commission', () => {
    it('goes from delivery to changes to approval, and only the right person can act', async () => {
      const { id } = await paid('commission', 1);
      const message = 'Ready to look at';
      await post(buyer, `/trades/${id}/deliver`, { message }).expect(403);
      await post(stranger, `/trades/${id}/deliver`, { message }).expect(403);
      await post(buyer, `/trades/${id}/approve`).expect(409);
      await post(seller, `/trades/${id}/deliver`, { message: ' ' }).expect(400);

      const delivered = await post(seller, `/trades/${id}/deliver`, { message }).expect(200);
      expect(delivered.body).toMatchObject({
        state: 'reviewing',
        deliverBy: null,
        allowed: ['dispute'],
      });
      expect((await read(id)).allowed).toEqual(['request_changes', 'approve', 'dispute']);
      await post(seller, `/trades/${id}/approve`).expect(403);

      const change = { message: 'A yellow coat please' };
      await post(buyer, `/trades/${id}/request-changes`, change).expect(200);
      await post(seller, `/trades/${id}/deliver`, { message: 'Yellow now' }).expect(200);
      // The price included one round of changes.
      await post(buyer, `/trades/${id}/request-changes`, change).expect(409);
      const done = await post(buyer, `/trades/${id}/approve`).expect(200);
      expect(done.body).toMatchObject({ state: 'completed', allowed: [], reviewUntil: null });
      expect(done.body.events.map((e: { reason: string }) => e.reason)).toEqual([
        'placed',
        'fund_commission',
        'deliver',
        'request_changes',
        'deliver',
        'approve',
      ]);
      await post(buyer, `/trades/${id}/approve`).expect(409);
      const ends = (await events(id)).filter((e) => e.type === 'trade.completed');
      expect(ends).toHaveLength(1);
      expect(ends[0].data).toMatchObject({ refundAmount: 0, version: 6 });
    });

    it('is refunded when the creator misses the deadline', async () => {
      const { id } = await paid('commission');
      expect(await trades.applyTimers()).toBe(0);
      await passDeadline(id);
      // Too late, even though the sweeper has not run yet.
      await post(seller, `/trades/${id}/deliver`, { message: 'Sorry, here it is' }).expect(409);
      expect(await trades.applyTimers()).toBe(1);
      expect(await trades.applyTimers()).toBe(0);
      expect(await read(id)).toMatchObject({ state: 'refunded', refundAmount: 5000 });
      expect((await events(id)).map((e) => e.type)).toEqual(['trade.funded', 'trade.refund_due']);
      await post(seller, `/trades/${id}/deliver`, { message: 'Sorry, here it is' }).expect(409);
    });
  });

  it('completes when the buyer says nothing until the review ends', async () => {
    const { id } = await paid('asset');
    await passDeadline(id);
    await post(buyer, '/disputes', {
      tradeId: id,
      reason: 'late',
      description: 'Reported after the review ended',
    }).expect(409);
    await trades.applyTimers();
    const trade = await read(id);
    expect(trade.state).toBe('completed');
    expect(trade.events.at(-1)).toMatchObject({ reason: 'review_ended', actor: 'system' });
  });

  it('ends only once when approval, a report and the timer arrive together', async () => {
    const seen = new Set<string>();
    for (let round = 0; round < 15; round++) {
      const { id } = await paid('asset');
      const report = { tradeId: id, reason: 'late', description: 'Something is wrong here' };
      const answers = await Promise.all([
        post(buyer, `/trades/${id}/approve`),
        post(buyer, '/disputes', report),
        post(buyer, `/trades/${id}/approve`),
        trades.move(id, 'review_ended', 'system').then(() => ({ status: 0 })),
      ]);
      expect(answers.filter((a) => a.status === 200 || a.status === 201)).toHaveLength(1);
      const types = (await events(id)).map((e) => e.type);
      const ending = types.filter((t) =>
        ['trade.completed', 'trade.refund_due', 'trade.disputed'].includes(t),
      );
      expect(ending).toHaveLength(1);
      seen.add(ending[0]);
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  describe('problems', () => {
    const report = async (type: ListingType, amount?: number) => {
      const { id } = await paid(type);
      const res = await post(buyer, '/disputes', {
        tradeId: id,
        reason: 'files_broken',
        description: 'Two files do not open',
        amount,
      }).expect(201);
      return { id, disputeId: res.body.id as string, body: res.body };
    };

    it('freezes the trade: no approval, no timer, no second report', async () => {
      const { id, body } = await report('asset', 99_000);
      expect(body).toMatchObject({ status: 'open', requestedAmount: 5000, viewerRole: 'buyer' });
      expect(await read(id)).toMatchObject({ state: 'disputed', reviewUntil: null, allowed: [] });
      await post(buyer, `/trades/${id}/approve`).expect(409);
      await passDeadline(id);
      await trades.applyTimers();
      expect((await read(id)).state).toBe('disputed');
      await post(buyer, '/disputes', {
        tradeId: id,
        reason: 'late',
        description: 'Trying a second time',
      }).expect(409);
      expect((await events(id)).some((e) => e.type === 'trade.completed')).toBe(false);
    });

    it('is open to trade participants and refuses strangers (BIZ-04)', async () => {
      const { id } = await paid('commission');
      const body = { tradeId: id, reason: 'late', description: 'Nothing has arrived yet' };
      await post(stranger, '/disputes', body).expect(403);
      await post(buyer, '/disputes', body).expect(201);
    });

    it('lets both sides talk, but not strangers', async () => {
      const { disputeId } = await report('asset');
      await post(seller, `/disputes/${disputeId}/messages`, { text: 'Which files?' }).expect(200);
      await http().get(`/disputes/${disputeId}`).set(as(stranger)).expect(403);
      const { body } = await http().get(`/disputes/${disputeId}`).set(as(buyer)).expect(200);
      expect(body.messages.map((m: { authorRole: string }) => m.authorRole)).toEqual([
        'buyer',
        'seller',
      ]);
    });

    it('refunds everything when the creator accepts', async () => {
      const { id, disputeId } = await report('asset');
      await post(seller, `/disputes/${disputeId}/respond`, { action: 'accept' }).expect(200);
      expect(await read(id)).toMatchObject({ state: 'refunded', refundAmount: 5000 });
      expect((await events(id)).at(-1)!.type).toBe('trade.refund_due');
    });

    it('lets an admin split the money after the creator rejects', async () => {
      const { id, disputeId } = await report('asset');
      await post(seller, `/disputes/${disputeId}/respond`, { action: 'reject' }).expect(200);
      await post(seller, `/disputes/${disputeId}/respond`, { action: 'accept' }).expect(400);
      const path = `/admin/disputes/${disputeId}/resolve`;
      const split = { resolution: 'partial_refund', amount: 1200 };
      await post(buyer, path, split).expect(403);
      await post(buyer, `/disputes/${disputeId}/escalate`).expect(200);
      const { body } = await post(admin, path, split).expect(200);
      expect(body).toMatchObject({ status: 'resolved', refundAmount: 1200 });
      expect(await read(id)).toMatchObject({ state: 'completed', refundAmount: 1200 });
      expect((await events(id)).at(-1)).toMatchObject({
        type: 'trade.completed',
        data: { refundAmount: 1200 },
      });
      await post(admin, path, split).expect(400);
    });

    it('pays the creator when an admin rejects the report', async () => {
      const { id, disputeId } = await report('commission');
      await post(admin, `/admin/disputes/${disputeId}/resolve`, { resolution: 'rejected' }).expect(
        200,
      );
      expect(await read(id)).toMatchObject({ state: 'completed', refundAmount: 0 });
    });

    it('settles once when the creator and an admin decide together', async () => {
      const { id, disputeId } = await report('asset');
      const answers = await Promise.all([
        post(seller, `/disputes/${disputeId}/respond`, { action: 'accept' }),
        post(admin, `/admin/disputes/${disputeId}/resolve`, { resolution: 'rejected' }),
      ]);
      expect(answers.filter((a) => a.status === 200)).toHaveLength(1);
      const ends = (await events(id)).filter((e) => /completed|refund_due/.test(e.type));
      expect(ends).toHaveLength(1);
    });

    it('goes to an admin when the creator never answers', async () => {
      const { disputeId } = await report('asset');
      await db.query(
        `UPDATE disputes SET seller_deadline = now() - interval '1 minute' WHERE id = $1`,
        [disputeId],
      );
      expect(await disputes.escalateOverdue()).toBe(1);
      const { body } = await http().get(`/disputes/${disputeId}`).set(as(buyer));
      expect(body.status).toBe('escalated');
    });
  });

  it('repeats the decision until payments confirms, then stops', async () => {
    const { id, sellerOrderId } = await paid('asset');
    await post(buyer, `/trades/${id}/approve`).expect(200);
    const sent = async () => (await events(id)).filter((e) => e.type === 'trade.completed');
    expect(await trades.remindPayments(3600)).toBe(0);
    await trades.remindPayments(-1);
    expect((await sent()).map((e) => e.data.repeat ?? false)).toEqual([false, true]);
    // A refund confirmation does not settle a completed trade.
    await trades.settle(sellerOrderId, 'refund');
    expect((await read(id)).settledAt).toBeNull();
    await trades.settle(sellerOrderId, 'payout');
    expect((await read(id)).settledAt).not.toBeNull();
    await trades.remindPayments(-1);
    expect(await sent()).toHaveLength(2);
  });

  it('shows a public status without names, messages or the brief', async () => {
    const { id, reference } = await paid('commission');
    await post(seller, `/trades/${id}/deliver`, { message: 'Secret note' }).expect(200);
    const { body } = await http().get(`/trades/track/${reference.toLowerCase()}`).expect(200);
    expect(body).toMatchObject({ reference, storeName: 'Pixel Foundry', state: 'reviewing' });
    expect(JSON.stringify(body)).not.toMatch(/Maya|lighthouse|Secret|Custom character/);
    await http().get('/trades/track/AR1').expect(404);
    await http().get(`/trades/${id}`).expect(401);
    await http().get(`/trades/${id}`).set(as(stranger)).expect(403);
    const mine = await http().get('/trades?as=seller').set(as(stranger)).expect(200);
    expect(mine.body).toEqual([]);
  });

  it('keeps the timeline unchangeable', async () => {
    await expect(db.query(`UPDATE trade_events SET note = 'edited'`)).rejects.toThrow(/cannot be/);
    await expect(db.query('DELETE FROM trade_events')).rejects.toThrow(/cannot be/);
  });

  it('rejects seller response after expired deadline (FUN-08), trims blank dispute text (FUN-13), and preserves terminal move reason in settle() (FUN-11)', async () => {
    const { id: tradeId } = await paid('asset');
    await post(buyer, '/disputes', {
      tradeId,
      reason: 'files_broken',
      description: '          ',
    }).expect(400);

    const { body: opened } = await post(buyer, '/disputes', {
      tradeId,
      reason: 'files_broken',
      description: 'Files are corrupted on download',
    }).expect(201);
    await db.query(
      `UPDATE disputes SET seller_deadline = now() - interval '2 minutes' WHERE id = $1`,
      [opened.id],
    );
    await post(seller, `/disputes/${opened.id}/respond`, { action: 'reject' }).expect(409);

    // Auto-approved trade via review_ended preserves reason='review_ended' in trade.settled.
    const { id: autoId, sellerOrderId } = await paid('asset');
    await db.query(`UPDATE trades SET review_until = now() - interval '1 minute' WHERE id = $1`, [
      autoId,
    ]);
    await trades.applyTimers();
    await trades.settle(sellerOrderId, 'payout');
    const settled = (await events(autoId)).find((e) => e.type === 'trade.settled');
    expect(settled?.data.reason).toBe('review_ended');

    // Trades and disputes store amounts in BIGINT (handles values > 2^31-1 safely).
    const bigAmount = 3_000_000_000;
    const bigOrderId = addOrder(['asset'], 1, bigAmount);
    await trades.fundOrder(bigOrderId);
    const [bigTrade] = await trades.createForOrder(bigOrderId);
    expect(bigTrade.amount).toBe(bigAmount);
    const bigDispute = await post(buyer, '/disputes', {
      tradeId: bigTrade.id,
      reason: 'files_broken',
      description: 'High value order files are corrupted',
      amount: bigAmount,
    }).expect(201);
    expect(bigDispute.body.requestedAmount).toBe(bigAmount);
    expect(bigDispute.body.maxAmount).toBe(bigAmount);

    // Listing seller disputes for a user without a storeId returns [] cleanly (CODE-05).
    const noStoreRes = await http().get('/disputes?as=seller').set(as(buyer)).expect(200);
    expect(noStoreRes.body).toEqual([]);
  });

  describe('Sprint 6: SafeTrade Phase 3 files, malware scan, PDF licenses & commission engine', () => {
    it('enforces escrow file lock (403 before approve -> 200 signed download + download_log after approve) and rejects EICAR malware (BIZ-01, BIZ-11)', async () => {
      const orderId = addOrder(['commission'], 2, 7500, {
        requireAcceptance: true,
        license: 'commercial',
      });
      await trades.fundOrder(orderId);
      const [t] = await trades.createForOrder(orderId);
      expect(t.state).toBe('pending_acceptance');

      // Creator accepts pending commission brief -> transitions to in_progress (BIZ-03).
      const accepted = await post(seller, `/trades/${t.id}/accept`, {
        message: 'Starting sketch today',
      }).expect(200);
      expect(accepted.body.state).toBe('in_progress');
      expect(accepted.body.deliverBy).toBeTruthy();

      // EICAR antivirus test file is rejected with 422 before storage (BIZ-01).
      const eicar = Buffer.from(
        'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
        'ascii',
      ).toString('base64');
      await post(seller, `/trades/${t.id}/files`, {
        kind: 'final',
        filename: 'infected.txt',
        contentType: 'text/plain',
        dataBase64: eicar,
      }).expect(422);

      // Creator uploads watermarked preview image + locked final zip archive.
      const previewBytes = Buffer.from('PNG-PREVIEW-CONTENT');
      const finalBytes = Buffer.from('PK\x03\x04FINAL-GAME-ASSET-ARCHIVE');
      const preview = await post(seller, `/trades/${t.id}/files`, {
        kind: 'preview',
        filename: 'preview.png',
        contentType: 'image/png',
        dataBase64: previewBytes.toString('base64'),
      }).expect(201);
      expect(preview.body.watermarked).toBe(true);

      const finalFile = await post(seller, `/trades/${t.id}/files`, {
        kind: 'final',
        filename: 'character-pack.zip',
        contentType: 'application/zip',
        dataBase64: finalBytes.toString('base64'),
      }).expect(201);
      expect(finalFile.body.sha256).toMatch(/^[a-f0-9]{64}$/);

      // Creator proposes +4 day deadline extension & buyer accepts -> deliverBy shifts forward (BIZ-05).
      const beforeDeliverBy = new Date(accepted.body.deliverBy).getTime();
      await post(seller, `/trades/${t.id}/extend-request`, {
        days: 4,
        reason: 'Adding extra idle animation frames',
      }).expect(200);
      const extended = await post(buyer, `/trades/${t.id}/extend-respond`, {
        accept: true,
      }).expect(200);
      expect(new Date(extended.body.deliverBy).getTime()).toBeGreaterThan(
        beforeDeliverBy + 3 * 86_400_000,
      );

      // Milestones & buyer approval (BIZ-06).
      await post(seller, `/trades/${t.id}/milestones`, {
        milestones: [
          { title: 'Rough sketch', status: 'submitted' },
          { title: 'Final export', status: 'pending' },
        ],
      }).expect(200);
      const afterMilestone = await post(buyer, `/trades/${t.id}/milestones/0/approve`).expect(200);
      expect(afterMilestone.body.milestones[0].status).toBe('approved');

      // Deliver work -> reviewing.
      await post(seller, `/trades/${t.id}/deliver`, {
        message: 'Uploaded preview and final archive.',
      }).expect(200);

      // Buyer can download preview immediately, but final file is LOCKED (403) before approval!
      await post(buyer, `/trades/${t.id}/files/${preview.body.id}/download-url`).expect(200);
      await post(buyer, `/trades/${t.id}/files/${finalFile.body.id}/download-url`).expect(403);
      await http().get(`/trades/${t.id}/license.pdf`).set(as(buyer)).expect(403);

      // Buyer approves -> final file immediately unlocks (200 signed URL + download_log entry)!
      await post(buyer, `/trades/${t.id}/approve`).expect(200);
      const signed = await post(
        buyer,
        `/trades/${t.id}/files/${finalFile.body.id}/download-url`,
      ).expect(200);
      expect(signed.body.sha256).toBe(finalFile.body.sha256);

      const tokenPath = (signed.body.url as string).replace('/api/bff', '');
      const downloaded = await http()
        .get(tokenPath)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(Buffer.from(c)));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect((downloaded.body as Buffer).equals(finalBytes)).toBe(true);

      const { rows: logRows } = await db.query(
        'SELECT * FROM download_log WHERE trade_id = $1 AND file_id = $2',
        [t.id, finalFile.body.id],
      );
      expect(logRows).toHaveLength(1);

      // Signed PDF License Certificate includes deliverable SHA-256 (BIZ-11).
      const licensePdf = await http()
        .get(`/trades/${t.id}/license.pdf`)
        .set(as(buyer))
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(Buffer.from(c)));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(licensePdf.headers['content-type']).toContain('application/pdf');
      const pdfStr = (licensePdf.body as Buffer).toString('latin1');
      expect(pdfStr.startsWith('%PDF-1.4\n')).toBe(true);
      expect(pdfStr).toContain(finalFile.body.sha256);

      // Post-approval tip + Buyer Library (BIZ-06, BIZ-10).
      const tipped = await post(buyer, `/trades/${t.id}/tip`, { amount: 500 }).expect(200);
      expect(tipped.body.tipAmount).toBe(500);

      const lib = await http().get('/trades/library/mine').set(as(buyer)).expect(200);
      const entry = lib.body.find((x: { tradeId: string }) => x.tradeId === t.id);
      expect(entry).toBeTruthy();
      expect(entry.files).toHaveLength(1);
    });

    it('supports creator-initiated disputes, mutual cancellation, and live store queue (BIZ-04, BIZ-06)', async () => {
      // Creator-initiated dispute
      const t1 = await paid('commission');
      const creatorDispute = await post(seller, '/disputes', {
        tradeId: t1.id,
        reason: 'not_as_described',
        description: 'Buyer scope changed drastically beyond original brief',
      }).expect(201);
      expect(creatorDispute.body.status).toBe('escalated');

      // Mutual cancellation -> refunded + trade.refund_due outbox
      const t2 = await paid('commission');
      await post(seller, `/trades/${t2.id}/cancel-request`, {
        message: 'Schedule conflict, proposing full refund',
      }).expect(200);
      // Same party cannot confirm their own cancellation request
      await post(seller, `/trades/${t2.id}/cancel-accept`).expect(403);
      const cancelled = await post(buyer, `/trades/${t2.id}/cancel-accept`).expect(200);
      expect(cancelled.body.state).toBe('refunded');

      // Live public queue endpoint
      const queue = await http().get(`/trades/stores/${STORE}/queue?maxSlots=5`).expect(200);
      expect(queue.body.maxSlots).toBe(5);
      expect(typeof queue.body.openSlots).toBe('number');
    });
  });
});
