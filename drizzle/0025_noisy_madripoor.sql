CREATE TABLE `api_service_mapping_audit_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`provider_id` int NOT NULL,
	`service` varchar(64) NOT NULL,
	`previous_endpoint` varchar(160),
	`new_endpoint` varchar(160) NOT NULL,
	`previous_enabled` boolean,
	`new_enabled` boolean NOT NULL,
	`actor_user_id` int NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `api_service_mapping_audit_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `reconciliation_runs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`task_uid` varchar(100),
	`status` enum('completed','failed') NOT NULL,
	`scanned_count` int NOT NULL DEFAULT 0,
	`eligible_count` int NOT NULL DEFAULT 0,
	`retried_count` int NOT NULL DEFAULT 0,
	`skipped_count` int NOT NULL DEFAULT 0,
	`error_count` int NOT NULL DEFAULT 0,
	`error_summary` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `reconciliation_runs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `reconciliation_schedules` (
	`id` int AUTO_INCREMENT NOT NULL,
	`task_uid` varchar(100),
	`cron_expression` varchar(64) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT true,
	`created_by_user_id` int NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `reconciliation_schedules_id` PRIMARY KEY(`id`),
	CONSTRAINT `reconciliation_schedules_task_uid_unique` UNIQUE(`task_uid`)
);
--> statement-breakpoint
ALTER TABLE `api_service_mapping_audit_logs` ADD CONSTRAINT `api_service_mapping_audit_logs_provider_id_api_providers_id_fk` FOREIGN KEY (`provider_id`) REFERENCES `api_providers`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `api_service_mapping_audit_logs` ADD CONSTRAINT `api_service_mapping_audit_logs_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reconciliation_schedules` ADD CONSTRAINT `reconciliation_schedules_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `api_mapping_audit_provider_service_index` ON `api_service_mapping_audit_logs` (`provider_id`,`service`,`created_at`);--> statement-breakpoint
CREATE INDEX `reconciliation_runs_created_index` ON `reconciliation_runs` (`created_at`);