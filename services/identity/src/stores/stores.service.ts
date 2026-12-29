import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, ilike } from 'drizzle-orm';
import type pg from 'pg';
import type { StoreSocialLinks } from '@arcedia/contracts';
import { EventBus, stageEvent } from '@arcedia/service-kit';
import { AuditService, type RequestMeta } from '../audit/audit.service.js';
import { TokensService } from '../auth/tokens.service.js';
import { DB, POOL, type Database } from '../db/database.module.js';
import { stores, users } from '../db/schema.js';

export const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 80);

export interface OpenStoreInput {
  name: string;
  description?: string;
  city?: string;
  accentColor?: string;
}

@Injectable()
export class StoresService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(POOL) private readonly pool: pg.Pool,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
    private readonly bus: EventBus,
  ) {}

  /** Any verified buyer can open a store: they get the seller role and fresh tokens that carry it. */
  async open(userId: string, input: OpenStoreInput, meta: RequestMeta) {
    const [owner] = await this.db
      .select({ id: users.id, emailVerifiedAt: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.id, userId));
    if (!owner) throw new NotFoundException('User not found');
    if (!owner.emailVerifiedAt) {
      throw new ForbiddenException('Verify your email before opening a store');
    }
    const [existing] = await this.db.select().from(stores).where(eq(stores.ownerId, userId));
    if (existing) throw new ConflictException('You already have a store');

    let slug = slugify(input.name) || 'store';
    const [taken] = await this.db
      .select({ id: stores.id })
      .from(stores)
      .where(eq(stores.slug, slug));
    if (taken) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO stores (owner_id, name, slug, description, city, accent_color)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          userId,
          input.name.trim(),
          slug,
          input.description ?? '',
          input.city ?? '',
          input.accentColor ?? '#8246c1',
        ],
      );
      await client.query(
        `UPDATE users SET roles = array_append(roles, 'seller'), updated_at = now()
         WHERE id = $1 AND NOT ('seller' = ANY(roles))`,
        [userId],
      );
      await stageEvent(
        client,
        this.bus.build('store.opened', {
          storeId: rows[0].id,
          ownerId: userId,
          name: input.name.trim(),
          slug,
        }),
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      const pgErr = error as { code?: string; constraint?: string };
      if (pgErr.code === '23505') {
        if (pgErr.constraint === 'stores_owner_key') {
          throw new ConflictException('You already have a store');
        }
        throw new ConflictException('Store name already taken, please try again');
      }
      throw error;
    } finally {
      client.release();
    }
    await this.audit.record('store_opened', userId, meta, { slug });
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    return this.tokens.issue(user, meta);
  }

  async update(
    userId: string,
    patch: Partial<OpenStoreInput> & {
      logoUrl?: string | null;
      vacationMode?: boolean;
      pauseCommissions?: boolean;
      maxCommissionSlots?: number;
      socialLinks?: StoreSocialLinks;
    },
  ) {
    const [store] = await this.db.select().from(stores).where(eq(stores.ownerId, userId));
    if (!store) throw new NotFoundException('You do not have a store');
    if (store.status !== 'active') throw new ForbiddenException('This store is suspended');

    const sets: string[] = [];
    const values: unknown[] = [store.id];
    const add = (col: string, val: unknown) => {
      values.push(val);
      sets.push(`${col} = $${values.length}`);
    };
    if (patch.name !== undefined) add('name', patch.name.trim());
    if (patch.description !== undefined) add('description', patch.description);
    if (patch.city !== undefined) add('city', patch.city);
    if (patch.accentColor !== undefined) add('accent_color', patch.accentColor);
    if (patch.logoUrl !== undefined) add('logo_url', patch.logoUrl);
    if (patch.vacationMode !== undefined) add('vacation_mode', patch.vacationMode);
    if (patch.pauseCommissions !== undefined) add('pause_commissions', patch.pauseCommissions);
    if (patch.maxCommissionSlots !== undefined)
      add('max_commission_slots', patch.maxCommissionSlots);
    if (patch.socialLinks !== undefined) {
      const cleaned: StoreSocialLinks = {};
      for (const key of ['website', 'twitter', 'github', 'artstation', 'itch'] as const) {
        const val = patch.socialLinks[key]?.trim();
        if (val) cleaned[key] = val;
      }
      add('social_links', JSON.stringify(cleaned));
    }
    if (!sets.length) return store;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{
        id: string;
        name: string;
        slug: string;
        logo_url: string | null;
      }>(
        `UPDATE stores SET ${sets.join(', ')} WHERE id = $1 RETURNING id, name, slug, logo_url`,
        values,
      );
      if (!rows[0]) throw new NotFoundException('You do not have a store');
      await stageEvent(
        client,
        this.bus.build('store.updated', {
          storeId: rows[0].id,
          name: rows[0].name,
          slug: rows[0].slug,
          logoUrl: rows[0].logo_url,
        }),
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    const [updated] = await this.db.select().from(stores).where(eq(stores.id, store.id));
    return updated;
  }

  async mine(userId: string) {
    const [store] = await this.db.select().from(stores).where(eq(stores.ownerId, userId));
    if (!store) throw new NotFoundException('You do not have a store');
    return store;
  }

  list(search?: string, limit?: number) {
    const safeLimit = Math.min(
      200,
      Math.max(1, Number.isFinite(limit) ? Math.floor(Number(limit)) : 100),
    );
    return this.db
      .select({
        id: stores.id,
        name: stores.name,
        slug: stores.slug,
        description: stores.description,
        city: stores.city,
        logoUrl: stores.logoUrl,
        accentColor: stores.accentColor,
        createdAt: stores.createdAt,
      })
      .from(stores)
      .where(
        and(eq(stores.status, 'active'), search ? ilike(stores.name, `%${search}%`) : undefined),
      )
      .orderBy(asc(stores.name))
      .limit(safeLimit);
  }

  async bySlug(slug: string) {
    const [store] = await this.db
      .select({
        id: stores.id,
        name: stores.name,
        slug: stores.slug,
        description: stores.description,
        city: stores.city,
        logoUrl: stores.logoUrl,
        accentColor: stores.accentColor,
        payoutsEnabled: stores.payoutsEnabled,
        vacationMode: stores.vacationMode,
        pauseCommissions: stores.pauseCommissions,
        maxCommissionSlots: stores.maxCommissionSlots,
        socialLinks: stores.socialLinks,
        verifiedTier: stores.verifiedTier,
        completedTradesCount: stores.completedTradesCount,
        createdAt: stores.createdAt,
        ownerName: users.name,
      })
      .from(stores)
      .innerJoin(users, eq(users.id, stores.ownerId))
      .where(and(eq(stores.slug, slug), eq(stores.status, 'active')));
    if (!store) throw new NotFoundException('Store not found');
    return store;
  }

  async setPayoutsEnabled(storeId: string) {
    await this.db.update(stores).set({ payoutsEnabled: true }).where(eq(stores.id, storeId));
  }

  /** Increments completed SafeTrade count and promotes creator verification tier automatically. */
  async recordCompletedTrade(storeId: string) {
    await this.pool.query(
      `UPDATE stores
       SET completed_trades_count = completed_trades_count + 1,
           verified_tier = CASE
             WHEN completed_trades_count + 1 >= 25 THEN 'partner'
             WHEN completed_trades_count + 1 >= 5 THEN 'verified'
             ELSE verified_tier
           END
       WHERE id = $1`,
      [storeId],
    );
  }

  /**
   * Automated DMCA 3-strike repeat-infringer enforcement (Phase 5 Trust & Safety):
   * deduplicates by `claimId` inside the transaction so at-least-once event redelivery can never
   * amplify a single claim into multiple strikes, and suspends the store at strike >= 3.
   */
  async recordDmcaStrike(storeId: string, claimId: string, reason: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`dmca:${storeId}`]);
      const { rows: seen } = await client.query(
        `SELECT 1 FROM audit_events WHERE action = 'dmca_strike' AND metadata->>'claimId' = $1 LIMIT 1`,
        [claimId],
      );
      if (seen.length > 0) {
        const { rows: current } = await client.query<{ dmca_strikes: number; status: string }>(
          'SELECT dmca_strikes, status FROM stores WHERE id = $1',
          [storeId],
        );
        await client.query('COMMIT');
        return current[0] ?? null;
      }
      const { rows } = await client.query<{ dmca_strikes: number; status: string }>(
        `UPDATE stores
         SET dmca_strikes = dmca_strikes + 1,
             status = CASE WHEN dmca_strikes + 1 >= 3 THEN 'suspended' ELSE status END
         WHERE id = $1
         RETURNING dmca_strikes, status`,
        [storeId],
      );
      const row = rows[0];
      await client.query(
        `INSERT INTO audit_events (action, metadata) VALUES ('dmca_strike', $1::jsonb)`,
        [JSON.stringify({ storeId, claimId, reason, strikes: row?.dmca_strikes ?? 0 })],
      );
      if (row && row.dmca_strikes >= 3 && row.status === 'suspended') {
        await stageEvent(
          client,
          this.bus.build('store.status_changed', { storeId, status: 'suspended' }),
        );
      }
      await client.query('COMMIT');
      return row ?? null;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
