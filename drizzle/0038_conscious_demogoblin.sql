CREATE TABLE `wallet_funding_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`method` enum('agent_transfer','receipt_upload') NOT NULL,
	`amount_kobo` int NOT NULL,
	`recipient_phone_number` varchar(16),
	`agent_user_id` int,
	`transfer_reference` varchar(120),
	`receipt_key` varchar(255),
	`receipt_url` varchar(500),
	`status` enum('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
	`reviewed_by_user_id` int,
	`reviewed_at` timestamp,
	`admin_notes` varchar(1000),
	`idempotency_key` varchar(160) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `wallet_funding_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `wallet_funding_requests_idempotency_unique` UNIQUE(`idempotency_key`)
);
--> statement-breakpoint
ALTER TABLE `wallet_funding_requests` ADD CONSTRAINT `wallet_funding_requests_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallet_funding_requests` ADD CONSTRAINT `wallet_funding_requests_agent_user_id_users_id_fk` FOREIGN KEY (`agent_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallet_funding_requests` ADD CONSTRAINT `wallet_funding_requests_reviewed_by_user_id_users_id_fk` FOREIGN KEY (`reviewed_by_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `wallet_funding_requests_user_created_index` ON `wallet_funding_requests` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `wallet_funding_requests_status_created_index` ON `wallet_funding_requests` (`status`,`created_at`);