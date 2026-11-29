CREATE TABLE `settlementTransactions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`settlementWalletId` int NOT NULL,
	`type` enum('credit','debit') NOT NULL,
	`direction` enum('credit','debit') NOT NULL,
	`status` enum('pending','completed','failed','reversed') NOT NULL DEFAULT 'pending',
	`amountKobo` int NOT NULL,
	`balanceAfterKobo` int NOT NULL,
	`reference` varchar(100) NOT NULL,
	`idempotencyKey` varchar(160) NOT NULL,
	`narration` varchar(255) NOT NULL,
	`relatedPaymentId` int,
	`relatedOrderId` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `settlementTransactions_id` PRIMARY KEY(`id`),
	CONSTRAINT `settlement_transactions_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `settlement_transactions_idempotency_unique` UNIQUE(`idempotencyKey`)
);
--> statement-breakpoint
CREATE TABLE `settlementWallets` (
	`id` int AUTO_INCREMENT NOT NULL,
	`balanceKobo` int NOT NULL DEFAULT 0,
	`status` enum('active','frozen') NOT NULL DEFAULT 'active',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `settlementWallets_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `settlementWithdrawals` (
	`id` int AUTO_INCREMENT NOT NULL,
	`requestedByUserId` int NOT NULL,
	`approvedByUserId` int,
	`reference` varchar(100) NOT NULL,
	`idempotencyKey` varchar(160) NOT NULL,
	`amountKobo` int NOT NULL,
	`status` enum('pending','paid','failed','reversed') NOT NULL DEFAULT 'pending',
	`settlementTransactionId` int,
	`approvedAt` timestamp,
	`completedAt` timestamp,
	`failureReason` varchar(255),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `settlementWithdrawals_id` PRIMARY KEY(`id`),
	CONSTRAINT `settlement_withdrawals_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `settlement_withdrawals_idempotency_unique` UNIQUE(`idempotencyKey`)
);
--> statement-breakpoint
ALTER TABLE `settlementTransactions` ADD CONSTRAINT `settle_tx_wallet_fk` FOREIGN KEY (`settlementWalletId`) REFERENCES `settlementWallets`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settlementTransactions` ADD CONSTRAINT `settle_tx_payment_fk` FOREIGN KEY (`relatedPaymentId`) REFERENCES `payments`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settlementTransactions` ADD CONSTRAINT `settle_tx_order_fk` FOREIGN KEY (`relatedOrderId`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settlementWithdrawals` ADD CONSTRAINT `settle_wd_requester_fk` FOREIGN KEY (`requestedByUserId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settlementWithdrawals` ADD CONSTRAINT `settle_wd_approver_fk` FOREIGN KEY (`approvedByUserId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settlementWithdrawals` ADD CONSTRAINT `settle_wd_tx_fk` FOREIGN KEY (`settlementTransactionId`) REFERENCES `settlementTransactions`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `settlement_transactions_wallet_created_index` ON `settlementTransactions` (`settlementWalletId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `settlement_withdrawals_status_created_index` ON `settlementWithdrawals` (`status`,`createdAt`);