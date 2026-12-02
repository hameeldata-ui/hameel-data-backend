CREATE TABLE IF NOT EXISTS "monnify_reserved_accounts" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "account_reference" varchar(100) NOT NULL,
  "reservation_reference" varchar(100),
  "customer_email" varchar(320) NOT NULL,
  "customer_name" varchar(160) NOT NULL,
  "bank_name" varchar(120),
  "bank_code" varchar(16),
  "account_name" varchar(160),
  "account_number" varchar(32),
  "status" text DEFAULT 'pending' NOT NULL,
  "failure_reason" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "monnify_reserved_accounts_user_unique" ON "monnify_reserved_accounts" ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "monnify_reserved_accounts_reference_unique" ON "monnify_reserved_accounts" ("account_reference");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "monnify_reserved_accounts_number_unique" ON "monnify_reserved_accounts" ("account_number");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "monnify_reserved_accounts_status_index" ON "monnify_reserved_accounts" ("status");
