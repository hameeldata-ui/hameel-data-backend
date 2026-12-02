import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/** Core identity record created through the managed secure session flow. */
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
    email: varchar("email", { length: 320 }),
    passwordHash: varchar("passwordHash", { length: 255 }),
    paymentPinHash: varchar("paymentPinHash", { length: 255 }),
    phoneVerified: boolean("phoneVerified").default(false).notNull(),
    passwordResetOtp: varchar("passwordResetOtp", { length: 6 }),
    passwordResetOtpExpiry: timestamp("passwordResetOtpExpiry"),
    passwordResetOtpAttempts: integer("passwordResetOtpAttempts").default(0).notNull(),
    passwordResetToken: varchar("passwordResetToken", { length: 64 }),
    passwordResetTokenExpiry: timestamp("passwordResetTokenExpiry"),
    activeSessionId: varchar("activeSessionId", { length: 64 }),
    adminLoginOtp: varchar("adminLoginOtp", { length: 6 }),
    adminLoginOtpExpiry: timestamp("adminLoginOtpExpiry"),
    adminLoginOtpAttempts: integer("adminLoginOtpAttempts").default(0).notNull(),
    adminRecoveryPhone: varchar("adminRecoveryPhone", { length: 16 }),
    adminRecoveryPhoneVerified: boolean("adminRecoveryPhoneVerified").default(false).notNull(),
    adminRecoveryPhoneOtp: varchar("adminRecoveryPhoneOtp", { length: 6 }),
    adminRecoveryPhoneOtpExpiry: timestamp("adminRecoveryPhoneOtpExpiry"),
    adminRecoveryPhoneOtpAttempts: integer("adminRecoveryPhoneOtpAttempts").default(0).notNull(),
    adminRecoveryToken: varchar("adminRecoveryToken", { length: 64 }),
    adminRecoveryTokenExpiry: timestamp("adminRecoveryTokenExpiry"),
    phoneVerificationOtp: varchar("phoneVerificationOtp", { length: 6 }),
    phoneVerificationOtpExpiry: timestamp("phoneVerificationOtpExpiry"),
    phoneVerificationAttempts: integer("phoneVerificationAttempts").default(0).notNull(),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: text("role").$type<"user" | "admin">().default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

/** One persistent Monnify collection account per customer. BVN/NIN is never stored here. */
export const monnifyReservedAccounts = pgTable(
  "monnify_reserved_accounts",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    accountReference: varchar("account_reference", { length: 100 }).notNull(),
    reservationReference: varchar("reservation_reference", { length: 100 }),
    customerEmail: varchar("customer_email", { length: 320 }).notNull(),
    customerName: varchar("customer_name", { length: 160 }).notNull(),
    bankName: varchar("bank_name", { length: 120 }),
    bankCode: varchar("bank_code", { length: 16 }),
    accountName: varchar("account_name", { length: 160 }),
    accountNumber: varchar("account_number", { length: 32 }),
    status: text("status").$type<"pending" | "active" | "failed" | "disabled">().default("pending").notNull(),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("monnify_reserved_accounts_user_unique").on(table.userId),
    uniqueIndex("monnify_reserved_accounts_reference_unique").on(table.accountReference),
    uniqueIndex("monnify_reserved_accounts_number_unique").on(table.accountNumber),
    index("monnify_reserved_accounts_status_index").on(table.status),
  ],
);

export const passkeyCredentials = pgTable(
  "passkey_credentials",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    credentialId: varchar("credentialId", { length: 512 }).notNull(),
    publicKey: text("publicKey").notNull(),
    counter: integer("counter").default(0).notNull(),
    transports: varchar("transports", { length: 255 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("passkey_credentials_credential_id_unique").on(table.credentialId),
    index("passkey_credentials_user_id_idx").on(table.userId),
  ],
);

export const profiles = pgTable(
  "profiles",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    fullName: varchar("fullName", { length: 160 }),
    phoneNumber: varchar("phoneNumber", { length: 16 }),
    email: varchar("email", { length: 320 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("profiles_user_id_unique").on(table.userId),
    uniqueIndex("profiles_phone_number_unique").on(table.phoneNumber),
  ],
);

export const wallets = pgTable(
  "wallets",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    balanceKobo: integer("balanceKobo").default(0).notNull(),
    status: text("status").$type<"active" | "frozen">().default("active").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("wallets_user_id_unique").on(table.userId)],
);

/**
 * Source-separated wallet balances. This is additive foundation work: existing
 * wallet balances are intentionally not moved into these buckets until an
 * explicit, reviewed backfill is implemented.
 */
export const walletBalanceBuckets = pgTable(
  "wallet_balance_buckets",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    source: text("source").$type<"monnify" | "user_transfer">().notNull(),
    balanceKobo: integer("balance_kobo").default(0).notNull(),
    status: text("status").$type<"active" | "frozen">().default("active").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("wallet_balance_buckets_user_source_unique").on(table.userId, table.source),
    index("wallet_balance_buckets_user_index").on(table.userId),
  ],
);

