import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { decodeJwt } from 'jose';
import { createHash } from 'node:crypto';
import { generate } from 'otplib';
import request from 'supertest';
import { resetDatabase } from './setup-env.js';

describe('Identity service (e2e)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  const register = (email: string, password = 'Secreta123') =>
    http().post('/auth/register').send({ email, password, name: 'Test User' });

  const login = (email: string, password: string) =>
    http().post('/auth/login').send({ email, password });

  beforeAll(async () => {
    await resetDatabase();
    const { AppModule } = await import('../src/app.module.js');
    const { configureService } = await import('@arcedia/service-kit');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureService(app, { name: 'identity', port: 0, title: 'Identity', description: '' });
    await app.init();
    const { LoginThrottleService } = await import('../src/auth/login-throttle.service.js');
    await app.get(LoginThrottleService).redis?.flushdb();
  });

  afterAll(() => app?.close());

  describe('registration and login', () => {
    it('registers a buyer and returns tokens', async () => {
      const res = await register('new@example.com').expect(201);
      expect(res.body.user).toMatchObject({
        email: 'new@example.com',
        roles: ['buyer'],
        store: null,
      });
      expect(res.body.accessToken.split('.')).toHaveLength(3);
    });

    it('rejects duplicate emails regardless of case', async () => {
      await register('NEW@example.com').expect(409);
    });

    it('rejects weak passwords', async () => {
      await register('weak@example.com', 'password').expect(400);
    });

    it('logs in the seeded demo buyer', async () => {
      const res = await login('maya@arcedia.dev', 'Arcedia2026!').expect(200);
      expect(res.body.user.name).toBe('Maya Chen');
    });

    it('uses the same error for unknown emails and wrong passwords', async () => {
      const a = await login('nobody@example.com', 'Whatever1').expect(401);
      const b = await login('maya@arcedia.dev', 'Wrong1234').expect(401);
      expect(a.body.message).toBe(b.body.message);
    });

    it('locks an account after 5 failed attempts', async () => {
      await register('locked@example.com').expect(201);
      for (let i = 0; i < 5; i++) await login('locked@example.com', 'Wrong1234').expect(401);
      await login('locked@example.com', 'Secreta123').expect(429);
    });

    it('does not let a stranger lock the owner out', async () => {
      await register('owner@example.com').expect(201);
      const from = (ip: string, password: string) =>
        login('owner@example.com', password).set('x-client-ip', ip);
      for (let i = 0; i < 5; i++) await from('203.0.113.1', 'Wrong1234').expect(401);
      await from('203.0.113.1', 'Secreta123').expect(429);
      await from('203.0.113.2', 'Secreta123').expect(200);
    });

    it('still locks everyone out after many failures from many addresses', async () => {
      const { LoginThrottleService } = await import('../src/auth/login-throttle.service.js');
      const throttle = app.get(LoginThrottleService);
      await register('botnet@example.com').expect(201);
      for (let i = 0; i < 50; i++) await throttle.registerFailure('botnet@example.com', `ip${i}`);
      await login('botnet@example.com', 'Secreta123').set('x-client-ip', 'new').expect(429);
    });
  });

  describe('sessions', () => {
    it('rotates refresh tokens and revokes the family on reuse', async () => {
      const { body: first } = await login('leo@arcedia.dev', 'Arcedia2026!').expect(200);
      const { body: second } = await http()
        .post('/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(200);
      expect(second.refreshToken).not.toBe(first.refreshToken);

      // An attacker replays the old token: the whole session dies, including the new token.
      await http().post('/auth/refresh').send({ refreshToken: first.refreshToken }).expect(401);
      await http().post('/auth/refresh').send({ refreshToken: second.refreshToken }).expect(401);

      const log = await http()
        .get('/users/me/security-log')
        .set('Authorization', `Bearer ${second.accessToken}`)
        .expect(200);
      expect(log.body.map((e: { action: string }) => e.action)).toContain('refresh_reuse_detected');
    });

    it('lists and revokes sessions', async () => {
      const { body } = await login('sofia@arcedia.dev', 'Arcedia2026!').expect(200);
      const auth = { Authorization: `Bearer ${body.accessToken}` };
      const sessions = await http().get('/users/me/sessions').set(auth).expect(200);
      expect(sessions.body.length).toBeGreaterThan(0);
      await http().delete(`/users/me/sessions/${sessions.body[0].familyId}`).set(auth).expect(204);
      await http().post('/auth/refresh').send({ refreshToken: body.refreshToken }).expect(401);
    });

    it('logs out', async () => {
      const { body } = await register('logout@example.com').expect(201);
      await http().post('/auth/logout').send({ refreshToken: body.refreshToken }).expect(204);
      await http().post('/auth/refresh').send({ refreshToken: body.refreshToken }).expect(401);
    });
  });

  describe('two-factor authentication', () => {
    it('enrols TOTP, then requires the code at login, and accepts recovery codes once', async () => {
      const { body } = await register('mfa@example.com').expect(201);
      const auth = { Authorization: `Bearer ${body.accessToken}` };

      const setup = await http().post('/auth/2fa/setup').set(auth).expect(201);
      expect(setup.body.qrCode).toMatch(/^data:image\/png;base64,/);
      await http().post('/auth/2fa/enable').set(auth).send({ code: '000000' }).expect(400);
      const enabled = await http()
        .post('/auth/2fa/enable')
        .set(auth)
        .send({ code: await generate({ secret: setup.body.secret }) })
        .expect(200);
      expect(enabled.body.recoveryCodes).toHaveLength(10);

      const step1 = await login('mfa@example.com', 'Secreta123').expect(200);
      expect(step1.body).toEqual({ mfaRequired: true, mfaToken: expect.any(String) });
      expect(step1.body.accessToken).toBeUndefined();

      await http()
        .post('/auth/login/2fa')
        .send({ mfaToken: step1.body.mfaToken, code: '123456' })
        .expect(401);
      // enableTotp consumed the current time-step; use +30s (within ±30s tolerance).
      const nextStepCode = await generate({
        secret: setup.body.secret,
        epoch: Math.floor(Date.now() / 1000) + 30,
      });
      const ok = await http()
        .post('/auth/login/2fa')
        .send({
          mfaToken: step1.body.mfaToken,
          code: nextStepCode,
        })
        .expect(200);
      expect(ok.body.user.totpEnabled).toBe(true);

      const recovery = enabled.body.recoveryCodes[0];
      // Replaying an already-consumed mfaToken must fail (single-use jti).
      await http()
        .post('/auth/login/2fa')
        .send({ mfaToken: step1.body.mfaToken, code: recovery })
        .expect(401);

      const step2 = await login('mfa@example.com', 'Secreta123').expect(200);
      await http()
        .post('/auth/login/2fa')
        .send({ mfaToken: step2.body.mfaToken, code: recovery })
        .expect(200);
      const step3 = await login('mfa@example.com', 'Secreta123').expect(200);
      await http()
        .post('/auth/login/2fa')
        .send({ mfaToken: step3.body.mfaToken, code: recovery })
        .expect(401);
    });

    it('stops code guessing even when the password is entered again each time', async () => {
      const { body } = await register('guess@example.com').expect(201);
      const auth = { Authorization: `Bearer ${body.accessToken}` };
      const { secret } = (await http().post('/auth/2fa/setup').set(auth).expect(201)).body;
      await http()
        .post('/auth/2fa/enable')
        .set(auth)
        .send({ code: await generate({ secret }) })
        .expect(200);
      const tryCode = async (code: string) => {
        const { mfaToken } = (await login('guess@example.com', 'Secreta123').expect(200)).body;
        return http().post('/auth/login/2fa').send({ mfaToken, code });
      };
      for (let i = 0; i < 5; i++) expect((await tryCode('not-it')).status).toBe(401);
      expect((await tryCode(await generate({ secret }))).status).toBe(429);
    });
  });

  describe('Google sign-in', () => {
    const google = async (email: string, sub: string) => {
      const { GoogleService } = await import('../src/auth/google.service.js');
      const { AuthService } = await import('../src/auth/auth.service.js');
      const profile = { sub, email, name: 'Real Owner', picture: null };
      vi.spyOn(app.get(GoogleService), 'exchange').mockResolvedValue(profile as never);
      return app.get(AuthService).loginWithGoogle('code', 'http://x', {});
    };

    it('throws out whoever signed up first with an address they do not own', async () => {
      const { body: intruder } = await register('victim@example.com').expect(201);
      const result = await google('victim@example.com', 'google-1');
      expect(result).toMatchObject({ user: { id: intruder.user.id } });
      await login('victim@example.com', 'Secreta123').expect(401);
      await http().post('/auth/refresh').send({ refreshToken: intruder.refreshToken }).expect(401);
    });

    it('never links demo accounts or accounts with two-factor on its own', async () => {
      await expect(google('admin@arcedia.dev', 'google-2')).rejects.toThrow(/password/);
      await expect(google('mfa@example.com', 'google-3')).rejects.toThrow(/password/);
    });
  });

  describe('stores and roles', () => {
    it('blocks unverified accounts from opening a store until OTP verified, then returns seller tokens (BIZ-09)', async () => {
      const { body } = await register('seller@example.com').expect(201);
      expect(body.user.emailVerified).toBe(false);

      // Unverified account is blocked from opening a store (BIZ-09)
      await http()
        .post('/stores')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({ name: 'Café de la Sierra', city: 'Santa Marta' })
        .expect(403);

      // Request and confirm 6-digit email OTP
      const reqOtp = await http()
        .post('/auth/verify-email/request')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(200);
      expect(reqOtp.body.sent).toBe(true);
      expect(reqOtp.body.devCode).toMatch(/^\d{6}$/);

      const verified = await http()
        .post('/auth/verify-email/confirm')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({ code: reqOtp.body.devCode })
        .expect(200);
      expect(verified.body.user.emailVerified).toBe(true);

      const res = await http()
        .post('/stores')
        .set('Authorization', `Bearer ${verified.body.accessToken}`)
        .send({ name: 'Café de la Sierra', city: 'Santa Marta' })
        .expect(201);
      expect(res.body.user.roles).toEqual(['buyer', 'seller']);
      expect(res.body.user.store.slug).toBe('cafe-de-la-sierra');

      const mine = await http()
        .get('/stores/mine')
        .set('Authorization', `Bearer ${res.body.accessToken}`)
        .expect(200);
      expect(mine.body.name).toBe('Café de la Sierra');

      // Automated DMCA 3-strike repeat-infringer suspension & tier promotion check
      const { StoresService } = await import('../src/stores/stores.service.js');
      const storesSvc = app.get(StoresService);
      for (let i = 0; i < 5; i++) await storesSvc.recordCompletedTrade(mine.body.id);
      const promoted = await http().get(`/stores/${res.body.user.store.slug}`).expect(200);
      expect(promoted.body).toMatchObject({ verifiedTier: 'verified', completedTradesCount: 5 });

      await storesSvc.recordDmcaStrike(mine.body.id, 'claim-1', 'copied sprite');
      await storesSvc.recordDmcaStrike(mine.body.id, 'claim-2', 'copied tileset');
      const third = await storesSvc.recordDmcaStrike(mine.body.id, 'claim-3', 'copied audio');
      expect(third).toEqual({ dmca_strikes: 3, status: 'suspended' });
      // Restore active and clean up test outbox event so subsequent tests see a clean state
      const { POOL } = await import('../src/db/database.module.js');
      await app
        .get(POOL)
        .query(`UPDATE stores SET status = 'active' WHERE id = $1`, [mine.body.id]);
      await app
        .get(POOL)
        .query(`DELETE FROM outbox WHERE payload->'data'->>'storeId' = $1`, [mine.body.id]);
      await http()
        .post('/stores')
        .set('Authorization', `Bearer ${res.body.accessToken}`)
        .send({ name: 'Otra' })
        .expect(409);
    });

    it('serves public store pages', async () => {
      const res = await http().get('/stores/pixel-foundry').expect(200);
      expect(res.body).toMatchObject({
        name: 'Pixel Foundry',
        city: 'Gothenburg',
        ownerName: 'Nora Lindqvist',
      });
      expect((await http().get('/stores').expect(200)).body.length).toBeGreaterThanOrEqual(8);
    });

    it('restricts the admin API to admins', async () => {
      const buyer = await http().post('/auth/demo').send({ role: 'buyer' }).expect(200);
      await http()
        .get('/admin/users')
        .set('Authorization', `Bearer ${buyer.body.accessToken}`)
        .expect(403);

      const admin = await http().post('/auth/demo').send({ role: 'admin' }).expect(200);
      const users = await http()
        .get('/admin/users?search=maya')
        .set('Authorization', `Bearer ${admin.body.accessToken}`)
        .expect(200);
      expect(users.body[0].email).toBe('maya@arcedia.dev');
    });

    it('suspends accounts and kills their sessions', async () => {
      const victim = await register('suspend@example.com').expect(201);
      const admin = await http().post('/auth/demo').send({ role: 'admin' }).expect(200);
      await http()
        .patch(`/admin/users/${victim.body.user.id}`)
        .set('Authorization', `Bearer ${admin.body.accessToken}`)
        .send({ status: 'suspended' })
        .expect(200);
      await http()
        .post('/auth/refresh')
        .send({ refreshToken: victim.body.refreshToken })
        .expect(401);
      await login('suspend@example.com', 'Secreta123').expect(403);
    });

    it('announces a suspended store, so its listings can be hidden', async () => {
      const admin = await http().post('/auth/demo').send({ role: 'admin' }).expect(200);
      const store = (await http().get('/stores/pixel-foundry').expect(200)).body;
      const change = (status: string) =>
        http()
          .patch(`/admin/stores/${store.id}`)
          .set('Authorization', `Bearer ${admin.body.accessToken}`)
          .send({ status })
          .expect(200);
      expect((await change('suspended')).body.status).toBe('suspended');
      await http().get('/stores/pixel-foundry').expect(404);
      await change('active');
      const { POOL } = await import('../src/db/database.module.js');
      const { rows } = await app
        .get(POOL)
        .query(
          `SELECT payload->'data' AS data FROM outbox WHERE payload->>'type' = 'store.status_changed' ORDER BY id`,
        );
      expect(rows.map((r: { data: object }) => r.data)).toEqual([
        { storeId: store.id, status: 'suspended' },
        { storeId: store.id, status: 'active' },
      ]);
    });
  });

  describe('profile photo', () => {
    it('signs direct uploads and accepts only photos from our cloud', async () => {
      const { body } = await register('photo@example.com').expect(201);
      const auth = { Authorization: `Bearer ${body.accessToken}` };
      const sig = await http().post('/users/me/avatar/signature').set(auth).expect(200);
      expect(sig.body).toMatchObject({
        url: 'https://api.cloudinary.com/v1_1/democloud/image/upload',
        apiKey: '123456',
        folder: 'arcedia/avatars',
        public_id: body.user.id,
      });
      const expected = createHash('sha1')
        .update(
          `allowed_formats=jpg,png,webp&folder=arcedia/avatars&overwrite=true&public_id=${body.user.id}&timestamp=${sig.body.timestamp}&transformation=c_limit,h_1024,w_1024cloud-secret`,
        )
        .digest('hex');
      expect(sig.body.signature).toBe(expected);

      for (const avatarUrl of [
        'http://res.cloudinary.com/democloud/image/upload/a.jpg',
        'https://evil.example.com/a.jpg',
        'https://res.cloudinary.com/othercloud/image/upload/a.jpg',
      ]) {
        await http().patch('/users/me').set(auth).send({ avatarUrl }).expect(400);
      }
      const photo = `https://res.cloudinary.com/democloud/image/upload/v1/arcedia/avatars/${body.user.id}.jpg`;
      const updated = await http().patch('/users/me').set(auth).send({ avatarUrl: photo });
      expect(updated.status).toBe(200);
      expect(updated.body.avatarUrl).toBe(photo);

      // The next access token carries the photo, so the header can show it.
      const refreshed = await http()
        .post('/auth/refresh')
        .send({ refreshToken: body.refreshToken })
        .expect(200);
      expect(decodeJwt(refreshed.body.accessToken).picture).toBe(photo);

      const removed = await http().patch('/users/me').set(auth).send({ avatarUrl: null });
      expect(removed.body.avatarUrl).toBeNull();
    });
  });

  describe('Sprint 2 security, outbox & index regressions', () => {
    it('blocks TOTP code replay (including enable code) and allows recovery code to disable 2FA (SEC-14)', async () => {
      const { body } = await register('totpreplay@example.com').expect(201);
      const auth = { Authorization: `Bearer ${body.accessToken}` };
      const { secret } = (await http().post('/auth/2fa/setup').set(auth).expect(201)).body;
      const enableCode = await generate({ secret });
      const enabled = await http()
        .post('/auth/2fa/enable')
        .set(auth)
        .send({ code: enableCode })
        .expect(200);

      // Replaying the code used during 2FA enable must fail immediately.
      const replayEnable = await login('totpreplay@example.com', 'Secreta123').expect(200);
      await http()
        .post('/auth/login/2fa')
        .send({ mfaToken: replayEnable.body.mfaToken, code: enableCode })
        .expect(401);

      // A fresh time-step code works once and then cannot be replayed on a new mfaToken.
      const freshCode = await generate({ secret, epoch: Math.floor(Date.now() / 1000) + 30 });
      const first = await login('totpreplay@example.com', 'Secreta123').expect(200);
      await http()
        .post('/auth/login/2fa')
        .send({ mfaToken: first.body.mfaToken, code: freshCode })
        .expect(200);

      const second = await login('totpreplay@example.com', 'Secreta123').expect(200);
      await http()
        .post('/auth/login/2fa')
        .send({ mfaToken: second.body.mfaToken, code: freshCode })
        .expect(401);

      // Disabling 2FA for a password-authenticated account requires the current password (SEC-14).
      await http()
        .post('/auth/2fa/disable')
        .set(auth)
        .send({ code: enabled.body.recoveryCodes[0] })
        .expect(400);
      await http()
        .post('/auth/2fa/disable')
        .set(auth)
        .send({ code: enabled.body.recoveryCodes[0], password: 'WrongPassword1' })
        .expect(401);

      // Recovery code + valid password disables 2FA cleanly when authenticator is lost.
      await http()
        .post('/auth/2fa/disable')
        .set(auth)
        .send({ code: enabled.body.recoveryCodes[0], password: 'Secreta123' })
        .expect(204);
    });

    it('rejects >200-char currentPassword, blocks Google-only password attach, blocks admin self-suspension, allows clearing logoUrl to null, and stages store.updated outbox', async () => {
      const { body } = await register('pwcheck@example.com').expect(201);
      await http()
        .post('/users/me/password')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({ currentPassword: 'a'.repeat(201), newPassword: 'NewPassword1' })
        .expect(400);

      // Google-only account cannot attach a password directly via a stolen JWT (SEC-11).
      const { GoogleService } = await import('../src/auth/google.service.js');
      const { AuthService } = await import('../src/auth/auth.service.js');
      vi.spyOn(app.get(GoogleService), 'exchange').mockResolvedValueOnce({
        sub: 'google-pw-block',
        email: 'googleonly@example.com',
        name: 'Google Only',
      });
      const gTokens = (await app
        .get(AuthService)
        .loginWithGoogle('code', 'http://localhost:3000/api/auth/google/callback', {})) as {
        accessToken: string;
      };
      await http()
        .post('/users/me/password')
        .set('Authorization', `Bearer ${gTokens.accessToken}`)
        .send({ newPassword: 'NewPassword1' })
        .expect(403);

      const admin = await http().post('/auth/demo').send({ role: 'admin' }).expect(200);
      await http()
        .patch(`/admin/users/${admin.body.user.id}`)
        .set('Authorization', `Bearer ${admin.body.accessToken}`)
        .send({ status: 'suspended' })
        .expect(400);
      await http()
        .patch(`/admin/users/${admin.body.user.id}`)
        .set('Authorization', `Bearer ${admin.body.accessToken}`)
        .send({ roles: ['buyer'] })
        .expect(400);

      const seller = await http().post('/auth/demo').send({ role: 'seller' }).expect(200);
      await http()
        .patch('/stores/mine')
        .set('Authorization', `Bearer ${seller.body.accessToken}`)
        .send({ logoUrl: 'http://evil.example/track.gif' })
        .expect(400);
      const setLogo = await http()
        .patch('/stores/mine')
        .set('Authorization', `Bearer ${seller.body.accessToken}`)
        .send({ city: 'Dhaka', logoUrl: 'https://res.cloudinary.com/demo/image/upload/logo.png' })
        .expect(200);
      expect(setLogo.body.logoUrl).toBe('https://res.cloudinary.com/demo/image/upload/logo.png');
      const clearedLogo = await http()
        .patch('/stores/mine')
        .set('Authorization', `Bearer ${seller.body.accessToken}`)
        .send({ logoUrl: null })
        .expect(200);
      expect(clearedLogo.body.logoUrl).toBeNull();

      const { POOL } = await import('../src/db/database.module.js');
      const outboxEvents = await app
        .get(POOL)
        .query(`SELECT 1 FROM outbox WHERE payload->>'type' = 'store.updated'`);
      expect(outboxEvents.rowCount).toBeGreaterThan(0);

      const indexes = await app
        .get(POOL)
        .query<{ indexname: string }>(
          `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`,
        );
      const names = new Set(indexes.rows.map((r) => r.indexname));
      expect(names.has('outbox_unpublished_idx')).toBe(true);
      expect(names.has('refresh_tokens_user_idx')).toBe(true);
      expect(names.has('recovery_codes_user_idx')).toBe(true);
    });

    it('trims blank names (FUN-13), validates lookup UUIDs (API-08), and preserves lastLoginAt on refresh (DATA-05)', async () => {
      await http()
        .post('/auth/register')
        .send({ email: 'blankname@example.com', password: 'Secreta123', name: '     ' })
        .expect(400);

      await http()
        .post('/users/internal/lookup')
        .set('x-internal-key', 'dev-internal-key')
        .send({ ids: ['not-a-valid-uuid'] })
        .expect(400);

      const { body } = await register('refreshlogin@example.com').expect(201);
      const { POOL } = await import('../src/db/database.module.js');
      const before = await app
        .get(POOL)
        .query<{ last_login_at: Date }>(`SELECT last_login_at FROM users WHERE id = $1`, [
          body.user.id,
        ]);
      await new Promise((r) => setTimeout(r, 25));
      await http().post('/auth/refresh').send({ refreshToken: body.refreshToken }).expect(200);
      const after = await app
        .get(POOL)
        .query<{ last_login_at: Date }>(`SELECT last_login_at FROM users WHERE id = $1`, [
          body.user.id,
        ]);
      expect(after.rows[0].last_login_at.getTime()).toBe(before.rows[0].last_login_at.getTime());

      // Fractional limit must floor to an integer rather than throwing a PG 22P02 500 error.
      const storesRes = await http().get('/stores?limit=1.5').expect(200);
      expect(storesRes.body).toHaveLength(1);
    });
  });

  describe('service to service', () => {
    it('exposes the JWKS publicly', async () => {
      const res = await http().get('/.well-known/jwks.json').expect(200);
      expect(res.body.keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig' });
    });

    it('protects the internal lookup with the shared key', async () => {
      await http().post('/users/internal/lookup').send({ ids: [] }).expect(403);
      const res = await http()
        .post('/users/internal/lookup')
        .set('x-internal-key', 'dev-internal-key')
        .send({ ids: ['4f5a5a4e-0000-5000-8000-000000000000'] })
        .expect(200);
      expect(res.body).toEqual([]);
    });

    it('updates Sprint 6 store settings (vacationMode, pauseCommissions, maxCommissionSlots, socialLinks) cleanly (BIZ-13)', async () => {
      const { body: sellerAuth } = await login('nora@arcedia.dev', 'Arcedia2026!').expect(200);
      const auth = { Authorization: `Bearer ${sellerAuth.accessToken}` };
      await http()
        .patch('/stores/mine')
        .set(auth)
        .send({ socialLinks: { website: 'javascript:alert(1)' } })
        .expect(400);

      const updated = await http()
        .patch('/stores/mine')
        .set(auth)
        .send({
          vacationMode: true,
          pauseCommissions: true,
          maxCommissionSlots: 6,
          socialLinks: {
            website: 'https://pixelfoundry.example',
            itch: 'https://pixelfoundry.itch.io',
          },
        })
        .expect(200);
      expect(updated.body).toMatchObject({
        vacationMode: true,
        pauseCommissions: true,
        maxCommissionSlots: 6,
        socialLinks: {
          website: 'https://pixelfoundry.example',
          itch: 'https://pixelfoundry.itch.io',
        },
      });
    });
  });

  // Last, because it changes the seeded admin.
  describe('public demo access', () => {
    const settings = async () =>
      app.get<import('../src/config.js').IdentityConfig>((await import('../src/config.js')).CONFIG);
    const demo = (role: string) => http().post('/auth/demo').send({ role });

    it('keeps the admin closed when only buyers and sellers are open', async () => {
      const config = await settings();
      config.demoAdmin = false;
      expect((await http().get('/auth/providers').expect(200)).body.demo).toEqual([
        'buyer',
        'seller',
      ]);
      await demo('admin').expect(404);
      await login('admin@arcedia.dev', 'Arcedia2026!').expect(401);
      await demo('buyer').expect(200);
    });

    it('refuses the published password everywhere once the demo is off', async () => {
      const config = await settings();
      config.demoLogin = false;
      expect((await http().get('/auth/providers').expect(200)).body.demo).toEqual([]);
      await demo('buyer').expect(404);
      await login('nora@arcedia.dev', 'Arcedia2026!').expect(401);
    });

    it('gives the admin a private password and ends older sessions', async () => {
      const config = await settings();
      config.demoLogin = config.demoAdmin = true;
      const old = await demo('admin').expect(200);
      const { SeedService } = await import('../src/seed/seed.service.js');
      config.adminPassword = 'too-short';
      await expect(app.get(SeedService).onApplicationBootstrap()).rejects.toThrow(/12/);
      config.adminPassword = 'a-long-private-one';
      await app.get(SeedService).onApplicationBootstrap();
      await http().post('/auth/refresh').send({ refreshToken: old.body.refreshToken }).expect(401);
      const from = (password: string) =>
        login('admin@arcedia.dev', password).set('x-client-ip', '203.0.113.7');
      await from('Arcedia2026!').expect(401);
      await from('a-long-private-one').expect(200);
    });
  });
});
