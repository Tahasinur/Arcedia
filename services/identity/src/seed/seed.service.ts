import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { verify } from '@node-rs/argon2';
import { eq, sql } from 'drizzle-orm';
import { ADMIN, DEMO_PASSWORD, STORES, USERS } from '@arcedia/demo-data';
import { hashPassword } from '../auth/auth.service.js';
import { TokensService } from '../auth/tokens.service.js';
import { CONFIG, type IdentityConfig } from '../config.js';
import { DB, type Database } from '../db/database.module.js';
import { stores, users } from '../db/schema.js';

/**
 * Loads the demo accounts and stores when the database is empty. The free cloud database
 * can be wiped at any time, so every boot checks and refills it; ids are deterministic
 * and shared with the other services' seeds.
 */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CONFIG) private readonly config: IdentityConfig,
    private readonly tokens: TokensService,
  ) {}

  async onApplicationBootstrap() {
    if (this.config.seed) await this.seed();
    await this.secureAdmin();
  }

  /**
   * Gives the seeded admin the private ADMIN_PASSWORD. Without the public demo access, sessions
   * opened with the old password end too.
   */
  private async secureAdmin() {
    const password = this.config.adminPassword;
    if (!password) return;
    if (password.length < 12 || password === DEMO_PASSWORD)
      throw new Error('ADMIN_PASSWORD needs at least 12 characters and cannot be the demo one');
    const [admin] = await this.db.select().from(users).where(eq(users.id, ADMIN.id));
    if (!admin || (admin.passwordHash && (await verify(admin.passwordHash, password)))) return;
    await this.db
      .update(users)
      .set({ passwordHash: await hashPassword(password), updatedAt: new Date() })
      .where(eq(users.id, admin.id));
    await this.tokens.revokeAll(admin.id);
    this.logger.log('the admin account now uses ADMIN_PASSWORD');
  }

  async seed() {
    const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(users);
    if (n > 0) return;
    const passwordHash = await hashPassword(DEMO_PASSWORD);
    await this.db.transaction(async (tx) => {
      await tx
        .insert(users)
        .values(
          USERS.map((u) => ({
            id: u.id,
            email: u.email,
            name: u.name,
            roles: u.roles,
            locale: u.locale,
            currency: 'USD',
            passwordHash,
            emailVerifiedAt: new Date(),
          })),
        )
        .onConflictDoNothing();
      await tx
        .insert(stores)
        .values(
          STORES.map((s, idx) => ({
            id: s.id,
            ownerId: s.ownerId,
            name: s.name,
            slug: s.slug,
            city: s.city,
            description: s.description.en,
            accentColor: s.accent,
            payoutsEnabled: true,
            vacationMode: false,
            pauseCommissions: idx === STORES.length - 1,
            maxCommissionSlots: [5, 4, 3, 6, 4, 3, 5, 2][idx % 8],
            socialLinks: {
              website: `https://${s.slug}.arcedia.dev`,
              itch: `https://${s.slug}.itch.io`,
              github: `https://github.com/${s.slug}`,
              ...(idx % 2 === 0 && { twitter: `https://x.com/${s.slug.replace(/-/g, '_')}` }),
              ...(idx % 2 === 1 && { artstation: `https://artstation.com/${s.slug}` }),
            },
            verifiedTier: (idx < 2 ? 'partner' : idx < 6 ? 'verified' : 'none') as
              'partner' | 'verified' | 'none',
            completedTradesCount: [42, 31, 24, 18, 15, 11, 6, 4][idx % 8],
            dmcaStrikes: 0,
          })),
        )
        .onConflictDoNothing();
    });
    this.logger.log(`demo data loaded: ${USERS.length} users, ${STORES.length} stores`);
  }
}
