import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { randomInt } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { jwtVerify } from 'jose';
import { JWT_ISSUER } from '@arcedia/contracts';
import { ADMIN, BUYERS, DEMO_PASSWORD, SELLERS, USERS } from '@arcedia/demo-data';
import { EventBus, stageEvent } from '@arcedia/service-kit';
import { AuditService, type RequestMeta } from '../audit/audit.service.js';
import { CONFIG, type IdentityConfig } from '../config.js';
import { sha256 } from '../crypto.js';
import { DB, POOL, type Database } from '../db/database.module.js';
import { recoveryCodes, users, type User } from '../db/schema.js';
import { KeysService } from '../keys/keys.service.js';
import type pg from 'pg';
import type { RegisterDto } from './dto/auth.dto.js';
import { GoogleService } from './google.service.js';
import { LoginThrottleService } from './login-throttle.service.js';
import { TokensService, type AuthTokens } from './tokens.service.js';
import { TotpService } from './totp.service.js';

export type LoginResult = AuthTokens | { mfaRequired: true; mfaToken: string };

// Argon2id, OWASP 2024 baseline (19 MiB, 2 iterations).
export const hashPassword = (password: string) =>
  hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });

// A real hash, so unknown emails take as long as wrong passwords (no user enumeration).
const DUMMY_HASH = hashPassword('not-a-real-password');

