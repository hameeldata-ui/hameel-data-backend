import {
  boolean,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

/** Core identity record created through the managed secure session flow. */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
    email: varchar("email", { length: 320 }),
    passwordHash: varchar("passwordHash", { length: 255 }),
    paymentPinHash: varchar("paymentPinHash", { length: 255 }),
    phoneVerified: boolean("phoneVerified").default(false).notNull(),
    passwordResetOtp: varchar("passwordResetOtp", { length: 6 }),
    passwordResetOtpExpiry: timestamp("passwordResetOtpExpiry"),
    passwordResetOtpAttempts: int("passwordResetOtpAttempts").default(0).notNull(),
    passwordResetToken: varchar("passwordResetToken", { length: 64 }),
    passwordResetTokenExpiry: timestamp("passwordResetTokenExpiry"),
    activeSessionId: varchar("activeSessionId", { length: 64 }),
    adminLoginOtp: varchar("adminLoginOtp", { length: 6 }),
    adminLoginOtpExpiry: timestamp("adminLoginOtpExpiry"),
    adminLoginOtpAttempts: int("adminLoginOtpAttempts").default(0).notNull(),
    adminRecoveryPhone: varchar("adminRecoveryPhone", { length: 16 }),
    adminRecoveryPhoneVerified: boolean("adminRecoveryPhoneVerified").default(false).notNull(),
    adminRecoveryPhoneOtp: varchar("adminRecoveryPhoneOtp", { length: 6 }),
    adminRecoveryPhoneOtpExpiry: timestamp("adminRecoveryPhoneOtpExpiry"),
    adminRecoveryPhoneOtpAttempts: int("adminRecoveryPhoneOtpAttempts").default(0).notNull(),
    adminRecoveryToken: varchar("adminRecoveryToken", { length: 64 }),
    adminRecoveryTokenExpiry: timestamp("adminRecoveryTokenExpiry"),
    phoneVerificationOtp: varchar("phoneVerificationOtp", { length: 6 }),
    phoneVerificationOtpExpiry: timestamp("phoneVerificationOtpExpiry"),
    phoneVerificationAttempts: int("phoneVerificationAttempts").default(0).notNull(),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const passkeyCredentials = mysqlTable(
  "passkey_credentials",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    credentialId: varchar("credentialId", { length: 512 }).notNull(),
    publicKey: text("publicKey").notNull(),
    counter: int("counter").default(0).notNull(),
    transports: varchar("transports", { length: 255 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("passkey_credentials_credential_id_unique").on(table.credentialId),
    index("passkey_credentials_user_id_idx").on(table.userId),
  ],
);

export const profiles = mysqlTable(
  "profiles",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    fullName: varchar("fullName", { length: 160 }),
    phoneNumber: varchar("phoneNumber", { length: 16 }),
    email: varchar("email", { length: 320 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("profiles_user_id_unique").on(table.userId),
    uniqueIndex("profiles_phone_number_unique").on(table.phoneNumber),
  ],
);

export const wallets = mysqlTable(
  "wallets",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    balanceKobo: int("balanceKobo").default(0).notNull(),
    status: mysqlEnum("status", ["active", "frozen"]).default("active").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("wallets_user_id_unique").on(table.userId)],
);

/**
 * Source-separated wallet balances. This is additive foundation work: existing
 * wallet balances are intentionally not moved into these buckets until an
 * explicit, reviewed backfill is implemented.
 */
export const walletBalanceBuckets = mysqlTable(
  "wallet_balance_buckets",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    source: mysqlEnum("source", ["monnify", "user_transfer"]).notNull(),
    balanceKobo: int("balance_kobo").default(0).notNull(),
    status: mysqlEnum("status", ["active", "frozen"]).default("active").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("wallet_balance_buckets_user_source_unique").on(table.userId, table.source),
    index("wallet_balance_buckets_user_index").on(table.userId),
  ],
);

/** Immutable audit ledger for source-separated wallet credits and debits. */
export const walletBucketTransactions = mysqlTable(
  "wallet_bucket_transactions",
  {
    id: int("id").autoincrement().primaryKey(),
    bucketId: int("bucket_id").notNull().references(() => walletBalanceBuckets.id, { onDelete: "restrict" }),
    userId: int("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    source: mysqlEnum("source", ["monnify", "user_transfer"]).notNull(),
    type: mysqlEnum("type", ["funding", "transfer_in", "transfer_out", "purchase", "refund", "adjustment"]).notNull(),
    direction: mysqlEnum("direction", ["credit", "debit"]).notNull(),
    status: mysqlEnum("status", ["pending", "completed", "failed", "reversed"]).default("completed").notNull(),
    amountKobo: int("amount_kobo").notNull(),
    balanceAfterKobo: int("balance_after_kobo").notNull(),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    narration: varchar("narration", { length: 255 }).notNull(),
    relatedUserId: int("related_user_id").references(() => users.id, { onDelete: "restrict" }),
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
export const walletInternalTransfers = mysqlTable(
  "wallet_internal_transfers",
  {
    id: int("id").autoincrement().primaryKey(),
    senderUserId: int("sender_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    recipientUserId: int("recipient_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    amountKobo: int("amount_kobo").notNull(),
    status: mysqlEnum("status", ["pending", "completed", "failed", "reversed"]).default("pending").notNull(),
    senderTransactionId: int("sender_transaction_id").references(() => walletBucketTransactions.id, { onDelete: "restrict" }),
    recipientTransactionId: int("recipient_transaction_id").references(() => walletBucketTransactions.id, { onDelete: "restrict" }),
    failureReason: varchar("failure_reason", { length: 255 }),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("wallet_internal_transfers_reference_unique").on(table.reference),
    uniqueIndex("wallet_internal_transfers_idempotency_unique").on(table.idempotencyKey),
    index("wallet_internal_transfers_sender_created_index").on(table.senderUserId, table.createdAt),
    index("wallet_internal_transfers_recipient_created_index").on(table.recipientUserId, table.createdAt),
  ],
);

/** Pending customer funding requests. Credits are created only after explicit approval. */
export const walletFundingRequests = mysqlTable(
  "wallet_funding_requests",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    method: mysqlEnum("method", ["agent_transfer", "receipt_upload"]).notNull(),
    amountKobo: int("amount_kobo").notNull(),
    recipientPhoneNumber: varchar("recipient_phone_number", { length: 16 }),
    agentUserId: int("agent_user_id").references(() => users.id, { onDelete: "restrict" }),
    transferReference: varchar("transfer_reference", { length: 120 }),
    receiptKey: varchar("receipt_key", { length: 255 }),
    receiptUrl: varchar("receipt_url", { length: 500 }),
    status: mysqlEnum("status", ["pending", "approved", "rejected", "cancelled"]).default("pending").notNull(),
    reviewedByUserId: int("reviewed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
    reviewedAt: timestamp("reviewed_at"),
    adminNotes: varchar("admin_notes", { length: 1000 }),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("wallet_funding_requests_idempotency_unique").on(table.idempotencyKey),
    index("wallet_funding_requests_user_created_index").on(table.userId, table.createdAt),
    index("wallet_funding_requests_status_created_index").on(table.status, table.createdAt),
  ],
);

export const settlementWallets = mysqlTable("settlementWallets", {
  id: int("id").autoincrement().primaryKey(),
  balanceKobo: int("balanceKobo").default(0).notNull(),
  status: mysqlEnum("status", ["active", "frozen"]).default("active").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const dataPlans = mysqlTable(
  "dataPlans",
  {
    id: int("id").autoincrement().primaryKey(),
    network: mysqlEnum("network", ["MTN", "Airtel", "Glo", "9mobile", "Telecel", "AirtelTigo"]).notNull(),
    country: varchar("country", { length: 2 }).default("NG").notNull(),
    provider: varchar("provider", { length: 64 }).default("cheapdatahub").notNull(),
    currency: varchar("currency", { length: 3 }).default("NGN").notNull(),
    providerBundleId: varchar("providerBundleId", { length: 64 }),
    name: varchar("name", { length: 160 }).notNull(),
    dataSize: varchar("dataSize", { length: 48 }).notNull(),
    validity: varchar("validity", { length: 80 }).notNull(),
    sellingPriceKobo: int("sellingPriceKobo").notNull(),
    providerCostKobo: int("providerCostKobo").notNull(),
    providerCostVerified: boolean("providerCostVerified").default(false).notNull(),
    isActive: boolean("isActive").default(true).notNull(),
    sortOrder: int("sortOrder").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index("data_plans_network_active_index").on(table.network, table.isActive),
    uniqueIndex("data_plans_provider_bundle_unique").on(table.providerBundleId),
  ],
);

export const planPriceAuditLogs = mysqlTable(
  "planPriceAuditLogs",
  {
    id: int("id").autoincrement().primaryKey(),
    planId: int("planId").notNull().references(() => dataPlans.id, { onDelete: "restrict" }),
    actorUserId: int("actorUserId").notNull().references(() => users.id, { onDelete: "restrict" }),
    previousSellingPriceKobo: int("previousSellingPriceKobo").notNull(),
    newSellingPriceKobo: int("newSellingPriceKobo").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    index("plan_price_audit_plan_created_index").on(table.planId, table.createdAt),
    index("plan_price_audit_actor_created_index").on(table.actorUserId, table.createdAt),
  ],
);

export const serviceCharges = mysqlTable(
  "service_charges",
  {
    id: int("id").autoincrement().primaryKey(),
    type: mysqlEnum("type", ["electricity", "cable", "airtime", "waec", "jamb", "neco"]).notNull(),
    amount: int("amount").notNull(),
    updatedBy: int("updated_by").references(() => users.id, { onDelete: "restrict" }),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("service_charges_type_unique").on(table.type)],
);

export const serviceChargeAuditLogs = mysqlTable(
  "service_charge_audit_logs",
  {
    id: int("id").autoincrement().primaryKey(),
    serviceChargeId: int("service_charge_id").notNull().references(() => serviceCharges.id, { onDelete: "restrict" }),
    actorUserId: int("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    previousAmount: int("previous_amount").notNull(),
    newAmount: int("new_amount").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  table => [
    index("service_charge_audit_charge_created_index").on(table.serviceChargeId, table.createdAt),
    index("service_charge_audit_actor_created_index").on(table.actorUserId, table.createdAt),
  ],
);

export const toppaBalanceSettings = mysqlTable("toppa_balance_settings", {
  id: int("id").autoincrement().primaryKey(),
  thresholdNaira: int("threshold_naira").default(2000).notNull(),
  alertPhoneNumber: varchar("alert_phone_number", { length: 24 }),
  smsEnabled: boolean("sms_enabled").default(false).notNull(),
  lastBalanceKobo: int("last_balance_kobo"),
  lastCheckedAt: timestamp("last_checked_at"),
  lastSmsPreview: text("last_sms_preview"),
  lastSmsAttemptAt: timestamp("last_sms_attempt_at"),
  lastSmsSentAt: timestamp("last_sms_sent_at"),
  lastSmsError: text("last_sms_error"),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

/** Singleton server-controlled window for temporary guest catalogue browsing. */
export const browsingAccessWindows = mysqlTable(
  "browsing_access_windows",
  {
    id: int("id").autoincrement().primaryKey(),
    scope: varchar("scope", { length: 64 }).notNull(),
    activatedAt: timestamp("activated_at").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  table => [uniqueIndex("browsing_access_windows_scope_unique").on(table.scope)],
);

export const walletTransactions = mysqlTable(
  "walletTransactions",
  {
    id: int("id").autoincrement().primaryKey(),
    walletId: int("walletId").notNull().references(() => wallets.id, { onDelete: "restrict" }),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    type: mysqlEnum("type", ["topup", "purchase", "refund", "adjustment"]).notNull(),
    direction: mysqlEnum("direction", ["credit", "debit"]).notNull(),
    status: mysqlEnum("status", ["pending", "completed", "failed", "reversed"]).default("pending").notNull(),
    amountKobo: int("amountKobo").notNull(),
    balanceAfterKobo: int("balanceAfterKobo").notNull(),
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

export const orders = mysqlTable(
  "orders",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    dataPlanId: int("dataPlanId").notNull().references(() => dataPlans.id, { onDelete: "restrict" }),
    walletTransactionId: int("walletTransactionId"),
    reference: varchar("reference", { length: 80 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    network: mysqlEnum("network", ["MTN", "Airtel", "Glo", "9mobile", "Telecel", "AirtelTigo"]).notNull(),
    country: varchar("country", { length: 2 }).default("NG").notNull(),
    provider: varchar("provider", { length: 64 }).default("cheapdatahub").notNull(),
    currency: varchar("currency", { length: 3 }).default("NGN").notNull(),
    planName: varchar("planName", { length: 160 }).notNull(),
    dataSize: varchar("dataSize", { length: 48 }).notNull(),
    validity: varchar("validity", { length: 80 }).notNull(),
    providerBundleId: varchar("providerBundleId", { length: 64 }),
    recipientPhoneNumber: varchar("recipientPhoneNumber", { length: 16 }).notNull(),
    sellingPriceKobo: int("sellingPriceKobo").notNull(),
    providerCostKobo: int("providerCostKobo").notNull(),
    providerCostVerified: boolean("providerCostVerified").default(false).notNull(),
    profitKobo: int("profitKobo").notNull(),
    paymentMethod: mysqlEnum("paymentMethod", ["wallet", "paystack", "monnify"]).default("wallet").notNull(),
    paymentStatus: mysqlEnum("paymentStatus", ["pending", "paid", "failed", "reversed"]).default("pending").notNull(),
    fulfillmentStatus: mysqlEnum("fulfillmentStatus", ["pending", "processing", "accepted", "fulfilled", "failed"]).default("pending").notNull(),
    status: mysqlEnum("status", ["pending_payment", "paid", "processing", "accepted", "fulfilled", "failed", "refunded"]).default("pending_payment").notNull(),
    paidAt: timestamp("paidAt"),
    fulfilledAt: timestamp("fulfilledAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("orders_reference_unique").on(table.reference),
    uniqueIndex("orders_idempotency_unique").on(table.idempotencyKey),
    index("orders_user_created_index").on(table.userId, table.createdAt),
    index("orders_status_created_index").on(table.status, table.createdAt),
  ],
);

export const billOrders = mysqlTable(
  "bill_orders",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 80 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    service: mysqlEnum("service", ["airtime", "electricity", "cable", "waec", "jamb", "neco"]).notNull(),
    network: varchar("network", { length: 32 }),
    provider: varchar("provider", { length: 64 }).default("toppa").notNull(),
    recipientPhoneNumber: varchar("recipientPhoneNumber", { length: 16 }).notNull(),
    accountReference: varchar("accountReference", { length: 32 }),
    billAmountKobo: int("billAmountKobo").notNull(),
    serviceChargeKobo: int("serviceChargeKobo").notNull(),
    totalAmountKobo: int("totalAmountKobo").notNull(),
    currency: varchar("currency", { length: 3 }).default("NGN").notNull(),
    paymentStatus: mysqlEnum("paymentStatus", ["pending", "paid", "failed", "reversed"]).default("pending").notNull(),
    fulfillmentStatus: mysqlEnum("fulfillmentStatus", ["pending", "processing", "accepted", "fulfilled", "failed", "unsupported"]).default("pending").notNull(),
    providerReference: varchar("providerReference", { length: 100 }),
    providerResponse: text("providerResponse"),
    failureReason: varchar("failureReason", { length: 255 }),
    paidAt: timestamp("paidAt"),
    fulfilledAt: timestamp("fulfilledAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("bill_orders_reference_unique").on(table.reference),
    uniqueIndex("bill_orders_idempotency_unique").on(table.idempotencyKey),
    index("bill_orders_user_created_index").on(table.userId, table.createdAt),
  ],
);

export const payments = mysqlTable(
  "payments",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    orderId: int("orderId").references(() => orders.id, { onDelete: "restrict" }),
    billOrderId: int("billOrderId").references(() => billOrders.id, { onDelete: "restrict" }),
    walletTransactionId: int("walletTransactionId").references(() => walletTransactions.id, { onDelete: "restrict" }),
    purpose: mysqlEnum("purpose", ["wallet_topup", "data_order", "bill_order"]).notNull(),
    provider: mysqlEnum("provider", ["wallet", "paystack", "monnify"]).notNull(),
    providerReference: varchar("providerReference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    amountKobo: int("amountKobo").notNull(),
    currency: varchar("currency", { length: 3 }).default("NGN").notNull(),
    status: mysqlEnum("status", ["initialized", "verified", "failed", "reversed"]).default("initialized").notNull(),
    providerTransactionId: varchar("providerTransactionId", { length: 100 }),
    verificationPayload: text("verificationPayload"),
    verifiedAt: timestamp("verifiedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("payments_provider_reference_unique").on(table.providerReference),
    uniqueIndex("payments_idempotency_unique").on(table.idempotencyKey),
    index("payments_user_created_index").on(table.userId, table.createdAt),
  ],
);

export const refunds = mysqlTable(
  "refunds",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    paymentId: int("paymentId").notNull().references(() => payments.id, { onDelete: "restrict" }),
    orderId: int("orderId").references(() => orders.id, { onDelete: "restrict" }),
    billOrderId: int("billOrderId").references(() => billOrders.id, { onDelete: "restrict" }),
    method: mysqlEnum("method", ["wallet", "paystack"]).notNull(),
    status: mysqlEnum("status", ["pending", "processing", "completed", "failed"]).default("pending").notNull(),
    amountKobo: int("amountKobo").notNull(),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 160 }).notNull(),
    providerReference: varchar("providerReference", { length: 100 }),
    failureReason: text("failureReason"),
    auditNote: text("auditNote"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("refunds_reference_unique").on(table.reference),
    uniqueIndex("refunds_idempotency_unique").on(table.idempotencyKey),
    index("refunds_status_created_index").on(table.status, table.createdAt),
  ],
);

export const apiProviders = mysqlTable(
  "api_providers",
  {
    id: int("id").autoincrement().primaryKey(),
    slug: varchar("slug", { length: 64 }).notNull(),
    displayName: varchar("displayName", { length: 120 }).notNull(),
    baseUrl: varchar("baseUrl", { length: 255 }).notNull(),
    credentialSecretName: varchar("credentialSecretName", { length: 120 }).notNull(),
    enabled: boolean("enabled").default(false).notNull(),
    isPrimary: boolean("isPrimary").default(false).notNull(),
    healthStatus: mysqlEnum("healthStatus", ["unknown", "healthy", "degraded", "offline"]).default("unknown").notNull(),
    lastCheckedAt: timestamp("lastCheckedAt"),
    lastError: text("lastError"),
    lastBalanceKobo: int("lastBalanceKobo"),
    lastBalanceCheckedAt: timestamp("lastBalanceCheckedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("api_providers_slug_unique").on(table.slug), index("api_providers_enabled_index").on(table.enabled)],
);

export const apiServiceMappings = mysqlTable(
  "api_service_mappings",
  {
    id: int("id").autoincrement().primaryKey(),
    providerId: int("providerId").notNull().references(() => apiProviders.id, { onDelete: "restrict" }),
    service: varchar("service", { length: 64 }).notNull(),
    providerEndpoint: varchar("providerEndpoint", { length: 160 }).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("api_service_mappings_provider_service_unique").on(table.providerId, table.service), index("api_service_mappings_service_index").on(table.service)],
);

export const apiProviderHealthEvents = mysqlTable(
  "api_provider_health_events",
  {
    id: int("id").autoincrement().primaryKey(),
    providerId: int("providerId").notNull().references(() => apiProviders.id, { onDelete: "restrict" }),
    status: mysqlEnum("status", ["healthy", "degraded", "offline"]).notNull(),
    httpStatus: int("httpStatus"),
    responseMs: int("responseMs"),
    errorMessage: text("errorMessage"),
    checkedAt: timestamp("checkedAt").defaultNow().notNull(),
  },
  table => [index("api_provider_health_events_provider_checked_index").on(table.providerId, table.checkedAt)],
);

export const pricingProposals = mysqlTable(
  "pricing_proposals",
  {
    id: int("id").autoincrement().primaryKey(),
    productType: varchar("productType", { length: 32 }).notNull(),
    productKey: varchar("productKey", { length: 160 }).notNull(),
    displayName: varchar("displayName", { length: 200 }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    providerCostKobo: int("providerCostKobo"),
    providerCostVerified: boolean("providerCostVerified").default(false).notNull(),
    profitRateBps: int("profitRateBps"),
    minimumProfitKobo: int("minimumProfitKobo"),
    targetProfitKobo: int("targetProfitKobo"),
    paystackFeeKobo: int("paystackFeeKobo"),
    walletSellingPriceKobo: int("walletSellingPriceKobo"),
    paystackSellingPriceKobo: int("paystackSellingPriceKobo"),
    walletExpectedNetProfitKobo: int("walletExpectedNetProfitKobo"),
    paystackExpectedNetProfitKobo: int("paystackExpectedNetProfitKobo"),
    internationalPaystackFeeKobo: int("internationalPaystackFeeKobo"),
    internationalPaystackSellingPriceKobo: int("internationalPaystackSellingPriceKobo"),
    internationalPaystackExpectedNetProfitKobo: int("internationalPaystackExpectedNetProfitKobo"),
    status: mysqlEnum("status", ["pending_review", "approved", "rejected", "unavailable"]).default("pending_review").notNull(),
    unavailableReason: text("unavailableReason"),
    sourceMetadata: text("sourceMetadata"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("pricing_proposals_product_key_unique").on(table.productKey), index("pricing_proposals_status_index").on(table.status)],
);

export const reconciliationRuns = mysqlTable(
  "reconciliation_runs",
  {
    id: int("id").autoincrement().primaryKey(),
    taskUid: varchar("task_uid", { length: 100 }),
    status: mysqlEnum("status", ["completed", "failed"]).notNull(),
    outcome: mysqlEnum("outcome", ["clean", "partial", "failed", "no_action"]).default("no_action").notNull(),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
    scannedCount: int("scanned_count").default(0).notNull(),
    eligibleCount: int("eligible_count").default(0).notNull(),
    retriedCount: int("retried_count").default(0).notNull(),
    resolvedCount: int("resolved_count").default(0).notNull(),
    pendingCount: int("pending_count").default(0).notNull(),
    failedAttemptCount: int("failed_attempt_count").default(0).notNull(),
    skippedCount: int("skipped_count").default(0).notNull(),
    errorCount: int("error_count").default(0).notNull(),
    skippedReasons: text("skipped_reasons"),
    errorSummary: text("error_summary"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  table => [index("reconciliation_runs_created_index").on(table.createdAt)],
);

export const reconciliationSchedules = mysqlTable("reconciliation_schedules", {
  id: int("id").autoincrement().primaryKey(),
  taskUid: varchar("task_uid", { length: 100 }).unique(),
  cronExpression: varchar("cron_expression", { length: 64 }).notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  createdByUserId: int("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const apiServiceMappingAuditLogs = mysqlTable(
  "api_service_mapping_audit_logs",
  {
    id: int("id").autoincrement().primaryKey(),
    providerId: int("provider_id").notNull().references(() => apiProviders.id, { onDelete: "restrict" }),
    service: varchar("service", { length: 64 }).notNull(),
    previousEndpoint: varchar("previous_endpoint", { length: 160 }),
    newEndpoint: varchar("new_endpoint", { length: 160 }).notNull(),
    previousEnabled: boolean("previous_enabled"),
    newEnabled: boolean("new_enabled").notNull(),
    actorUserId: int("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  table => [index("api_mapping_audit_provider_service_index").on(table.providerId, table.service, table.createdAt)],
);

export const settlementTransactions = mysqlTable(
  "settlementTransactions",
  {
    id: int("id").autoincrement().primaryKey(),
    settlementWalletId: int("settlementWalletId").notNull().references(() => settlementWallets.id, { onDelete: "restrict" }),
    type: mysqlEnum("type", ["credit", "debit"]).notNull(),
    direction: mysqlEnum("direction", ["credit", "debit"]).notNull(),
    status: mysqlEnum("status", ["pending", "completed", "failed", "reversed"]).default("pending").notNull(),
    amountKobo: int("amountKobo").notNull(),
    balanceAfterKobo: int("balanceAfterKobo").notNull(),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 160 }).notNull(),
    narration: varchar("narration", { length: 255 }).notNull(),
    relatedPaymentId: int("relatedPaymentId").references(() => payments.id, { onDelete: "restrict" }),
    relatedOrderId: int("relatedOrderId").references(() => orders.id, { onDelete: "restrict" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("settlement_transactions_reference_unique").on(table.reference),
    uniqueIndex("settlement_transactions_idempotency_unique").on(table.idempotencyKey),
    index("settlement_transactions_wallet_created_index").on(table.settlementWalletId, table.createdAt),
  ],
);

export const settlementWithdrawals = mysqlTable(
  "settlementWithdrawals",
  {
    id: int("id").autoincrement().primaryKey(),
    requestedByUserId: int("requestedByUserId").notNull().references(() => users.id, { onDelete: "restrict" }),
    approvedByUserId: int("approvedByUserId").references(() => users.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 100 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 160 }).notNull(),
    amountKobo: int("amountKobo").notNull(),
    status: mysqlEnum("status", ["pending", "paid", "failed", "reversed"]).default("pending").notNull(),
    settlementTransactionId: int("settlementTransactionId").references(() => settlementTransactions.id, { onDelete: "restrict" }),
    restorationSettlementTransactionId: int("restorationSettlementTransactionId").references(() => settlementTransactions.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approvedAt"),
    completedAt: timestamp("completedAt"),
    failureReason: varchar("failureReason", { length: 255 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("settlement_withdrawals_reference_unique").on(table.reference),
    uniqueIndex("settlement_withdrawals_idempotency_unique").on(table.idempotencyKey),
    index("settlement_withdrawals_status_created_index").on(table.status, table.createdAt),
  ],
);

export const fulfillmentRecords = mysqlTable(
  "fulfillmentRecords",
  {
    id: int("id").autoincrement().primaryKey(),
    orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "restrict" }),
    mode: mysqlEnum("mode", ["mock", "live"]).notNull(),
    provider: varchar("provider", { length: 64 }).notNull(),
    providerReference: varchar("providerReference", { length: 100 }),
    actualProviderReference: varchar("actualProviderReference", { length: 100 }),
    providerStatus: varchar("providerStatus", { length: 64 }),
    providerHttpStatus: int("providerHttpStatus"),
    deliveryStatus: mysqlEnum("deliveryStatus", ["unknown", "accepted", "confirmed", "failed"]).default("unknown").notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    status: mysqlEnum("status", ["processing", "accepted", "confirmed", "succeeded", "failed", "unknown"]).default("processing").notNull(),
    attemptCount: int("attemptCount").default(1).notNull(),
    requestPayload: text("requestPayload"),
    responsePayload: text("responsePayload"),
    fulfilledAt: timestamp("fulfilledAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("fulfillment_records_order_unique").on(table.orderId),
    uniqueIndex("fulfillment_records_idempotency_unique").on(table.idempotencyKey),
    index("fulfillment_records_status_index").on(table.status),
  ],
);

export const fulfillmentProviderEvents = mysqlTable(
  "fulfillmentProviderEvents",
  {
    id: int("id").autoincrement().primaryKey(),
    eventId: varchar("eventId", { length: 160 }).notNull(),
    provider: varchar("provider", { length: 64 }).notNull(),
    orderReference: varchar("orderReference", { length: 80 }).notNull(),
    providerReference: varchar("providerReference", { length: 100 }),
    providerStatus: varchar("providerStatus", { length: 64 }),
    outcome: mysqlEnum("outcome", ["accepted", "confirmed", "failed", "unknown"]).notNull(),
    payload: text("payload").notNull(),
    processedAt: timestamp("processedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("fulfillment_provider_events_event_unique").on(table.eventId),
    index("fulfillment_provider_events_order_index").on(table.orderReference),
  ],
);

export const providerQueueSettings = mysqlTable(
  "provider_queue_settings",
  {
    id: int("id").autoincrement().primaryKey(),
    provider: varchar("provider", { length: 64 }).notNull(),
    concurrency: int("concurrency").default(1).notNull(),
    rpmLimit: int("rpm_limit"),
    enabled: boolean("enabled").default(true).notNull(),
    updatedByUserId: int("updated_by_user_id").references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("provider_queue_settings_provider_unique").on(table.provider)],
);

export const providerLocks = mysqlTable(
  "provider_locks",
  {
    provider: varchar("provider", { length: 64 }).primaryKey(),
    lockToken: varchar("lock_token", { length: 100 }),
    lockedUntil: timestamp("locked_until"),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
);

export const purchaseQueueJobs = mysqlTable(
  "purchase_queue_jobs",
  {
    id: int("id").autoincrement().primaryKey(),
    provider: varchar("provider", { length: 64 }).notNull(),
    orderId: int("order_id").notNull().references(() => orders.id, { onDelete: "restrict" }),
    orderReference: varchar("order_reference", { length: 80 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    status: mysqlEnum("status", ["queued", "processing", "unknown", "completed", "failed"]).default("queued").notNull(),
    attemptCount: int("attempt_count").default(0).notNull(),
    nextAttemptAt: timestamp("next_attempt_at").defaultNow().notNull(),
    lockedBy: varchar("locked_by", { length: 100 }),
    lockedAt: timestamp("locked_at"),
    lastHttpStatus: int("last_http_status"),
    providerReference: varchar("provider_reference", { length: 100 }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("purchase_queue_jobs_order_unique").on(table.orderId),
    uniqueIndex("purchase_queue_jobs_idempotency_unique").on(table.idempotencyKey),
    index("purchase_queue_jobs_provider_status_next_index").on(table.provider, table.status, table.nextAttemptAt),
  ],
);

export const refundReviewLogs = mysqlTable(
  "refund_review_logs",
  {
    id: varchar("id", { length: 180 }).primaryKey(),
    orderId: int("order_id").references(() => orders.id, { onDelete: "restrict" }),
    billOrderId: int("bill_order_id").references(() => billOrders.id, { onDelete: "restrict" }),
    orderType: mysqlEnum("order_type", ["data", "bill"]).notNull(),
    orderReference: varchar("order_reference", { length: 80 }).notNull(),
    paymentMethod: mysqlEnum("payment_method", ["paystack"]).notNull(),
    failureReason: text("failure_reason").notNull(),
    providerReference: varchar("provider_reference", { length: 100 }),
    amountKobo: int("amount_kobo").notNull(),
    status: mysqlEnum("status", ["pending_review", "approved_for_manual_refund", "rejected", "resolved_manually"]).default("pending_review").notNull(),
    adminNotes: text("admin_notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
    createdBySystem: boolean("created_by_system").default(true).notNull(),
  },
  table => [
    uniqueIndex("refund_review_logs_order_reference_unique").on(table.orderReference),
    index("refund_review_logs_status_created_index").on(table.status, table.createdAt),
  ],
);

export const withdrawalRecipients = mysqlTable(
  "withdrawalRecipients",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    bankCode: varchar("bankCode", { length: 16 }).notNull(),
    bankName: varchar("bankName", { length: 160 }).notNull(),
    accountName: varchar("accountName", { length: 160 }).notNull(),
    accountNumberLast4: varchar("accountNumberLast4", { length: 4 }).notNull(),
    accountFingerprint: varchar("accountFingerprint", { length: 64 }).notNull(),
    paystackRecipientCode: varchar("paystackRecipientCode", { length: 100 }).notNull(),
    status: mysqlEnum("status", ["verified", "revoked"]).default("verified").notNull(),
    verifiedAt: timestamp("verifiedAt").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("withdrawal_recipients_code_unique").on(table.paystackRecipientCode),
    uniqueIndex("withdrawal_recipients_user_fingerprint_unique").on(table.userId, table.accountFingerprint),
    index("withdrawal_recipients_user_status_index").on(table.userId, table.status),
  ],
);

export const withdrawals = mysqlTable(
  "withdrawals",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    recipientId: int("recipientId").notNull().references(() => withdrawalRecipients.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 50 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 100 }).notNull(),
    amountKobo: int("amountKobo").notNull(),
    feeKobo: int("feeKobo").notNull(),
    totalDebitKobo: int("totalDebitKobo").notNull(),
    status: mysqlEnum("status", ["pending", "processing", "paid", "failed", "reversed"]).default("pending").notNull(),
    providerStatus: varchar("providerStatus", { length: 32 }),
    providerTransferId: varchar("providerTransferId", { length: 100 }),
    providerTransferCode: varchar("providerTransferCode", { length: 100 }),
    debitWalletTransactionId: int("debitWalletTransactionId").references(() => walletTransactions.id, { onDelete: "restrict" }),
    restoreWalletTransactionId: int("restoreWalletTransactionId").references(() => walletTransactions.id, { onDelete: "restrict" }),
    approvedByUserId: int("approvedByUserId").references(() => users.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approvedAt"),
    paidAt: timestamp("paidAt"),
    failedAt: timestamp("failedAt"),
    reversedAt: timestamp("reversedAt"),
    failureReason: varchar("failureReason", { length: 255 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("withdrawals_reference_unique").on(table.reference),
    uniqueIndex("withdrawals_idempotency_unique").on(table.userId, table.idempotencyKey),
    index("withdrawals_user_created_index").on(table.userId, table.createdAt),
    index("withdrawals_status_created_index").on(table.status, table.createdAt),
  ],
);

export const withdrawalProviderEvents = mysqlTable(
  "withdrawalProviderEvents",
  {
    id: int("id").autoincrement().primaryKey(),
    withdrawalId: int("withdrawalId").references(() => withdrawals.id, { onDelete: "restrict" }),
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

export const monnifyWebhookEvents = mysqlTable(
  "monnifyWebhookEvents",
  {
    id: int("id").autoincrement().primaryKey(),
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

export const withdrawalAuditLogs = mysqlTable(
  "withdrawalAuditLogs",
  {
    id: int("id").autoincrement().primaryKey(),
    withdrawalId: int("withdrawalId").notNull().references(() => withdrawals.id, { onDelete: "restrict" }),
    actorUserId: int("actorUserId").references(() => users.id, { onDelete: "restrict" }),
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

export const notificationPreferences = mysqlTable(
  "notificationPreferences",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    soundEnabled: boolean("soundEnabled").default(true).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("notification_preferences_user_unique").on(table.userId)],
);

export const notifications = mysqlTable(
  "notifications",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: mysqlEnum("type", ["wallet_deposit", "wallet_withdrawal", "data_purchase", "transaction", "fulfillment", "refund"]).notNull(),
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

export const adminUsers = mysqlTable(
  "adminUsers",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: mysqlEnum("role", ["owner", "operations", "analyst"]).default("operations").notNull(),
    isActive: boolean("isActive").default(true).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("admin_users_user_id_unique").on(table.userId)],
);

export const tiktokOrders = mysqlTable(
  "tiktokOrders",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 40 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 160 }).notNull(),
    service: varchar("service", { length: 32 }).notNull(),
    target: varchar("target", { length: 2000 }).notNull(),
    priceKobo: int("priceKobo").notNull(),
    status: mysqlEnum("status", ["pending", "in_progress", "completed", "cancelled"]).default("pending").notNull(),
    adminNotes: text("adminNotes"),
    completedAt: timestamp("completedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("tiktok_orders_reference_unique").on(table.reference),
    uniqueIndex("tiktok_orders_idempotency_unique").on(table.idempotencyKey),
    index("tiktok_orders_user_created_index").on(table.userId, table.createdAt),
    index("tiktok_orders_status_created_index").on(table.status, table.createdAt),
  ],
);

export const tiktokSettings = mysqlTable(
  "tiktokSettings",
  {
    id: int("id").autoincrement().primaryKey(),
    service: varchar("service", { length: 32 }).notNull(),
    priceKobo: int("priceKobo").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("tiktok_settings_service_unique").on(table.service)],
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type DataPlan = typeof dataPlans.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type Wallet = typeof wallets.$inferSelect;
