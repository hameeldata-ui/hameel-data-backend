CREATE TABLE `provider_locks` (
	`provider` varchar(64) NOT NULL,
	`lock_token` varchar(100),
	`locked_until` timestamp,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `provider_locks_provider` PRIMARY KEY(`provider`)
);
--> statement-breakpoint
CREATE TABLE `provider_queue_settings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`provider` varchar(64) NOT NULL,
	`concurrency` int NOT NULL DEFAULT 1,
	`rpm_limit` int,
	`enabled` boolean NOT NULL DEFAULT true,
	`updated_by_user_id` int,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `provider_queue_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `provider_queue_settings_provider_unique` UNIQUE(`provider`)
);
--> statement-breakpoint
CREATE TABLE `purchase_queue_jobs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`provider` varchar(64) NOT NULL,
	`order_id` int NOT NULL,
	`order_reference` varchar(80) NOT NULL,
	`idempotency_key` varchar(160) NOT NULL,
	`status` enum('queued','processing','unknown','completed','failed') NOT NULL DEFAULT 'queued',
	`attempt_count` int NOT NULL DEFAULT 0,
	`next_attempt_at` timestamp NOT NULL DEFAULT (now()),
	`locked_by` varchar(100),
	`locked_at` timestamp,
	`last_http_status` int,
	`provider_reference` varchar(100),
	`last_error` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `purchase_queue_jobs_id` PRIMARY KEY(`id`),
	CONSTRAINT `purchase_queue_jobs_order_unique` UNIQUE(`order_id`),
	CONSTRAINT `purchase_queue_jobs_idempotency_unique` UNIQUE(`idempotency_key`)
);
--> statement-breakpoint
ALTER TABLE `provider_queue_settings` ADD CONSTRAINT `provider_queue_settings_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_queue_jobs` ADD CONSTRAINT `purchase_queue_jobs_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `purchase_queue_jobs_provider_status_next_index` ON `purchase_queue_jobs` (`provider`,`status`,`next_attempt_at`);