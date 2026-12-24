# Identity service

NestJS + PostgreSQL (Drizzle). Owns accounts, sessions, stores and the security audit log,
and is the only service holding the JWT signing key.

| | |
| --- | --- |
| Port | 4001 |
| Database | PostgreSQL `identity` (Drizzle migrations in `drizzle/`, applied on boot) |
| Publishes | `user.registered`, `store.opened`, `store.updated` (through a transactional outbox) |
| Consumes | `store.payouts_enabled` |

## Security features

- **Argon2id** password hashing (OWASP parameters) and constant-time behaviour for unknown emails.
- **RS256 access tokens** (5 min, which is also how long a suspension can take to bite). Other services verify them with `/.well-known/jwks.json`.
- **Rotating refresh tokens** grouped in families. Reusing an already rotated token revokes the
  whole session and is written to the audit log.
- **Brute-force lock**: 5 failed logins from one address, or 50 in total, lock the account for that
  address, or for everyone, for 15 minutes. Two-factor codes have their own limit of 5 wrong tries,
  which a correct password does not reset.
- **TOTP two-factor authentication** (RFC 6238) with QR enrolment, encrypted secrets (AES-256-GCM)
  and 10 single-use recovery codes.
- **Google sign-in** with the authorization-code flow done server side. The ID token is verified
  against Google's JWKS, and accounts are linked by verified email. Linking removes the old password and ends every session,
  because sign-up does not prove who owns an address.
- **RBAC**: every account buys; opening a store adds `seller`. `admin` manages users and stores.
- **Audit log** of logins, failures, 2FA changes, session revocations and admin actions.

## Endpoints (main)

| Method | Path | |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login`, `/auth/login/2fa`, `/auth/refresh`, `/auth/logout` | Sessions |
| GET/POST | `/auth/google/url`, `/auth/google` | Google sign-in |
| POST | `/auth/demo` | One-click demo accounts. Off in production unless `DEMO_LOGIN=true`; the admin also needs `DEMO_ADMIN=true` |
| POST | `/auth/2fa/setup`, `/auth/2fa/enable`, `/auth/2fa/disable` | TOTP |
| GET/PATCH | `/users/me`, `/users/me/sessions`, `/users/me/security-log` | Profile and security |
| POST | `/users/me/avatar/signature` | Signed direct upload of the profile photo to Cloudinary (`CLOUDINARY_URL`); the photo URL goes in the `picture` claim |
| GET/POST/PATCH | `/stores`, `/stores/mine`, `/stores/:slug` | Stores |
| GET/PATCH | `/admin/users`, `/admin/stores`, `/admin/audit`, `/admin/stats` | Admin console |

Swagger UI at `/docs`.

## Development

```bash
npm run infra:up                       # from the repo root
npm run build -w @arcedia/identity && npm start -w @arcedia/identity
npm test -w @arcedia/identity         # 16 e2e tests against real Postgres + Redis
npm run db:generate -w @arcedia/identity   # after editing src/db/schema.ts
```
