# HAMEEL DATA Backend

Migration snapshot of the HAMEEL DATA server, tRPC procedures, database schema, wallet ledger, payment/provider integrations, receipt processing, and notification integrations.

## Deployment

This repository is intended for an always-on Node/Express service such as Render. Configure environment variables in the hosting provider's secret manager; do not commit `.env` files or credentials.

The current monorepo build is retained in `package.json`. Database migration uses the Drizzle configuration and the target Neon `DATABASE_URL`.
