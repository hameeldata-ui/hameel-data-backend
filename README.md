# HAMEEL DATA Backend

PostgreSQL/Neon-ready migration snapshot of the HAMEEL DATA server, tRPC procedures, database schema, wallet ledger, payment/provider integrations, receipt processing, and notification integrations.

## Render deployment

Use an always-on Render Web Service with:

```text
Build Command: pnpm install --frozen-lockfile && pnpm build
Start Command: pnpm start
```

Configure secrets in Render's environment manager. Do not commit `.env` files or credentials.

## Neon database

This backend uses Drizzle PostgreSQL with the `postgres` driver. Set `DATABASE_URL` to the Neon connection string from **Neon Console → Project → Connect → Connection string**. It normally starts with `postgresql://` or `postgres://` and includes `sslmode=require`, for example:

```text
postgresql://USER:PASSWORD@ep-example-pooler.region.aws.neon.tech/DB_NAME?sslmode=require
```

Do not use the old MySQL/TiDB URL. The PostgreSQL schema is in `drizzle/schema.ts`; the generated PostgreSQL migrations are in `drizzle-pg/`.

To create/apply the schema against a new Neon database locally or in a controlled migration job:

```bash
DATABASE_URL='postgresql://...' pnpm db:push
```

`pnpm check`, `pnpm build`, and `pnpm test` are safe to run in this backend repository. The test profile covers backend logic and excludes frontend-source layout tests and live-Neon integration tests; run those in the complete application environment with a test database.

The existing Manus-hosted site and database are not changed by this repository migration. Any production data transfer from the old MySQL/TiDB database to Neon must be performed separately with a reviewed ETL/data-validation process before switching traffic.
