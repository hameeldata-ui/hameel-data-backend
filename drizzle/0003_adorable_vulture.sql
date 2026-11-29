CREATE TABLE `withdrawalAuditLogs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`withdrawalId` int NOT NULL,
	`actorUserId` int,
	`action` varchar(64) NOT NULL,
	`fromStatus` varchar(32),
	`toStatus` varchar(32),
	`details` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `withdrawalAuditLogs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `withdrawalProviderEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`withdrawalId` int,
	`providerReference` varchar(100) NOT NULL,
	`eventType` varchar(64) NOT NULL,
	`eventFingerprint` varchar(64) NOT NULL,
	`payload` text,
	`processed` boolean NOT NULL DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`processedAt` timestamp,
	CONSTRAINT `withdrawalProviderEvents_id` PRIMARY KEY(`id`),
	CONSTRAINT `withdrawal_provider_events_fingerprint_unique` UNIQUE(`eventFingerprint`)
);
--> statement-breakpoint
CREATE TABLE `withdrawalRecipients` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`bankCode` varchar(16) NOT NULL,
	`bankName` varchar(160) NOT NULL,
	`accountName` varchar(160) NOT NULL,
	`accountNumberLast4` varchar(4) NOT NULL,
	`accountFingerprint` varchar(64) NOT NULL,
	`paystackRecipientCode` varchar(100) NOT NULL,
	`status` enum('verified','revoked') NOT NULL DEFAULT 'verified',
	`verifiedAt` timestamp NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `withdrawalRecipients_id` PRIMARY KEY(`id`),
	CONSTRAINT `withdrawal_recipients_code_unique` UNIQUE(`paystackRecipientCode`),
	CONSTRAINT `withdrawal_recipients_user_fingerprint_unique` UNIQUE(`userId`,`accountFingerprint`)
);
--> statement-breakpoint
CREATE TABLE `withdrawals` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`recipientId` int NOT NULL,
	`reference` varchar(50) NOT NULL,
	`idempotencyKey` varchar(100) NOT NULL,
	`amountKobo` int NOT NULL,
	`feeKobo` int NOT NULL,
	`totalDebitKobo` int NOT NULL,
	`status` enum('pending','processing','paid','failed','reversed') NOT NULL DEFAULT 'pending',
	`providerStatus` varchar(32),
	`providerTransferId` varchar(100),
	`providerTransferCode` varchar(100),
	`debitWalletTransactionId` int,
	`restoreWalletTransactionId` int,
	`approvedByUserId` int,
	`approvedAt` timestamp,
	`paidAt` timestamp,
	`failedAt` timestamp,
	`reversedAt` timestamp,
	`failureReason` varchar(255),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `withdrawals_id` PRIMARY KEY(`id`),
	CONSTRAINT `withdrawals_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `withdrawals_idempotency_unique` UNIQUE(`userId`,`idempotencyKey`)
);
--> statement-breakpoint
ALTER TABLE `withdrawalAuditLogs` ADD CONSTRAINT `withdrawalAuditLogs_withdrawalId_withdrawals_id_fk` FOREIGN KEY (`withdrawalId`) REFERENCES `withdrawals`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `withdrawalAuditLogs` ADD CONSTRAINT `withdrawalAuditLogs_actorUserId_users_id_fk` FOREIGN KEY (`actorUserId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `withdrawalProviderEvents` ADD CONSTRAINT `withdrawalProviderEvents_withdrawalId_withdrawals_id_fk` FOREIGN KEY (`withdrawalId`) REFERENCES `withdrawals`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `withdrawalRecipients` ADD CONSTRAINT `withdrawalRecipients_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `withdrawals` ADD CONSTRAINT `withdrawals_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `withdrawals` ADD CONSTRAINT `withdrawals_recipientId_withdrawalRecipients_id_fk` FOREIGN KEY (`recipientId`) REFERENCES `withdrawalRecipients`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `withdrawals` ADD CONSTRAINT `withdrawals_debitWalletTransactionId_walletTransactions_id_fk` FOREIGN KEY (`debitWalletTransactionId`) REFERENCES `walletTransactions`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `withdrawals` ADD CONSTRAINT `withdrawals_restoreWalletTransactionId_walletTransactions_id_fk` FOREIGN KEY (`restoreWalletTransactionId`) REFERENCES `walletTransactions`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `withdrawals` ADD CONSTRAINT `withdrawals_approvedByUserId_users_id_fk` FOREIGN KEY (`approvedByUserId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `withdrawal_audit_withdrawal_created_index` ON `withdrawalAuditLogs` (`withdrawalId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `withdrawal_audit_actor_created_index` ON `withdrawalAuditLogs` (`actorUserId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `withdrawal_provider_events_reference_index` ON `withdrawalProviderEvents` (`providerReference`,`createdAt`);--> statement-breakpoint
CREATE INDEX `withdrawal_recipients_user_status_index` ON `withdrawalRecipients` (`userId`,`status`);--> statement-breakpoint
CREATE INDEX `withdrawals_user_created_index` ON `withdrawals` (`userId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `withdrawals_status_created_index` ON `withdrawals` (`status`,`createdAt`);