CREATE TABLE "adminUsers" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"role" text DEFAULT 'operations' NOT NULL,
	"isActive" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_provider_health_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"providerId" integer NOT NULL,
	"status" text NOT NULL,
	"httpStatus" integer,
	"responseMs" integer,
	"errorMessage" text,
	"checkedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_providers" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" varchar(64) NOT NULL,
	"displayName" varchar(120) NOT NULL,
	"baseUrl" varchar(255) NOT NULL,
	"credentialSecretName" varchar(120) NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"isPrimary" boolean DEFAULT false NOT NULL,
	"healthStatus" text DEFAULT 'unknown' NOT NULL,
	"lastCheckedAt" timestamp,
	"lastError" text,
	"lastBalanceKobo" integer,
	"lastBalanceCheckedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_service_mapping_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider_id" integer NOT NULL,
	"service" varchar(64) NOT NULL,
	"previous_endpoint" varchar(160),
	"new_endpoint" varchar(160) NOT NULL,
	"previous_enabled" boolean,
	"new_enabled" boolean NOT NULL,
	"actor_user_id" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_service_mappings" (
	"id" serial PRIMARY KEY NOT NULL,
	"providerId" integer NOT NULL,
	"service" varchar(64) NOT NULL,
	"providerEndpoint" varchar(160) NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bill_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"reference" varchar(80) NOT NULL,
	"idempotencyKey" varchar(100) NOT NULL,
	"service" text NOT NULL,
	"network" varchar(32),
	"provider" varchar(64) DEFAULT 'toppa' NOT NULL,
	"recipientPhoneNumber" varchar(16) NOT NULL,
	"accountReference" varchar(32),
	"billAmountKobo" integer NOT NULL,
	"serviceChargeKobo" integer NOT NULL,
	"totalAmountKobo" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"paymentStatus" text DEFAULT 'pending' NOT NULL,
	"fulfillmentStatus" text DEFAULT 'pending' NOT NULL,
	"providerReference" varchar(100),
	"providerResponse" text,
	"failureReason" varchar(255),
	"paidAt" timestamp,
	"fulfilledAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "browsing_access_windows" (
	"id" serial PRIMARY KEY NOT NULL,
	"scope" varchar(64) NOT NULL,
	"activated_at" timestamp NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dataPlans" (
	"id" serial PRIMARY KEY NOT NULL,
	"network" text NOT NULL,
	"country" varchar(2) DEFAULT 'NG' NOT NULL,
	"provider" varchar(64) DEFAULT 'cheapdatahub' NOT NULL,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"providerBundleId" varchar(64),
	"name" varchar(160) NOT NULL,
	"dataSize" varchar(48) NOT NULL,
	"validity" varchar(80) NOT NULL,
	"sellingPriceKobo" integer NOT NULL,
	"providerCostKobo" integer NOT NULL,
	"providerCostVerified" boolean DEFAULT false NOT NULL,
	"isActive" boolean DEFAULT true NOT NULL,
	"sortOrder" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fulfillmentProviderEvents" (
	"id" serial PRIMARY KEY NOT NULL,
	"eventId" varchar(160) NOT NULL,
	"provider" varchar(64) NOT NULL,
	"orderReference" varchar(80) NOT NULL,
	"providerReference" varchar(100),
	"providerStatus" varchar(64),
	"outcome" text NOT NULL,
	"payload" text NOT NULL,
	"processedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fulfillmentRecords" (
	"id" serial PRIMARY KEY NOT NULL,
	"orderId" integer NOT NULL,
	"mode" text NOT NULL,
	"provider" varchar(64) NOT NULL,
	"providerReference" varchar(100),
	"actualProviderReference" varchar(100),
	"providerStatus" varchar(64),
	"providerHttpStatus" integer,
	"deliveryStatus" text DEFAULT 'unknown' NOT NULL,
	"idempotencyKey" varchar(100) NOT NULL,
	"status" text DEFAULT 'processing' NOT NULL,
	"attemptCount" integer DEFAULT 1 NOT NULL,
	"requestPayload" text,
	"responsePayload" text,
	"fulfilledAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monnifyWebhookEvents" (
	"id" serial PRIMARY KEY NOT NULL,
	"eventFingerprint" varchar(64) NOT NULL,
	"eventType" varchar(64) NOT NULL,
	"providerReference" varchar(100),
	"payload" text,
	"processed" boolean DEFAULT false NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"claimedAt" timestamp,
	"processedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "notificationPreferences" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"soundEnabled" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"type" text NOT NULL,
	"title" varchar(160) NOT NULL,
	"message" text NOT NULL,
	"status" varchar(32) NOT NULL,
	"reference" varchar(100),
	"idempotencyKey" varchar(160) NOT NULL,
	"isRead" boolean DEFAULT false NOT NULL,
	"archivedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"dataPlanId" integer NOT NULL,
	"walletTransactionId" integer,
	"reference" varchar(80) NOT NULL,
	"idempotencyKey" varchar(100) NOT NULL,
	"network" text NOT NULL,
	"country" varchar(2) DEFAULT 'NG' NOT NULL,
	"provider" varchar(64) DEFAULT 'cheapdatahub' NOT NULL,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"planName" varchar(160) NOT NULL,
	"dataSize" varchar(48) NOT NULL,
	"validity" varchar(80) NOT NULL,
	"providerBundleId" varchar(64),
	"recipientPhoneNumber" varchar(16) NOT NULL,
	"sellingPriceKobo" integer NOT NULL,
	"providerCostKobo" integer NOT NULL,
	"providerCostVerified" boolean DEFAULT false NOT NULL,
	"profitKobo" integer NOT NULL,
	"paymentMethod" text DEFAULT 'wallet' NOT NULL,
	"paymentStatus" text DEFAULT 'pending' NOT NULL,
	"fulfillmentStatus" text DEFAULT 'pending' NOT NULL,
	"status" text DEFAULT 'pending_payment' NOT NULL,
	"paidAt" timestamp,
	"fulfilledAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "passkey_credentials" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"credentialId" varchar(512) NOT NULL,
	"publicKey" text NOT NULL,
	"counter" integer DEFAULT 0 NOT NULL,
	"transports" varchar(255),
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"orderId" integer,
	"billOrderId" integer,
	"walletTransactionId" integer,
	"purpose" text NOT NULL,
	"provider" text NOT NULL,
	"providerReference" varchar(100) NOT NULL,
	"idempotencyKey" varchar(100) NOT NULL,
	"amountKobo" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"status" text DEFAULT 'initialized' NOT NULL,
	"providerTransactionId" varchar(100),
	"verificationPayload" text,
	"verifiedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "planPriceAuditLogs" (
	"id" serial PRIMARY KEY NOT NULL,
	"planId" integer NOT NULL,
	"actorUserId" integer NOT NULL,
	"previousSellingPriceKobo" integer NOT NULL,
	"newSellingPriceKobo" integer NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pricing_proposals" (
	"id" serial PRIMARY KEY NOT NULL,
	"productType" varchar(32) NOT NULL,
	"productKey" varchar(160) NOT NULL,
	"displayName" varchar(200) NOT NULL,
	"currency" varchar(3) NOT NULL,
	"providerCostKobo" integer,
	"providerCostVerified" boolean DEFAULT false NOT NULL,
	"profitRateBps" integer,
	"minimumProfitKobo" integer,
	"targetProfitKobo" integer,
	"paystackFeeKobo" integer,
	"walletSellingPriceKobo" integer,
	"paystackSellingPriceKobo" integer,
	"walletExpectedNetProfitKobo" integer,
	"paystackExpectedNetProfitKobo" integer,
	"internationalPaystackFeeKobo" integer,
	"internationalPaystackSellingPriceKobo" integer,
	"internationalPaystackExpectedNetProfitKobo" integer,
	"status" text DEFAULT 'pending_review' NOT NULL,
	"unavailableReason" text,
	"sourceMetadata" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"fullName" varchar(160),
	"phoneNumber" varchar(16),
	"email" varchar(320),
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_locks" (
	"provider" varchar(64) PRIMARY KEY NOT NULL,
	"lock_token" varchar(100),
	"locked_until" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_queue_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider" varchar(64) NOT NULL,
	"concurrency" integer DEFAULT 1 NOT NULL,
	"rpm_limit" integer,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_queue_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider" varchar(64) NOT NULL,
	"order_id" integer NOT NULL,
	"order_reference" varchar(80) NOT NULL,
	"idempotency_key" varchar(160) NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp DEFAULT now() NOT NULL,
	"locked_by" varchar(100),
	"locked_at" timestamp,
	"last_http_status" integer,
	"provider_reference" varchar(100),
	"last_error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reconciliation_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"task_uid" varchar(100),
	"status" text NOT NULL,
	"outcome" text DEFAULT 'no_action' NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp,
	"scanned_count" integer DEFAULT 0 NOT NULL,
	"eligible_count" integer DEFAULT 0 NOT NULL,
	"retried_count" integer DEFAULT 0 NOT NULL,
	"resolved_count" integer DEFAULT 0 NOT NULL,
	"pending_count" integer DEFAULT 0 NOT NULL,
	"failed_attempt_count" integer DEFAULT 0 NOT NULL,
	"skipped_count" integer DEFAULT 0 NOT NULL,
	"error_count" integer DEFAULT 0 NOT NULL,
	"skipped_reasons" text,
	"error_summary" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reconciliation_schedules" (
	"id" serial PRIMARY KEY NOT NULL,
	"task_uid" varchar(100),
	"cron_expression" varchar(64) NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_by_user_id" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "reconciliation_schedules_task_uid_unique" UNIQUE("task_uid")
);
--> statement-breakpoint
CREATE TABLE "refund_review_logs" (
	"id" varchar(180) PRIMARY KEY NOT NULL,
	"order_id" integer,
	"bill_order_id" integer,
	"order_type" text NOT NULL,
	"order_reference" varchar(80) NOT NULL,
	"payment_method" text NOT NULL,
	"failure_reason" text NOT NULL,
	"provider_reference" varchar(100),
	"amount_kobo" integer NOT NULL,
	"status" text DEFAULT 'pending_review' NOT NULL,
	"admin_notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"created_by_system" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"paymentId" integer NOT NULL,
	"orderId" integer,
	"billOrderId" integer,
	"method" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"amountKobo" integer NOT NULL,
	"reference" varchar(100) NOT NULL,
	"idempotencyKey" varchar(160) NOT NULL,
	"providerReference" varchar(100),
	"failureReason" text,
	"auditNote" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_charge_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"service_charge_id" integer NOT NULL,
	"actor_user_id" integer NOT NULL,
	"previous_amount" integer NOT NULL,
	"new_amount" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_charges" (
	"id" serial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"amount" integer NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlementTransactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"settlementWalletId" integer NOT NULL,
	"type" text NOT NULL,
	"direction" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"amountKobo" integer NOT NULL,
	"balanceAfterKobo" integer NOT NULL,
	"reference" varchar(100) NOT NULL,
	"idempotencyKey" varchar(160) NOT NULL,
	"narration" varchar(255) NOT NULL,
	"relatedPaymentId" integer,
	"relatedOrderId" integer,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlementWallets" (
	"id" serial PRIMARY KEY NOT NULL,
	"balanceKobo" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlementWithdrawals" (
	"id" serial PRIMARY KEY NOT NULL,
	"requestedByUserId" integer NOT NULL,
	"approvedByUserId" integer,
	"reference" varchar(100) NOT NULL,
	"idempotencyKey" varchar(160) NOT NULL,
	"amountKobo" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"settlementTransactionId" integer,
	"restorationSettlementTransactionId" integer,
	"approvedAt" timestamp,
	"completedAt" timestamp,
	"failureReason" varchar(255),
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tiktokOrders" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"reference" varchar(40) NOT NULL,
	"idempotencyKey" varchar(160) NOT NULL,
	"service" varchar(32) NOT NULL,
	"target" varchar(2000) NOT NULL,
	"priceKobo" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"adminNotes" text,
	"completedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tiktokSettings" (
	"id" serial PRIMARY KEY NOT NULL,
	"service" varchar(32) NOT NULL,
	"priceKobo" integer NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "toppa_balance_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"threshold_naira" integer DEFAULT 2000 NOT NULL,
	"alert_phone_number" varchar(24),
	"sms_enabled" boolean DEFAULT false NOT NULL,
	"last_balance_kobo" integer,
	"last_checked_at" timestamp,
	"last_sms_preview" text,
	"last_sms_attempt_at" timestamp,
	"last_sms_sent_at" timestamp,
	"last_sms_error" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"openId" varchar(64) NOT NULL,
	"name" text,
	"email" varchar(320),
	"passwordHash" varchar(255),
	"paymentPinHash" varchar(255),
	"phoneVerified" boolean DEFAULT false NOT NULL,
	"passwordResetOtp" varchar(6),
	"passwordResetOtpExpiry" timestamp,
	"passwordResetOtpAttempts" integer DEFAULT 0 NOT NULL,
	"passwordResetToken" varchar(64),
	"passwordResetTokenExpiry" timestamp,
	"activeSessionId" varchar(64),
	"adminLoginOtp" varchar(6),
	"adminLoginOtpExpiry" timestamp,
	"adminLoginOtpAttempts" integer DEFAULT 0 NOT NULL,
	"adminRecoveryPhone" varchar(16),
	"adminRecoveryPhoneVerified" boolean DEFAULT false NOT NULL,
	"adminRecoveryPhoneOtp" varchar(6),
	"adminRecoveryPhoneOtpExpiry" timestamp,
	"adminRecoveryPhoneOtpAttempts" integer DEFAULT 0 NOT NULL,
	"adminRecoveryToken" varchar(64),
	"adminRecoveryTokenExpiry" timestamp,
	"phoneVerificationOtp" varchar(6),
	"phoneVerificationOtpExpiry" timestamp,
	"phoneVerificationAttempts" integer DEFAULT 0 NOT NULL,
	"loginMethod" varchar(64),
	"role" text DEFAULT 'user' NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	"lastSignedIn" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_openId_unique" UNIQUE("openId")
);
--> statement-breakpoint
CREATE TABLE "wallet_balance_buckets" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"source" text NOT NULL,
	"balance_kobo" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_bucket_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"bucket_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"source" text NOT NULL,
	"type" text NOT NULL,
	"direction" text NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"amount_kobo" integer NOT NULL,
	"balance_after_kobo" integer NOT NULL,
	"reference" varchar(100) NOT NULL,
	"idempotency_key" varchar(160) NOT NULL,
	"narration" varchar(255) NOT NULL,
	"related_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_funding_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"method" text NOT NULL,
	"amount_kobo" integer NOT NULL,
	"recipient_phone_number" varchar(16),
	"agent_user_id" integer,
	"transfer_reference" varchar(120),
	"receipt_key" varchar(255),
	"receipt_url" varchar(500),
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by_user_id" integer,
	"reviewed_at" timestamp,
	"admin_notes" varchar(1000),
	"idempotency_key" varchar(160) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_internal_transfers" (
	"id" serial PRIMARY KEY NOT NULL,
	"sender_user_id" integer NOT NULL,
	"recipient_user_id" integer NOT NULL,
	"reference" varchar(100) NOT NULL,
	"idempotency_key" varchar(160) NOT NULL,
	"amount_kobo" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"sender_transaction_id" integer,
	"recipient_transaction_id" integer,
	"failure_reason" varchar(255),
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "walletTransactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"walletId" integer NOT NULL,
	"userId" integer NOT NULL,
	"type" text NOT NULL,
	"direction" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"amountKobo" integer NOT NULL,
	"balanceAfterKobo" integer NOT NULL,
	"reference" varchar(80) NOT NULL,
	"idempotencyKey" varchar(100) NOT NULL,
	"narration" varchar(255) NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallets" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"balanceKobo" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "withdrawalAuditLogs" (
	"id" serial PRIMARY KEY NOT NULL,
	"withdrawalId" integer NOT NULL,
	"actorUserId" integer,
	"action" varchar(64) NOT NULL,
	"fromStatus" varchar(32),
	"toStatus" varchar(32),
	"details" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "withdrawalProviderEvents" (
	"id" serial PRIMARY KEY NOT NULL,
	"withdrawalId" integer,
	"providerReference" varchar(100) NOT NULL,
	"eventType" varchar(64) NOT NULL,
	"eventFingerprint" varchar(64) NOT NULL,
	"payload" text,
	"processed" boolean DEFAULT false NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"processedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "withdrawalRecipients" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"bankCode" varchar(16) NOT NULL,
	"bankName" varchar(160) NOT NULL,
	"accountName" varchar(160) NOT NULL,
	"accountNumberLast4" varchar(4) NOT NULL,
	"accountFingerprint" varchar(64) NOT NULL,
	"paystackRecipientCode" varchar(100) NOT NULL,
	"status" text DEFAULT 'verified' NOT NULL,
	"verifiedAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "withdrawals" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"recipientId" integer NOT NULL,
	"reference" varchar(50) NOT NULL,
	"idempotencyKey" varchar(100) NOT NULL,
	"amountKobo" integer NOT NULL,
	"feeKobo" integer NOT NULL,
	"totalDebitKobo" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"providerStatus" varchar(32),
	"providerTransferId" varchar(100),
	"providerTransferCode" varchar(100),
	"debitWalletTransactionId" integer,
	"restoreWalletTransactionId" integer,
	"approvedByUserId" integer,
	"approvedAt" timestamp,
	"paidAt" timestamp,
	"failedAt" timestamp,
	"reversedAt" timestamp,
	"failureReason" varchar(255),
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "adminUsers" ADD CONSTRAINT "adminUsers_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_provider_health_events" ADD CONSTRAINT "api_provider_health_events_providerId_api_providers_id_fk" FOREIGN KEY ("providerId") REFERENCES "public"."api_providers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_service_mapping_audit_logs" ADD CONSTRAINT "api_service_mapping_audit_logs_provider_id_api_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."api_providers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_service_mapping_audit_logs" ADD CONSTRAINT "api_service_mapping_audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_service_mappings" ADD CONSTRAINT "api_service_mappings_providerId_api_providers_id_fk" FOREIGN KEY ("providerId") REFERENCES "public"."api_providers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_orders" ADD CONSTRAINT "bill_orders_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fulfillmentRecords" ADD CONSTRAINT "fulfillmentRecords_orderId_orders_id_fk" FOREIGN KEY ("orderId") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notificationPreferences" ADD CONSTRAINT "notificationPreferences_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_dataPlanId_dataPlans_id_fk" FOREIGN KEY ("dataPlanId") REFERENCES "public"."dataPlans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passkey_credentials" ADD CONSTRAINT "passkey_credentials_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_orderId_orders_id_fk" FOREIGN KEY ("orderId") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_billOrderId_bill_orders_id_fk" FOREIGN KEY ("billOrderId") REFERENCES "public"."bill_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_walletTransactionId_walletTransactions_id_fk" FOREIGN KEY ("walletTransactionId") REFERENCES "public"."walletTransactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planPriceAuditLogs" ADD CONSTRAINT "planPriceAuditLogs_planId_dataPlans_id_fk" FOREIGN KEY ("planId") REFERENCES "public"."dataPlans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planPriceAuditLogs" ADD CONSTRAINT "planPriceAuditLogs_actorUserId_users_id_fk" FOREIGN KEY ("actorUserId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_queue_settings" ADD CONSTRAINT "provider_queue_settings_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_queue_jobs" ADD CONSTRAINT "purchase_queue_jobs_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_schedules" ADD CONSTRAINT "reconciliation_schedules_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_review_logs" ADD CONSTRAINT "refund_review_logs_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_review_logs" ADD CONSTRAINT "refund_review_logs_bill_order_id_bill_orders_id_fk" FOREIGN KEY ("bill_order_id") REFERENCES "public"."bill_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_paymentId_payments_id_fk" FOREIGN KEY ("paymentId") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_orderId_orders_id_fk" FOREIGN KEY ("orderId") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_billOrderId_bill_orders_id_fk" FOREIGN KEY ("billOrderId") REFERENCES "public"."bill_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_charge_audit_logs" ADD CONSTRAINT "service_charge_audit_logs_service_charge_id_service_charges_id_fk" FOREIGN KEY ("service_charge_id") REFERENCES "public"."service_charges"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_charge_audit_logs" ADD CONSTRAINT "service_charge_audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_charges" ADD CONSTRAINT "service_charges_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlementTransactions" ADD CONSTRAINT "settlementTransactions_settlementWalletId_settlementWallets_id_fk" FOREIGN KEY ("settlementWalletId") REFERENCES "public"."settlementWallets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlementTransactions" ADD CONSTRAINT "settlementTransactions_relatedPaymentId_payments_id_fk" FOREIGN KEY ("relatedPaymentId") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlementTransactions" ADD CONSTRAINT "settlementTransactions_relatedOrderId_orders_id_fk" FOREIGN KEY ("relatedOrderId") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlementWithdrawals" ADD CONSTRAINT "settlementWithdrawals_requestedByUserId_users_id_fk" FOREIGN KEY ("requestedByUserId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlementWithdrawals" ADD CONSTRAINT "settlementWithdrawals_approvedByUserId_users_id_fk" FOREIGN KEY ("approvedByUserId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlementWithdrawals" ADD CONSTRAINT "settlementWithdrawals_settlementTransactionId_settlementTransactions_id_fk" FOREIGN KEY ("settlementTransactionId") REFERENCES "public"."settlementTransactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlementWithdrawals" ADD CONSTRAINT "settlementWithdrawals_restorationSettlementTransactionId_settlementTransactions_id_fk" FOREIGN KEY ("restorationSettlementTransactionId") REFERENCES "public"."settlementTransactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tiktokOrders" ADD CONSTRAINT "tiktokOrders_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_balance_buckets" ADD CONSTRAINT "wallet_balance_buckets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_bucket_transactions" ADD CONSTRAINT "wallet_bucket_transactions_bucket_id_wallet_balance_buckets_id_fk" FOREIGN KEY ("bucket_id") REFERENCES "public"."wallet_balance_buckets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_bucket_transactions" ADD CONSTRAINT "wallet_bucket_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_bucket_transactions" ADD CONSTRAINT "wallet_bucket_transactions_related_user_id_users_id_fk" FOREIGN KEY ("related_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_funding_requests" ADD CONSTRAINT "wallet_funding_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_funding_requests" ADD CONSTRAINT "wallet_funding_requests_agent_user_id_users_id_fk" FOREIGN KEY ("agent_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_funding_requests" ADD CONSTRAINT "wallet_funding_requests_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_internal_transfers" ADD CONSTRAINT "wallet_internal_transfers_sender_user_id_users_id_fk" FOREIGN KEY ("sender_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_internal_transfers" ADD CONSTRAINT "wallet_internal_transfers_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_internal_transfers" ADD CONSTRAINT "wallet_internal_transfers_sender_transaction_id_wallet_bucket_transactions_id_fk" FOREIGN KEY ("sender_transaction_id") REFERENCES "public"."wallet_bucket_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_internal_transfers" ADD CONSTRAINT "wallet_internal_transfers_recipient_transaction_id_wallet_bucket_transactions_id_fk" FOREIGN KEY ("recipient_transaction_id") REFERENCES "public"."wallet_bucket_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "walletTransactions" ADD CONSTRAINT "walletTransactions_walletId_wallets_id_fk" FOREIGN KEY ("walletId") REFERENCES "public"."wallets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "walletTransactions" ADD CONSTRAINT "walletTransactions_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawalAuditLogs" ADD CONSTRAINT "withdrawalAuditLogs_withdrawalId_withdrawals_id_fk" FOREIGN KEY ("withdrawalId") REFERENCES "public"."withdrawals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawalAuditLogs" ADD CONSTRAINT "withdrawalAuditLogs_actorUserId_users_id_fk" FOREIGN KEY ("actorUserId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawalProviderEvents" ADD CONSTRAINT "withdrawalProviderEvents_withdrawalId_withdrawals_id_fk" FOREIGN KEY ("withdrawalId") REFERENCES "public"."withdrawals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawalRecipients" ADD CONSTRAINT "withdrawalRecipients_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_recipientId_withdrawalRecipients_id_fk" FOREIGN KEY ("recipientId") REFERENCES "public"."withdrawalRecipients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_debitWalletTransactionId_walletTransactions_id_fk" FOREIGN KEY ("debitWalletTransactionId") REFERENCES "public"."walletTransactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_restoreWalletTransactionId_walletTransactions_id_fk" FOREIGN KEY ("restoreWalletTransactionId") REFERENCES "public"."walletTransactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD CONSTRAINT "withdrawals_approvedByUserId_users_id_fk" FOREIGN KEY ("approvedByUserId") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "admin_users_user_id_unique" ON "adminUsers" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "api_provider_health_events_provider_checked_index" ON "api_provider_health_events" USING btree ("providerId","checkedAt");--> statement-breakpoint
CREATE UNIQUE INDEX "api_providers_slug_unique" ON "api_providers" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "api_providers_enabled_index" ON "api_providers" USING btree ("enabled");--> statement-breakpoint
CREATE INDEX "api_mapping_audit_provider_service_index" ON "api_service_mapping_audit_logs" USING btree ("provider_id","service","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "api_service_mappings_provider_service_unique" ON "api_service_mappings" USING btree ("providerId","service");--> statement-breakpoint
CREATE INDEX "api_service_mappings_service_index" ON "api_service_mappings" USING btree ("service");--> statement-breakpoint
CREATE UNIQUE INDEX "bill_orders_reference_unique" ON "bill_orders" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "bill_orders_idempotency_unique" ON "bill_orders" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "bill_orders_user_created_index" ON "bill_orders" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "browsing_access_windows_scope_unique" ON "browsing_access_windows" USING btree ("scope");--> statement-breakpoint
CREATE INDEX "data_plans_network_active_index" ON "dataPlans" USING btree ("network","isActive");--> statement-breakpoint
CREATE UNIQUE INDEX "data_plans_provider_bundle_unique" ON "dataPlans" USING btree ("providerBundleId");--> statement-breakpoint
CREATE UNIQUE INDEX "fulfillment_provider_events_event_unique" ON "fulfillmentProviderEvents" USING btree ("eventId");--> statement-breakpoint
CREATE INDEX "fulfillment_provider_events_order_index" ON "fulfillmentProviderEvents" USING btree ("orderReference");--> statement-breakpoint
CREATE UNIQUE INDEX "fulfillment_records_order_unique" ON "fulfillmentRecords" USING btree ("orderId");--> statement-breakpoint
CREATE UNIQUE INDEX "fulfillment_records_idempotency_unique" ON "fulfillmentRecords" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "fulfillment_records_status_index" ON "fulfillmentRecords" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "monnify_webhook_events_fingerprint_unique" ON "monnifyWebhookEvents" USING btree ("eventFingerprint");--> statement-breakpoint
CREATE INDEX "monnify_webhook_events_reference_index" ON "monnifyWebhookEvents" USING btree ("providerReference","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_preferences_user_unique" ON "notificationPreferences" USING btree ("userId");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_idempotency_unique" ON "notifications" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "notifications_user_created_index" ON "notifications" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "notifications_user_archived_index" ON "notifications" USING btree ("userId","archivedAt");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_reference_unique" ON "orders" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_idempotency_unique" ON "orders" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "orders_user_created_index" ON "orders" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "orders_status_created_index" ON "orders" USING btree ("status","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "passkey_credentials_credential_id_unique" ON "passkey_credentials" USING btree ("credentialId");--> statement-breakpoint
CREATE INDEX "passkey_credentials_user_id_idx" ON "passkey_credentials" USING btree ("userId");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_reference_unique" ON "payments" USING btree ("providerReference");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_idempotency_unique" ON "payments" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "payments_user_created_index" ON "payments" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "plan_price_audit_plan_created_index" ON "planPriceAuditLogs" USING btree ("planId","createdAt");--> statement-breakpoint
CREATE INDEX "plan_price_audit_actor_created_index" ON "planPriceAuditLogs" USING btree ("actorUserId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "pricing_proposals_product_key_unique" ON "pricing_proposals" USING btree ("productKey");--> statement-breakpoint
CREATE INDEX "pricing_proposals_status_index" ON "pricing_proposals" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "profiles_user_id_unique" ON "profiles" USING btree ("userId");--> statement-breakpoint
CREATE UNIQUE INDEX "profiles_phone_number_unique" ON "profiles" USING btree ("phoneNumber");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_queue_settings_provider_unique" ON "provider_queue_settings" USING btree ("provider");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_queue_jobs_order_unique" ON "purchase_queue_jobs" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_queue_jobs_idempotency_unique" ON "purchase_queue_jobs" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "purchase_queue_jobs_provider_status_next_index" ON "purchase_queue_jobs" USING btree ("provider","status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "reconciliation_runs_created_index" ON "reconciliation_runs" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "refund_review_logs_order_reference_unique" ON "refund_review_logs" USING btree ("order_reference");--> statement-breakpoint
CREATE INDEX "refund_review_logs_status_created_index" ON "refund_review_logs" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_reference_unique" ON "refunds" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_idempotency_unique" ON "refunds" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "refunds_status_created_index" ON "refunds" USING btree ("status","createdAt");--> statement-breakpoint
CREATE INDEX "service_charge_audit_charge_created_index" ON "service_charge_audit_logs" USING btree ("service_charge_id","created_at");--> statement-breakpoint
CREATE INDEX "service_charge_audit_actor_created_index" ON "service_charge_audit_logs" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "service_charges_type_unique" ON "service_charges" USING btree ("type");--> statement-breakpoint
CREATE UNIQUE INDEX "settlement_transactions_reference_unique" ON "settlementTransactions" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "settlement_transactions_idempotency_unique" ON "settlementTransactions" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "settlement_transactions_wallet_created_index" ON "settlementTransactions" USING btree ("settlementWalletId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "settlement_withdrawals_reference_unique" ON "settlementWithdrawals" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "settlement_withdrawals_idempotency_unique" ON "settlementWithdrawals" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "settlement_withdrawals_status_created_index" ON "settlementWithdrawals" USING btree ("status","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "tiktok_orders_reference_unique" ON "tiktokOrders" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "tiktok_orders_idempotency_unique" ON "tiktokOrders" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "tiktok_orders_user_created_index" ON "tiktokOrders" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "tiktok_orders_status_created_index" ON "tiktokOrders" USING btree ("status","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "tiktok_settings_service_unique" ON "tiktokSettings" USING btree ("service");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_balance_buckets_user_source_unique" ON "wallet_balance_buckets" USING btree ("user_id","source");--> statement-breakpoint
CREATE INDEX "wallet_balance_buckets_user_index" ON "wallet_balance_buckets" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_bucket_transactions_reference_unique" ON "wallet_bucket_transactions" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_bucket_transactions_idempotency_unique" ON "wallet_bucket_transactions" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "wallet_bucket_transactions_user_created_index" ON "wallet_bucket_transactions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "wallet_bucket_transactions_bucket_created_index" ON "wallet_bucket_transactions" USING btree ("bucket_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_funding_requests_idempotency_unique" ON "wallet_funding_requests" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "wallet_funding_requests_user_created_index" ON "wallet_funding_requests" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "wallet_funding_requests_status_created_index" ON "wallet_funding_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_internal_transfers_reference_unique" ON "wallet_internal_transfers" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_internal_transfers_idempotency_unique" ON "wallet_internal_transfers" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "wallet_internal_transfers_sender_created_index" ON "wallet_internal_transfers" USING btree ("sender_user_id","created_at");--> statement-breakpoint
CREATE INDEX "wallet_internal_transfers_recipient_created_index" ON "wallet_internal_transfers" USING btree ("recipient_user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_transactions_reference_unique" ON "walletTransactions" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_transactions_idempotency_unique" ON "walletTransactions" USING btree ("idempotencyKey");--> statement-breakpoint
CREATE INDEX "wallet_transactions_user_created_index" ON "walletTransactions" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_user_id_unique" ON "wallets" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "withdrawal_audit_withdrawal_created_index" ON "withdrawalAuditLogs" USING btree ("withdrawalId","createdAt");--> statement-breakpoint
CREATE INDEX "withdrawal_audit_actor_created_index" ON "withdrawalAuditLogs" USING btree ("actorUserId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawal_provider_events_fingerprint_unique" ON "withdrawalProviderEvents" USING btree ("eventFingerprint");--> statement-breakpoint
CREATE INDEX "withdrawal_provider_events_reference_index" ON "withdrawalProviderEvents" USING btree ("providerReference","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawal_recipients_code_unique" ON "withdrawalRecipients" USING btree ("paystackRecipientCode");--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawal_recipients_user_fingerprint_unique" ON "withdrawalRecipients" USING btree ("userId","accountFingerprint");--> statement-breakpoint
CREATE INDEX "withdrawal_recipients_user_status_index" ON "withdrawalRecipients" USING btree ("userId","status");--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawals_reference_unique" ON "withdrawals" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawals_idempotency_unique" ON "withdrawals" USING btree ("userId","idempotencyKey");--> statement-breakpoint
CREATE INDEX "withdrawals_user_created_index" ON "withdrawals" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "withdrawals_status_created_index" ON "withdrawals" USING btree ("status","createdAt");