const DEMO_EMAILS = new Set(USERS.map((u) => u.email));

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(POOL) private readonly pool: pg.Pool,
    @Inject(CONFIG) private readonly config: IdentityConfig,
    private readonly tokens: TokensService,
    private readonly keys: KeysService,
    private readonly throttle: LoginThrottleService,
    private readonly totp: TotpService,
    private readonly google: GoogleService,
    private readonly audit: AuditService,
    private readonly bus: EventBus,
  ) {}

  private findByEmail(email: string) {
    return this.db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${email.toLowerCase()}`)
      .then((rows) => rows[0]);
  }

  async register(dto: RegisterDto, meta: RequestMeta): Promise<AuthTokens> {
    if (await this.findByEmail(dto.email)) throw new ConflictException('Email already registered');
    const passwordHash = await hashPassword(dto.password);
    const client = await this.pool.connect();
    let user: User;
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ id: string }>(
        'INSERT INTO users (email, name, password_hash, locale) VALUES ($1, $2, $3, $4) RETURNING id',
        [dto.email.toLowerCase(), dto.name.trim(), passwordHash, dto.locale ?? 'en'],
      );
      await stageEvent(
        client,
        this.bus.build('user.registered', {
          userId: rows[0].id,
          email: dto.email.toLowerCase(),
          name: dto.name.trim(),
          locale: dto.locale ?? 'en',
        }),
      );
      await client.query('COMMIT');
      user = (await this.findByEmail(dto.email))!;
    } catch (error) {
      await client.query('ROLLBACK');
      if (String(error).includes('users_email_key'))
        throw new ConflictException('Email already registered');
      throw error;
    } finally {
      client.release();
    }
    await this.audit.record('register', user.id, meta);
    return this.tokens.issue(user, meta);
  }

  /**
   * Issues a signed 6-digit OTP for email ownership verification (BIZ-09) and stages
   * `user.verification_requested` on the transactional outbox so Engagement emails it.
   */
  async requestEmailVerification(userId: string, meta: RequestMeta) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user) throw new NotFoundException();
    if (user.status !== 'active') throw new ForbiddenException('Account suspended');
    if (user.emailVerifiedAt) return { sent: false, alreadyVerified: true };

    // Cooldown prevents email bombing and verification token table spam.
    const { rows: recent } = await this.pool.query(
      `SELECT 1 FROM email_verification_tokens
       WHERE user_id = $1 AND created_at > now() - interval '30 seconds'
       LIMIT 1`,
      [user.id],
    );
    if (recent.length > 0) {
      throw new HttpException(
        'Please wait before requesting another verification code',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = String(randomInt(100_000, 1_000_000));
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE email_verification_tokens SET used_at = now()
         WHERE user_id = $1 AND used_at IS NULL`,
        [user.id],
      );
      await client.query(
        `INSERT INTO email_verification_tokens (user_id, code_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [user.id, sha256(code), expiresAt],
      );
      await stageEvent(
        client,
        this.bus.build('user.verification_requested', {
          userId: user.id,
          email: user.email,
          name: user.name,
          locale: user.locale,
          code,
        }),
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    await this.audit.record('email_verification_sent', user.id, meta);
    // Never expose OTP codes in HTTP responses in production (even when DEMO_LOGIN is enabled).
    const exposeDevCode = process.env.NODE_ENV !== 'production';
    return { sent: true, ...(exposeDevCode && { devCode: code }) };
  }

  /** Confirms a 6-digit email OTP, marks the account verified, and returns fresh tokens. */
  async confirmEmailVerification(userId: string, code: string, meta: RequestMeta) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user) throw new NotFoundException();
    if (user.status !== 'active') throw new ForbiddenException('Account suspended');
    if (user.emailVerifiedAt) return this.tokens.issue(user, meta);

    await this.throttle.spendCodeAttempt(user.id);
    const client = await this.pool.connect();
    let updated: User | undefined;
    try {
      await client.query('BEGIN');
      const { rowCount } = await client.query(
        `UPDATE email_verification_tokens
         SET used_at = now()
         WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL AND expires_at > now()`,
        [user.id, sha256(code.trim())],
      );
      if (!rowCount) {
        await client.query('ROLLBACK');
        throw new BadRequestException('Invalid or expired verification code');
      }
      await client.query(
        `UPDATE users SET email_verified_at = now(), updated_at = now() WHERE id = $1`,
        [user.id],
      );
      await client.query('COMMIT');
      [updated] = await this.db.select().from(users).where(eq(users.id, user.id));
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    await this.throttle.resetCodeAttempts(user.id);
    await this.audit.record('email_verified', user.id, meta);
    return this.tokens.issue(updated!, meta);
  }

  async login(email: string, password: string, meta: RequestMeta): Promise<LoginResult> {
    await this.throttle.assertNotLocked(email, meta.ip);
    const user = await this.findByEmail(email);
    const valid = await verify(user?.passwordHash ?? (await DUMMY_HASH), password).catch(
      () => false,
    );
    if (!user || !user.passwordHash || !valid || !this.passwordAllowed(user, password)) {
      const locked = await this.throttle.registerFailure(email, meta.ip);
      await this.audit.record(locked ? 'login_locked' : 'login_failed', user?.id ?? null, meta, {
        email,
      });
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.status !== 'active') throw new ForbiddenException('Account suspended');
    await this.throttle.reset(email, meta.ip);
    return this.completeLogin(user, meta, 'login');
  }

  /** The demo password is public, so it opens an account only while its demo access is on. */
  private passwordAllowed(user: User, password: string) {
    return password !== DEMO_PASSWORD || this.demoAllowed(user.email === ADMIN.email);
  }

  private demoAllowed(admin: boolean) {
    return this.config.demoLogin && (!admin || this.config.demoAdmin);
  }

  /** The demo buttons the sign-in page may show. */
  demoRoles() {
    if (!this.config.demoLogin) return [];
    return this.config.demoAdmin ? ['buyer', 'seller', 'admin'] : ['buyer', 'seller'];
  }

  private async completeLogin(
    user: User,
    meta: RequestMeta,
    action: 'login' | 'login_google' | 'login_demo',
  ): Promise<LoginResult> {
    if (user.totpEnabled) {
      return { mfaRequired: true, mfaToken: await this.keys.signMfaToken(user.id) };
    }
    await this.audit.record(action, user.id, meta);
    return this.tokens.issue(user, meta);
  }

  async loginWithMfa(mfaToken: string, code: string, meta: RequestMeta): Promise<AuthTokens> {
    let userId: string;
    let jti: string;
    try {
      const { payload } = await jwtVerify(mfaToken, await this.keys.publicKey(), {
        algorithms: ['RS256'],
        issuer: JWT_ISSUER,
        audience: 'arcedia-mfa',
      });
      if (!payload.sub || !payload.jti) throw new Error('missing claims');
      userId = payload.sub;
      jti = payload.jti;
    } catch {
      throw new UnauthorizedException('Verification expired, sign in again');
    }
    if (await this.throttle.isMfaTokenUsed(jti)) {
      throw new UnauthorizedException('Verification expired, sign in again');
    }
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user?.totpSecret) throw new UnauthorizedException();
    if (user.status !== 'active') throw new ForbiddenException('Account suspended');
    await this.throttle.spendCodeAttempt(user.id);

    const totpStep = await this.totp.verifyStep(user.totpSecret, code);
    if (totpStep !== null) {
      if (!(await this.throttle.consumeTotpStep(user.id, totpStep))) {
        throw new UnauthorizedException('Verification code already used, wait for the next code');
      }
      if (!(await this.throttle.consumeMfaToken(jti))) {
        throw new UnauthorizedException('Verification expired, sign in again');
      }
      await this.throttle.resetCodeAttempts(user.id);
      await this.audit.record('login', user.id, meta, { mfa: 'totp' });
      return this.tokens.issue(user, meta);
    }
    const client = await this.pool.connect();
    let recovered = false;
    try {
      await client.query('BEGIN');
      const { rowCount } = await client.query(
        `UPDATE recovery_codes SET used_at = now()
         WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`,
        [user.id, sha256(code.toLowerCase())],
      );
      if (rowCount) {
        if (!(await this.throttle.consumeMfaToken(jti))) {
          await client.query('ROLLBACK');
          throw new UnauthorizedException('Verification expired, sign in again');
        }
        await client.query('COMMIT');
        recovered = true;
      } else {
        await client.query('ROLLBACK');
      }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    if (recovered) {
      await this.throttle.resetCodeAttempts(user.id);
      await this.audit.record('recovery_code_used', user.id, meta);
      return this.tokens.issue(user, meta);
    }
    await this.audit.record('2fa_failed', user.id, meta);
    throw new UnauthorizedException('Invalid verification code');
  }

  async loginWithGoogle(
    code: string,
    redirectUri: string,
    meta: RequestMeta,
    codeVerifier?: string,
  ): Promise<LoginResult> {
    const profile = await this.google.exchange(code, redirectUri, codeVerifier);
    let [user] = await this.db.select().from(users).where(eq(users.googleSub, profile.sub));
    if (!user) {
      const existing = await this.findByEmail(profile.email);
      if (existing) {
        if (existing.status !== 'active') throw new ForbiddenException('Account suspended');
        // Sign-up does not verify the email, so someone else may have made this account and be
        // waiting inside it. Google proves who owns the address: the old password and every
        // open session stop working. An account with two-factor is never linked on its own.
        if (existing.totpEnabled || existing.googleSub || DEMO_EMAILS.has(existing.email))
          throw new ConflictException('Sign in to this account with its password');
        [user] = await this.db
          .update(users)
          .set({
            googleSub: profile.sub,
            avatarUrl: existing.avatarUrl ?? profile.picture,
            passwordHash: null,
            totpSecret: null,
            emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
            updatedAt: new Date(),
          })
          .where(eq(users.id, existing.id))
          .returning();
        await this.tokens.revokeAll(existing.id);
        await this.audit.record('google_linked', existing.id, meta);
      } else {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO users (email, name, google_sub, avatar_url, email_verified_at)
             VALUES ($1, $2, $3, $4, now()) RETURNING id`,
            [
              profile.email.toLowerCase(),
              profile.name.trim() || profile.email.toLowerCase(),
              profile.sub,
              profile.picture ?? null,
            ],
          );
          await stageEvent(
            client,
            this.bus.build('user.registered', {
              userId: rows[0].id,
              email: profile.email.toLowerCase(),
              name: profile.name.trim() || profile.email.toLowerCase(),
              locale: 'en',
            }),
          );
          await client.query('COMMIT');
          [user] = await this.db.select().from(users).where(eq(users.id, rows[0].id));
        } catch (error) {
          await client.query('ROLLBACK').catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
        await this.audit.record('register', user.id, meta, { provider: 'google' });
      }
    }
    if (user.status !== 'active') throw new ForbiddenException('Account suspended');
    return this.completeLogin(user, meta, 'login_google');
  }

  /** One-click access to the seeded demo accounts (see DEMO_LOGIN and DEMO_ADMIN). */
  async demoLogin(role: 'buyer' | 'seller' | 'admin', meta: RequestMeta): Promise<LoginResult> {
    if (!this.demoAllowed(role === 'admin')) throw new NotFoundException();
    const email = { buyer: BUYERS[0].email, seller: SELLERS[0].email, admin: ADMIN.email }[role];
    const user = await this.findByEmail(email);
    if (!user) throw new NotFoundException('Demo data not loaded yet');
    if (user.status !== 'active') throw new ForbiddenException('Account suspended');
    return this.completeLogin(user, meta, 'login_demo');
  }

  async logout(refreshToken: string, meta: RequestMeta) {
    const userId = await this.tokens.revokeByToken(refreshToken);
    if (userId) await this.audit.record('logout', userId, meta);
  }

  async setupTotp(userId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user) throw new NotFoundException();
    if (user.totpEnabled) throw new ConflictException('Two-factor authentication is already on');
    const { secret, otpauthUrl, qrCode, encrypted } = await this.totp.createSecret(user.email);
    await this.db.update(users).set({ totpSecret: encrypted }).where(eq(users.id, userId));
    return { secret, otpauthUrl, qrCode };
  }

  async enableTotp(userId: string, code: string, meta: RequestMeta) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user) throw new NotFoundException();
    if (!user.totpSecret) throw new BadRequestException('Start the setup first');
    if (user.totpEnabled) throw new ConflictException('Two-factor authentication is already on');
    await this.throttle.spendCodeAttempt(userId);
    const step = await this.totp.verifyStep(user.totpSecret, code);
    if (step === null || !(await this.throttle.consumeTotpStep(userId, step))) {
      throw new BadRequestException('Invalid verification code');
    }
    await this.throttle.resetCodeAttempts(userId);
    const { codes, hashes } = this.totp.recoveryCodes();
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ totpEnabled: true }).where(eq(users.id, userId));
      await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
      await tx.insert(recoveryCodes).values(hashes.map((codeHash) => ({ userId, codeHash })));
    });
    await this.audit.record('2fa_enabled', userId, meta);
    return { recoveryCodes: codes };
  }

  async disableTotp(userId: string, code: string, meta: RequestMeta, password?: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user) throw new NotFoundException();
    if (!user.totpEnabled || !user.totpSecret)
      throw new BadRequestException('Two-factor authentication is off');
    if (user.passwordHash) {
      if (!password) throw new BadRequestException('Current password is required');
      if (!(await verify(user.passwordHash, password))) {
        throw new UnauthorizedException('Current password is incorrect');
      }
    }
    await this.throttle.spendCodeAttempt(userId);
    const totpStep = await this.totp.verifyStep(user.totpSecret, code);
    if (totpStep !== null) {
      if (!(await this.throttle.consumeTotpStep(userId, totpStep))) {
        throw new BadRequestException('Verification code already used, wait for the next code');
      }
      await this.db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ totpEnabled: false, totpSecret: null })
          .where(eq(users.id, userId));
        await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
      });
    } else {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const { rowCount } = await client.query(
          `UPDATE recovery_codes SET used_at = now()
           WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`,
          [userId, sha256(code.trim().toLowerCase())],
        );
        if (!rowCount) {
          await client.query('ROLLBACK');
          throw new BadRequestException('Invalid verification code');
        }
        await client.query(
          `UPDATE users SET totp_enabled = false, totp_secret = null WHERE id = $1`,
          [userId],
        );
        await client.query(`DELETE FROM recovery_codes WHERE user_id = $1`, [userId]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    }
    await this.throttle.resetCodeAttempts(userId);
    await this.audit.record('2fa_disabled', userId, meta);
  }
}