/** Immutable audit ledger for source-separated wallet credits and debits. */
export const walletBucketTransactions = pgTable(
  "wallet_bucket_transactions",
  {
    id: serial("id").primaryKey(),
    bucketId: integer("bucket_id").notNull().references(() => walletBalanceBuckets.id, { onDelete: "restrict" }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    source: text("source").$type<"monnify" | "user_transfer">().notNull(),
    type: text("type").$type<"funding" | "transfer_in" | "transfer_out" | "purchase" | "refund" | "adjustment">().notNull(),
    direction: text("direction").$type<"credit" | "debit">().notNull(),
    status: text("status").$type<"pending" | "completed" | "failed" | "reversed">().default("completed").notNull(),
    amountKobo: integer("amount_kobo").notNull(),
    balanceAfterKobo: integer("balance_after_kobo").notNull(),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    narration: varchar("narration", { length: 255 }).notNull(),
    relatedUserId: integer("related_user_id").references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("wallet_bucket_transactions_reference_unique").on(table.reference),
    uniqueIndex("wallet_bucket_transactions_idempotency_unique").on(table.idempotencyKey),
    index("wallet_bucket_transactions_user_created_index").on(table.userId, table.createdAt),
    index("wallet_bucket_transactions_bucket_created_index").on(table.bucketId, table.createdAt),
  ],
);

/** Internal user-to-user transfer request; no external provider call is made by this table. */
export const walletInternalTransfers = pgTable(
  "wallet_internal_transfers",
  {
    id: serial("id").primaryKey(),
    senderUserId: integer("sender_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    recipientUserId: integer("recipient_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    amountKobo: integer("amount_kobo").notNull(),
    status: text("status").$type<"pending" | "completed" | "failed" | "reversed">().default("pending").notNull(),
    senderTransactionId: integer("sender_transaction_id").references(() => walletBucketTransactions.id, { onDelete: "restrict" }),
    recipientTransactionId: integer("recipient_transaction_id").references(() => walletBucketTransactions.id, { onDelete: "restrict" }),
    failureReason: varchar("failure_reason", { length: 255 }),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("wallet_internal_transfers_reference_unique").on(table.reference),
    uniqueIndex("wallet_internal_transfers_idempotency_unique").on(table.idempotencyKey),
    index("wallet_internal_transfers_sender_created_index").on(table.senderUserId, table.createdAt),
    index("wallet_internal_transfers_recipient_created_index").on(table.recipientUserId, table.createdAt),
  ],
);

/** Pending customer funding requests. Credits are created only after explicit approval. */
export const walletFundingRequests = pgTable(
  "wallet_funding_requests",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    method: text("method").$type<"agent_transfer" | "receipt_upload">().notNull(),
    amountKobo: integer("amount_kobo").notNull(),
    recipientPhoneNumber: varchar("recipient_phone_number", { length: 16 }),
    agentUserId: integer("agent_user_id").references(() => users.id, { onDelete: "restrict" }),
    transferReference: varchar("transfer_reference", { length: 120 }),
    receiptKey: varchar("receipt_key", { length: 255 }),
    receiptUrl: varchar("receipt_url", { length: 500 }),
    status: text("status").$type<"pending" | "approved" | "rejected" | "cancelled">().default("pending").notNull(),
    reviewedByUserId: integer("reviewed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
    reviewedAt: timestamp("reviewed_at"),
    adminNotes: varchar("admin_notes", { length: 1000 }),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("wallet_funding_requests_idempotency_unique").on(table.idempotencyKey),
    index("wallet_funding_requests_user_created_index").on(table.userId, table.createdAt),
    index("wallet_funding_requests_status_created_index").on(table.status, table.createdAt),
  ],
);

export const settlementWallets = pgTable("settlementWallets", {
  id: serial("id").primaryKey(),
  balanceKobo: integer("balanceKobo").default(0).notNull(),
  status: text("status").$type<"active" | "frozen">().default("active").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export const dataPlans = pgTable(
  "dataPlans",
  {
    id: serial("id").primaryKey(),
    network: text("network").$type<"MTN" | "Airtel" | "Glo" | "9mobile" | "Telecel" | "AirtelTigo">().notNull(),
    country: varchar("country", { length: 2 }).default("NG").notNull(),
    provider: varchar("provider", { length: 64 }).default("cheapdatahub").notNull(),
    currency: varchar("currency", { length: 3 }).default("NGN").notNull(),
    providerBundleId: varchar("providerBundleId", { length: 64 }),
    name: varchar("name", { length: 160 }).notNull(),
    dataSize: varchar("dataSize", { length: 48 }).notNull(),
    validity: varchar("validity", { length: 80 }).notNull(),
    sellingPriceKobo: integer("sellingPriceKobo").notNull(),
    providerCostKobo: integer("providerCostKobo").notNull(),
    providerCostVerified: boolean("providerCostVerified").default(false).notNull(),
    isActive: boolean("isActive").default(true).notNull(),
    sortOrder: integer("sortOrder").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    index("data_plans_network_active_index").on(table.network, table.isActive),
    uniqueIndex("data_plans_provider_bundle_unique").on(table.providerBundleId),
  ],
);

export const planPriceAuditLogs = pgTable(
  "planPriceAuditLogs",
  {
    id: serial("id").primaryKey(),
    planId: integer("planId").notNull().references(() => dataPlans.id, { onDelete: "restrict" }),
    actorUserId: integer("actorUserId").notNull().references(() => users.id, { onDelete: "restrict" }),
    previousSellingPriceKobo: integer("previousSellingPriceKobo").notNull(),
    newSellingPriceKobo: integer("newSellingPriceKobo").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    index("plan_price_audit_plan_created_index").on(table.planId, table.createdAt),
    index("plan_price_audit_actor_created_index").on(table.actorUserId, table.createdAt),
  ],
);

export const serviceCharges = pgTable(
  "service_charges",
  {
    id: serial("id").primaryKey(),
    type: text("type").$type<"electricity" | "cable" | "airtime" | "waec" | "jamb" | "neco">().notNull(),
    amount: integer("amount").notNull(),
    updatedBy: integer("updated_by").references(() => users.id, { onDelete: "restrict" }),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  table => [uniqueIndex("service_charges_type_unique").on(table.type)],
);

export const serviceChargeAuditLogs = pgTable(
  "service_charge_audit_logs",
  {
    id: serial("id").primaryKey(),
    serviceChargeId: integer("service_charge_id").notNull().references(() => serviceCharges.id, { onDelete: "restrict" }),
    actorUserId: integer("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    previousAmount: integer("previous_amount").notNull(),
    newAmount: integer("new_amount").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  table => [
    index("service_charge_audit_charge_created_index").on(table.serviceChargeId, table.createdAt),
    index("service_charge_audit_actor_created_index").on(table.actorUserId, table.createdAt),
  ],
);

export const toppaBalanceSettings = pgTable("toppa_balance_settings", {
  id: serial("id").primaryKey(),
  thresholdNaira: integer("threshold_naira").default(2000).notNull(),
  alertPhoneNumber: varchar("alert_phone_number", { length: 24 }),
  smsEnabled: boolean("sms_enabled").default(false).notNull(),
  lastBalanceKobo: integer("last_balance_kobo"),
  lastCheckedAt: timestamp("last_checked_at"),
  lastSmsPreview: text("last_sms_preview"),
  lastSmsAttemptAt: timestamp("last_sms_attempt_at"),
  lastSmsSentAt: timestamp("last_sms_sent_at"),
  lastSmsError: text("last_sms_error"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** Singleton server-controlled window for temporary guest catalogue browsing. */
export const browsingAccessWindows = pgTable(
  "browsing_access_windows",
  {
    id: serial("id").primaryKey(),
    scope: varchar("scope", { length: 64 }).notNull(),
    activatedAt: timestamp("activated_at").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  table => [uniqueIndex("browsing_access_windows_scope_unique").on(table.scope)],
);

export const walletTransactions = pgTable(
  "walletTransactions",
  {
    id: serial("id").primaryKey(),
    walletId: integer("walletId").notNull().references(() => wallets.id, { onDelete: "restrict" }),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    type: text("type").$type<"topup" | "purchase" | "refund" | "adjustment">().notNull(),
    direction: text("direction").$type<"credit" | "debit">().notNull(),
    status: text("status").$type<"pending" | "completed" | "failed" | "reversed">().default("pending").notNull(),
    amountKobo: integer("amountKobo").notNull(),
    balanceAfterKobo: integer("balanceAfterKobo").notNull(),
    reference: varchar("reference", { length: 80 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    narration: varchar("narration", { length: 255 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("wallet_transactions_reference_unique").on(table.reference),
    uniqueIndex("wallet_transactions_idempotency_unique").on(table.idempotencyKey),
    index("wallet_transactions_user_created_index").on(table.userId, table.createdAt),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    dataPlanId: integer("dataPlanId").notNull().references(() => dataPlans.id, { onDelete: "restrict" }),
    walletTransactionId: integer("walletTransactionId"),
    reference: varchar("reference", { length: 80 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    network: text("network").$type<"MTN" | "Airtel" | "Glo" | "9mobile" | "Telecel" | "AirtelTigo">().notNull(),
    country: varchar("country", { length: 2 }).default("NG").notNull(),
    provider: varchar("provider", { length: 64 }).default("cheapdatahub").notNull(),
    currency: varchar("currency", { length: 3 }).default("NGN").notNull(),
    planName: varchar("planName", { length: 160 }).notNull(),
    dataSize: varchar("dataSize", { length: 48 }).notNull(),
    validity: varchar("validity", { length: 80 }).notNull(),
    providerBundleId: varchar("providerBundleId", { length: 64 }),
    recipientPhoneNumber: varchar("recipientPhoneNumber", { length: 16 }).notNull(),
    sellingPriceKobo: integer("sellingPriceKobo").notNull(),
    providerCostKobo: integer("providerCostKobo").notNull(),
    providerCostVerified: boolean("providerCostVerified").default(false).notNull(),
    profitKobo: integer("profitKobo").notNull(),
    paymentMethod: text("paymentMethod").$type<"wallet" | "paystack" | "monnify">().default("wallet").notNull(),
    paymentStatus: text("paymentStatus").$type<"pending" | "paid" | "failed" | "reversed">().default("pending").notNull(),
    fulfillmentStatus: text("fulfillmentStatus").$type<"pending" | "processing" | "accepted" | "fulfilled" | "failed">().default("pending").notNull(),
    status: text("status").$type<"pending_payment" | "paid" | "processing" | "accepted" | "fulfilled" | "failed" | "refunded">().default("pending_payment").notNull(),
    paidAt: timestamp("paidAt"),
    fulfilledAt: timestamp("fulfilledAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("orders_reference_unique").on(table.reference),
    uniqueIndex("orders_idempotency_unique").on(table.idempotencyKey),
    index("orders_user_created_index").on(table.userId, table.createdAt),
    index("orders_status_created_index").on(table.status, table.createdAt),
  ],
);

export const billOrders = pgTable(
  "bill_orders",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 80 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    service: text("service").$type<"airtime" | "electricity" | "cable" | "waec" | "jamb" | "neco">().notNull(),
    network: varchar("network", { length: 32 }),
    provider: varchar("provider", { length: 64 }).default("toppa").notNull(),
    recipientPhoneNumber: varchar("recipientPhoneNumber", { length: 16 }).notNull(),
    accountReference: varchar("accountReference", { length: 32 }),
    billAmountKobo: integer("billAmountKobo").notNull(),
    serviceChargeKobo: integer("serviceChargeKobo").notNull(),
    totalAmountKobo: integer("totalAmountKobo").notNull(),
    currency: varchar("currency", { length: 3 }).default("NGN").notNull(),
    paymentStatus: text("paymentStatus").$type<"pending" | "paid" | "failed" | "reversed">().default("pending").notNull(),
    fulfillmentStatus: text("fulfillmentStatus").$type<"pending" | "processing" | "accepted" | "fulfilled" | "failed" | "unsupported">().default("pending").notNull(),
    providerReference: varchar("providerReference", { length: 100 }),
    providerResponse: text("providerResponse"),
    failureReason: varchar("failureReason", { length: 255 }),
    paidAt: timestamp("paidAt"),
    fulfilledAt: timestamp("fulfilledAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("bill_orders_reference_unique").on(table.reference),
    uniqueIndex("bill_orders_idempotency_unique").on(table.idempotencyKey),
    index("bill_orders_user_created_index").on(table.userId, table.createdAt),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    orderId: integer("orderId").references(() => orders.id, { onDelete: "restrict" }),
    billOrderId: integer("billOrderId").references(() => billOrders.id, { onDelete: "restrict" }),
    walletTransactionId: integer("walletTransactionId").references(() => walletTransactions.id, { onDelete: "restrict" }),
    purpose: text("purpose").$type<"wallet_topup" | "data_order" | "bill_order">().notNull(),
    provider: text("provider").$type<"wallet" | "paystack" | "monnify">().notNull(),
    providerReference: varchar("providerReference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    amountKobo: integer("amountKobo").notNull(),
    currency: varchar("currency", { length: 3 }).default("NGN").notNull(),
    status: text("status").$type<"initialized" | "verified" | "failed" | "reversed">().default("initialized").notNull(),
    providerTransactionId: varchar("providerTransactionId", { length: 100 }),
    verificationPayload: text("verificationPayload"),
    verifiedAt: timestamp("verifiedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("payments_provider_reference_unique").on(table.providerReference),
    uniqueIndex("payments_idempotency_unique").on(table.idempotencyKey),
    index("payments_user_created_index").on(table.userId, table.createdAt),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    paymentId: integer("paymentId").notNull().references(() => payments.id, { onDelete: "restrict" }),
    orderId: integer("orderId").references(() => orders.id, { onDelete: "restrict" }),
    billOrderId: integer("billOrderId").references(() => billOrders.id, { onDelete: "restrict" }),
    method: text("method").$type<"wallet" | "paystack">().notNull(),
    status: text("status").$type<"pending" | "processing" | "completed" | "failed">().default("pending").notNull(),
    amountKobo: integer("amountKobo").notNull(),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 160 }).notNull(),
    providerReference: varchar("providerReference", { length: 100 }),
    failureReason: text("failureReason"),
    auditNote: text("auditNote"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("refunds_reference_unique").on(table.reference),
    uniqueIndex("refunds_idempotency_unique").on(table.idempotencyKey),
    index("refunds_status_created_index").on(table.status, table.createdAt),
  ],
);

export const apiProviders = pgTable(
  "api_providers",
  {
    id: serial("id").primaryKey(),
    slug: varchar("slug", { length: 64 }).notNull(),
    displayName: varchar("displayName", { length: 120 }).notNull(),
    baseUrl: varchar("baseUrl", { length: 255 }).notNull(),
    credentialSecretName: varchar("credentialSecretName", { length: 120 }).notNull(),
    enabled: boolean("enabled").default(false).notNull(),
    isPrimary: boolean("isPrimary").default(false).notNull(),
    healthStatus: text("healthStatus").$type<"unknown" | "healthy" | "degraded" | "offline">().default("unknown").notNull(),
    lastCheckedAt: timestamp("lastCheckedAt"),
    lastError: text("lastError"),
    lastBalanceKobo: integer("lastBalanceKobo"),
    lastBalanceCheckedAt: timestamp("lastBalanceCheckedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("api_providers_slug_unique").on(table.slug), index("api_providers_enabled_index").on(table.enabled)],
);

export const apiServiceMappings = pgTable(
  "api_service_mappings",
  {
    id: serial("id").primaryKey(),
    providerId: integer("providerId").notNull().references(() => apiProviders.id, { onDelete: "restrict" }),
    service: varchar("service", { length: 64 }).notNull(),
    providerEndpoint: varchar("providerEndpoint", { length: 160 }).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("api_service_mappings_provider_service_unique").on(table.providerId, table.service), index("api_service_mappings_service_index").on(table.service)],
);

export const apiProviderHealthEvents = pgTable(
  "api_provider_health_events",
  {
    id: serial("id").primaryKey(),
    providerId: integer("providerId").notNull().references(() => apiProviders.id, { onDelete: "restrict" }),
    status: text("status").$type<"healthy" | "degraded" | "offline">().notNull(),
    httpStatus: integer("httpStatus"),
    responseMs: integer("responseMs"),
    errorMessage: text("errorMessage"),
    checkedAt: timestamp("checkedAt").defaultNow().notNull(),
  },
  table => [index("api_provider_health_events_provider_checked_index").on(table.providerId, table.checkedAt)],
);

export const pricingProposals = pgTable(
  "pricing_proposals",
  {
    id: serial("id").primaryKey(),
    productType: varchar("productType", { length: 32 }).notNull(),
    productKey: varchar("productKey", { length: 160 }).notNull(),
    displayName: varchar("displayName", { length: 200 }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    providerCostKobo: integer("providerCostKobo"),
    providerCostVerified: boolean("providerCostVerified").default(false).notNull(),
    profitRateBps: integer("profitRateBps"),
    minimumProfitKobo: integer("minimumProfitKobo"),
    targetProfitKobo: integer("targetProfitKobo"),
    paystackFeeKobo: integer("paystackFeeKobo"),
    walletSellingPriceKobo: integer("walletSellingPriceKobo"),
    paystackSellingPriceKobo: integer("paystackSellingPriceKobo"),
    walletExpectedNetProfitKobo: integer("walletExpectedNetProfitKobo"),
    paystackExpectedNetProfitKobo: integer("paystackExpectedNetProfitKobo"),
    internationalPaystackFeeKobo: integer("internationalPaystackFeeKobo"),
    internationalPaystackSellingPriceKobo: integer("internationalPaystackSellingPriceKobo"),
    internationalPaystackExpectedNetProfitKobo: integer("internationalPaystackExpectedNetProfitKobo"),
    status: text("status").$type<"pending_review" | "approved" | "rejected" | "unavailable">().default("pending_review").notNull(),
    unavailableReason: text("unavailableReason"),
    sourceMetadata: text("sourceMetadata"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("pricing_proposals_product_key_unique").on(table.productKey), index("pricing_proposals_status_index").on(table.status)],
);

export const reconciliationRuns = pgTable(
  "reconciliation_runs",
  {
    id: serial("id").primaryKey(),
    taskUid: varchar("task_uid", { length: 100 }),
    status: text("status").$type<"completed" | "failed">().notNull(),
    outcome: text("outcome").$type<"clean" | "partial" | "failed" | "no_action">().default("no_action").notNull(),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
    scannedCount: integer("scanned_count").default(0).notNull(),
    eligibleCount: integer("eligible_count").default(0).notNull(),
    retriedCount: integer("retried_count").default(0).notNull(),
    resolvedCount: integer("resolved_count").default(0).notNull(),
    pendingCount: integer("pending_count").default(0).notNull(),
    failedAttemptCount: integer("failed_attempt_count").default(0).notNull(),
    skippedCount: integer("skipped_count").default(0).notNull(),
    errorCount: integer("error_count").default(0).notNull(),
    skippedReasons: text("skipped_reasons"),
    errorSummary: text("error_summary"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  table => [index("reconciliation_runs_created_index").on(table.createdAt)],
);

export const reconciliationSchedules = pgTable("reconciliation_schedules", {
  id: serial("id").primaryKey(),
  taskUid: varchar("task_uid", { length: 100 }).unique(),
  cronExpression: varchar("cron_expression", { length: 64 }).notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  createdByUserId: integer("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const apiServiceMappingAuditLogs = pgTable(
  "api_service_mapping_audit_logs",
  {
    id: serial("id").primaryKey(),
    providerId: integer("provider_id").notNull().references(() => apiProviders.id, { onDelete: "restrict" }),
    service: varchar("service", { length: 64 }).notNull(),
    previousEndpoint: varchar("previous_endpoint", { length: 160 }),
    newEndpoint: varchar("new_endpoint", { length: 160 }).notNull(),
    previousEnabled: boolean("previous_enabled"),
    newEnabled: boolean("new_enabled").notNull(),
    actorUserId: integer("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  table => [index("api_mapping_audit_provider_service_index").on(table.providerId, table.service, table.createdAt)],
);

export const settlementTransactions = pgTable(
  "settlementTransactions",
  {
    id: serial("id").primaryKey(),
    settlementWalletId: integer("settlementWalletId").notNull().references(() => settlementWallets.id, { onDelete: "restrict" }),
    type: text("type").$type<"credit" | "debit">().notNull(),
    direction: text("direction").$type<"credit" | "debit">().notNull(),
    status: text("status").$type<"pending" | "completed" | "failed" | "reversed">().default("pending").notNull(),
    amountKobo: integer("amountKobo").notNull(),
    balanceAfterKobo: integer("balanceAfterKobo").notNull(),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 160 }).notNull(),
    narration: varchar("narration", { length: 255 }).notNull(),
    relatedPaymentId: integer("relatedPaymentId").references(() => payments.id, { onDelete: "restrict" }),
    relatedOrderId: integer("relatedOrderId").references(() => orders.id, { onDelete: "restrict" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("settlement_transactions_reference_unique").on(table.reference),
    uniqueIndex("settlement_transactions_idempotency_unique").on(table.idempotencyKey),
    index("settlement_transactions_wallet_created_index").on(table.settlementWalletId, table.createdAt),
  ],
);

export const settlementWithdrawals = pgTable(
  "settlementWithdrawals",
  {
    id: serial("id").primaryKey(),
    requestedByUserId: integer("requestedByUserId").notNull().references(() => users.id, { onDelete: "restrict" }),
    approvedByUserId: integer("approvedByUserId").references(() => users.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 160 }).notNull(),
    amountKobo: integer("amountKobo").notNull(),
    status: text("status").$type<"pending" | "paid" | "failed" | "reversed">().default("pending").notNull(),
    settlementTransactionId: integer("settlementTransactionId").references(() => settlementTransactions.id, { onDelete: "restrict" }),
    restorationSettlementTransactionId: integer("restorationSettlementTransactionId").references(() => settlementTransactions.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approvedAt"),
    completedAt: timestamp("completedAt"),
    failureReason: varchar("failureReason", { length: 255 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("settlement_withdrawals_reference_unique").on(table.reference),
    uniqueIndex("settlement_withdrawals_idempotency_unique").on(table.idempotencyKey),
    index("settlement_withdrawals_status_created_index").on(table.status, table.createdAt),
  ],
);

export const fulfillmentRecords = pgTable(
  "fulfillmentRecords",
  {
    id: serial("id").primaryKey(),
    orderId: integer("orderId").notNull().references(() => orders.id, { onDelete: "restrict" }),
    mode: text("mode").$type<"mock" | "live">().notNull(),
    provider: varchar("provider", { length: 64 }).notNull(),
    providerReference: varchar("providerReference", { length: 100 }),
    actualProviderReference: varchar("actualProviderReference", { length: 100 }),
    providerStatus: varchar("providerStatus", { length: 64 }),
    providerHttpStatus: integer("providerHttpStatus"),
    deliveryStatus: text("deliveryStatus").$type<"unknown" | "accepted" | "confirmed" | "failed">().default("unknown").notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    status: text("status").$type<"processing" | "accepted" | "confirmed" | "succeeded" | "failed" | "unknown">().default("processing").notNull(),
    attemptCount: integer("attemptCount").default(1).notNull(),
    requestPayload: text("requestPayload"),
    responsePayload: text("responsePayload"),
    fulfilledAt: timestamp("fulfilledAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("fulfillment_records_order_unique").on(table.orderId),
    uniqueIndex("fulfillment_records_idempotency_unique").on(table.idempotencyKey),
    index("fulfillment_records_status_index").on(table.status),
  ],
);

export const fulfillmentProviderEvents = pgTable(
  "fulfillmentProviderEvents",
  {
    id: serial("id").primaryKey(),
    eventId: varchar("eventId", { length: 160 }).notNull(),
    provider: varchar("provider", { length: 64 }).notNull(),
    orderReference: varchar("orderReference", { length: 80 }).notNull(),
    providerReference: varchar("providerReference", { length: 100 }),
    providerStatus: varchar("providerStatus", { length: 64 }),
    outcome: text("outcome").$type<"accepted" | "confirmed" | "failed" | "unknown">().notNull(),
    payload: text("payload").notNull(),
    processedAt: timestamp("processedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("fulfillment_provider_events_event_unique").on(table.eventId),
    index("fulfillment_provider_events_order_index").on(table.orderReference),
  ],
);

export const providerQueueSettings = pgTable(
  "provider_queue_settings",
  {
    id: serial("id").primaryKey(),
    provider: varchar("provider", { length: 64 }).notNull(),
    concurrency: integer("concurrency").default(1).notNull(),
    rpmLimit: integer("rpm_limit"),
    enabled: boolean("enabled").default(true).notNull(),
    updatedByUserId: integer("updated_by_user_id").references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  table => [uniqueIndex("provider_queue_settings_provider_unique").on(table.provider)],
);

export const providerLocks = pgTable(
  "provider_locks",
  {
    provider: varchar("provider", { length: 64 }).primaryKey(),
    lockToken: varchar("lock_token", { length: 100 }),
    lockedUntil: timestamp("locked_until"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
);

export const purchaseQueueJobs = pgTable(
  "purchase_queue_jobs",
  {
    id: serial("id").primaryKey(),
    provider: varchar("provider", { length: 64 }).notNull(),
    orderId: integer("order_id").notNull().references(() => orders.id, { onDelete: "restrict" }),
    orderReference: varchar("order_reference", { length: 80 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    status: text("status").$type<"queued" | "processing" | "unknown" | "completed" | "failed">().default("queued").notNull(),
    attemptCount: integer("attempt_count").default(0).notNull(),
    nextAttemptAt: timestamp("next_attempt_at").defaultNow().notNull(),
    lockedBy: varchar("locked_by", { length: 100 }),
    lockedAt: timestamp("locked_at"),
    lastHttpStatus: integer("last_http_status"),
    providerReference: varchar("provider_reference", { length: 100 }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("purchase_queue_jobs_order_unique").on(table.orderId),
    uniqueIndex("purchase_queue_jobs_idempotency_unique").on(table.idempotencyKey),
    index("purchase_queue_jobs_provider_status_next_index").on(table.provider, table.status, table.nextAttemptAt),
  ],
);

export const refundReviewLogs = pgTable(
  "refund_review_logs",
  {
    id: varchar("id", { length: 180 }).primaryKey(),
    orderId: integer("order_id").references(() => orders.id, { onDelete: "restrict" }),
    billOrderId: integer("bill_order_id").references(() => billOrders.id, { onDelete: "restrict" }),
    orderType: text("order_type").$type<"data" | "bill">().notNull(),
    orderReference: varchar("order_reference", { length: 80 }).notNull(),
    paymentMethod: text("payment_method").$type<"paystack">().notNull(),
    failureReason: text("failure_reason").notNull(),
    providerReference: varchar("provider_reference", { length: 100 }),
    amountKobo: integer("amount_kobo").notNull(),
    status: text("status").$type<"pending_review" | "approved_for_manual_refund" | "rejected" | "resolved_manually">().default("pending_review").notNull(),
    adminNotes: text("admin_notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    createdBySystem: boolean("created_by_system").default(true).notNull(),
  },
  table => [
    uniqueIndex("refund_review_logs_order_reference_unique").on(table.orderReference),
    index("refund_review_logs_status_created_index").on(table.status, table.createdAt),
  ],
);

export const withdrawalRecipients = pgTable(
  "withdrawalRecipients",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    bankCode: varchar("bankCode", { length: 16 }).notNull(),
    bankName: varchar("bankName", { length: 160 }).notNull(),
    accountName: varchar("accountName", { length: 160 }).notNull(),
    accountNumberLast4: varchar("accountNumberLast4", { length: 4 }).notNull(),
    accountFingerprint: varchar("accountFingerprint", { length: 64 }).notNull(),
    paystackRecipientCode: varchar("paystackRecipientCode", { length: 100 }).notNull(),
    status: text("status").$type<"verified" | "revoked">().default("verified").notNull(),
    verifiedAt: timestamp("verifiedAt").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("withdrawal_recipients_code_unique").on(table.paystackRecipientCode),
    uniqueIndex("withdrawal_recipients_user_fingerprint_unique").on(table.userId, table.accountFingerprint),
    index("withdrawal_recipients_user_status_index").on(table.userId, table.status),
  ],
);

export const withdrawals = pgTable(
  "withdrawals",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    recipientId: integer("recipientId").notNull().references(() => withdrawalRecipients.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 50 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    amountKobo: integer("amountKobo").notNull(),
    feeKobo: integer("feeKobo").notNull(),
    totalDebitKobo: integer("totalDebitKobo").notNull(),
    status: text("status").$type<"pending" | "processing" | "paid" | "failed" | "reversed">().default("pending").notNull(),
    providerStatus: varchar("providerStatus", { length: 32 }),
    providerTransferId: varchar("providerTransferId", { length: 100 }),
    providerTransferCode: varchar("providerTransferCode", { length: 100 }),
    debitWalletTransactionId: integer("debitWalletTransactionId").references(() => walletTransactions.id, { onDelete: "restrict" }),
    restoreWalletTransactionId: integer("restoreWalletTransactionId").references(() => walletTransactions.id, { onDelete: "restrict" }),
    approvedByUserId: integer("approvedByUserId").references(() => users.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approvedAt"),
    paidAt: timestamp("paidAt"),
    failedAt: timestamp("failedAt"),
    reversedAt: timestamp("reversedAt"),
    failureReason: varchar("failureReason", { length: 255 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("withdrawals_reference_unique").on(table.reference),
    uniqueIndex("withdrawals_idempotency_unique").on(table.userId, table.idempotencyKey),
    index("withdrawals_user_created_index").on(table.userId, table.createdAt),
    index("withdrawals_status_created_index").on(table.status, table.createdAt),
  ],
);

export const withdrawalProviderEvents = pgTable(
  "withdrawalProviderEvents",
  {
    id: serial("id").primaryKey(),
    withdrawalId: integer("withdrawalId").references(() => withdrawals.id, { onDelete: "restrict" }),
    providerReference: varchar("providerReference", { length: 100 }).notNull(),
    eventType: varchar("eventType", { length: 64 }).notNull(),
    eventFingerprint: varchar("eventFingerprint", { length: 64 }).notNull(),
    payload: text("payload"),
    processed: boolean("processed").default(false).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    processedAt: timestamp("processedAt"),
  },
  table => [
    uniqueIndex("withdrawal_provider_events_fingerprint_unique").on(table.eventFingerprint),
    index("withdrawal_provider_events_reference_index").on(table.providerReference, table.createdAt),
  ],
);

export const monnifyWebhookEvents = pgTable(
  "monnifyWebhookEvents",
  {
    id: serial("id").primaryKey(),
    eventFingerprint: varchar("eventFingerprint", { length: 64 }).notNull(),
    eventType: varchar("eventType", { length: 64 }).notNull(),
    providerReference: varchar("providerReference", { length: 100 }),
    payload: text("payload"),
    processed: boolean("processed").default(false).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    claimedAt: timestamp("claimedAt"),
    processedAt: timestamp("processedAt"),
  },
  table => [
    uniqueIndex("monnify_webhook_events_fingerprint_unique").on(table.eventFingerprint),
    index("monnify_webhook_events_reference_index").on(table.providerReference, table.createdAt),
  ],
);

export const withdrawalAuditLogs = pgTable(
  "withdrawalAuditLogs",
  {
    id: serial("id").primaryKey(),
    withdrawalId: integer("withdrawalId").notNull().references(() => withdrawals.id, { onDelete: "restrict" }),
    actorUserId: integer("actorUserId").references(() => users.id, { onDelete: "restrict" }),
    action: varchar("action", { length: 64 }).notNull(),
    fromStatus: varchar("fromStatus", { length: 32 }),
    toStatus: varchar("toStatus", { length: 32 }),
    details: text("details"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    index("withdrawal_audit_withdrawal_created_index").on(table.withdrawalId, table.createdAt),
    index("withdrawal_audit_actor_created_index").on(table.actorUserId, table.createdAt),
  ],
);

export const notificationPreferences = pgTable(
  "notificationPreferences",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    soundEnabled: boolean("soundEnabled").default(true).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("notification_preferences_user_unique").on(table.userId)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<"wallet_deposit" | "wallet_withdrawal" | "data_purchase" | "transaction" | "fulfillment" | "refund">().notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    message: text("message").notNull(),
    status: varchar("status", { length: 32 }).notNull(),
    reference: varchar("reference", { length: 100 }),
    idempotencyKey: varchar("idempotencyKey", { length: 160 }).notNull(),
    isRead: boolean("isRead").default(false).notNull(),
    archivedAt: timestamp("archivedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("notifications_idempotency_unique").on(table.idempotencyKey),
    index("notifications_user_created_index").on(table.userId, table.createdAt),
    index("notifications_user_archived_index").on(table.userId, table.archivedAt),
  ],
);

export const adminUsers = pgTable(
  "adminUsers",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<"owner" | "operations" | "analyst">().default("operations").notNull(),
    isActive: boolean("isActive").default(true).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("admin_users_user_id_unique").on(table.userId)],
);

export const tiktokOrders = pgTable(
  "tiktokOrders",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 40 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 160 }).notNull(),
    service: varchar("service", { length: 32 }).notNull(),
    target: varchar("target", { length: 2000 }).notNull(),
    priceKobo: integer("priceKobo").notNull(),
    status: text("status").$type<"pending" | "in_progress" | "completed" | "cancelled">().default("pending").notNull(),
    adminNotes: text("adminNotes"),
    completedAt: timestamp("completedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("tiktok_orders_reference_unique").on(table.reference),
    uniqueIndex("tiktok_orders_idempotency_unique").on(table.idempotencyKey),
    index("tiktok_orders_user_created_index").on(table.userId, table.createdAt),
    index("tiktok_orders_status_created_index").on(table.status, table.createdAt),
  ],
);

export const tiktokSettings = pgTable(
  "tiktokSettings",
  {
    id: serial("id").primaryKey(),
    service: varchar("service", { length: 32 }).notNull(),
    priceKobo: integer("priceKobo").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("tiktok_settings_service_unique").on(table.service)],
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type DataPlan = typeof dataPlans.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type Wallet = typeof wallets.$inferSelect;
