# Arcedia Backup & Restore Runbook

Automated, checksum-verified backup scripts covering Arcedia's PostgreSQL (`identity`, `orders`, `payments`, `trades`) and MongoDB (`catalog`, `engagement`, `ai`) databases.

## PostgreSQL Backup

```bash
DATABASE_URL=postgres://arcedia:arcedia@127.0.0.1:5433 \
  node scripts/backup/backup-postgres.mjs --out backups/postgres --retain 14
```

Produces `<out>/<ISO-timestamp>/{identity,orders,payments,trades}.sql` plus a SHA-256 `manifest.json` and prunes directories older than `--retain`.

## PostgreSQL Restore (Checksum-Verified)

```bash
DATABASE_URL=postgres://arcedia:arcedia@127.0.0.1:5433 \
  node scripts/backup/restore-postgres.mjs \
    --from backups/postgres/<timestamp> \
    --db orders --target-db orders_restore --confirm
```

Refuses to run without `--confirm` or if the `.sql` file's SHA-256 does not match `manifest.json`.

## MongoDB Backup

```bash
MONGODB_URI=mongodb://127.0.0.1:27017 \
  node scripts/backup/backup-mongo.mjs --out backups/mongo --retain 14
```

## MongoDB Restore (Checksum-Verified)

```bash
MONGODB_URI=mongodb://127.0.0.1:27017 \
  node scripts/backup/restore-mongo.mjs \
    --from backups/mongo/<timestamp> --drop --confirm
```

Refuses to run without `--confirm` or if the archive's SHA-256 does not match `manifest.json`. Both Mongo scripts isolate URI credentials in a `0600` temp config file (never passed in process argv).

## Recommended Schedule
- **Daily** full dumps uploaded to encrypted object storage (S3/R2) with 30-day retention.
- **Weekly** restore drill into an isolated scratch database verifying row counts and checksums.
