CREATE TABLE IF NOT EXISTS `wallet_balance_buckets` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`source` enum('monnify','user_transfer') NOT NULL,
	`balance_kobo` int NOT NULL DEFAULT 0,
	`status` enum('active','frozen') NOT NULL DEFAULT 'active',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `wallet_balance_buckets_id` PRIMARY KEY(`id`),
	CONSTRAINT `wallet_balance_buckets_user_source_unique` UNIQUE(`user_id`,`source`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `wallet_bucket_transactions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`bucket_id` int NOT NULL,
	`user_id` int NOT NULL,
	`source` enum('monnify','user_transfer') NOT NULL,
	`type` enum('funding','transfer_in','transfer_out','purchase','refund','adjustment') NOT NULL,
	`direction` enum('credit','debit') NOT NULL,
	`status` enum('pending','completed','failed','reversed') NOT NULL DEFAULT 'completed',
	`amount_kobo` int NOT NULL,
	`balance_after_kobo` int NOT NULL,
	`reference` varchar(100) NOT NULL,
	`idempotency_key` varchar(160) NOT NULL,
	`narration` varchar(255) NOT NULL,
	`related_user_id` int,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `wallet_bucket_transactions_id` PRIMARY KEY(`id`),
	CONSTRAINT `wallet_bucket_transactions_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `wallet_bucket_transactions_idempotency_unique` UNIQUE(`idempotency_key`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `wallet_internal_transfers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sender_user_id` int NOT NULL,
	`recipient_user_id` int NOT NULL,
	`reference` varchar(100) NOT NULL,
	`idempotency_key` varchar(160) NOT NULL,
	`amount_kobo` int NOT NULL,
	`status` enum('pending','completed','failed','reversed') NOT NULL DEFAULT 'pending',
	`sender_transaction_id` int,
	`recipient_transaction_id` int,
	`failure_reason` varchar(255),
	`completed_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `wallet_internal_transfers_id` PRIMARY KEY(`id`),
	CONSTRAINT `wallet_internal_transfers_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `wallet_internal_transfers_idempotency_unique` UNIQUE(`idempotency_key`)
);
--> statement-breakpoint
ALTER TABLE `wallet_balance_buckets` ADD CONSTRAINT `wbb_user_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallet_bucket_transactions` ADD CONSTRAINT `wbt_bucket_fk` FOREIGN KEY (`bucket_id`) REFERENCES `wallet_balance_buckets`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallet_bucket_transactions` ADD CONSTRAINT `wbt_user_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallet_bucket_transactions` ADD CONSTRAINT `wbt_related_user_fk` FOREIGN KEY (`related_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallet_internal_transfers` ADD CONSTRAINT `wit_sender_user_fk` FOREIGN KEY (`sender_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallet_internal_transfers` ADD CONSTRAINT `wit_recipient_user_fk` FOREIGN KEY (`recipient_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallet_internal_transfers` ADD CONSTRAINT `wit_sender_tx_fk` FOREIGN KEY (`sender_transaction_id`) REFERENCES `wallet_bucket_transactions`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallet_internal_transfers` ADD CONSTRAINT `wit_recipient_tx_fk` FOREIGN KEY (`recipient_transaction_id`) REFERENCES `wallet_bucket_transactions`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `wallet_balance_buckets_user_index` ON `wallet_balance_buckets` (`user_id`);--> statement-breakpoint
CREATE INDEX `wallet_bucket_transactions_user_created_index` ON `wallet_bucket_transactions` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `wallet_bucket_transactions_bucket_created_index` ON `wallet_bucket_transactions` (`bucket_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `wallet_internal_transfers_sender_created_index` ON `wallet_internal_transfers` (`sender_user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `wallet_internal_transfers_recipient_created_index` ON `wallet_internal_transfers` (`recipient_user_id`,`created_at`);
