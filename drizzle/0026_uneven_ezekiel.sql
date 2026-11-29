ALTER TABLE `reconciliation_runs` ADD `outcome` enum('clean','partial','failed','no_action') DEFAULT 'no_action' NOT NULL;--> statement-breakpoint
ALTER TABLE `reconciliation_runs` ADD `started_at` timestamp DEFAULT (now()) NOT NULL;--> statement-breakpoint
ALTER TABLE `reconciliation_runs` ADD `completed_at` timestamp;--> statement-breakpoint
ALTER TABLE `reconciliation_runs` ADD `resolved_count` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `reconciliation_runs` ADD `pending_count` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `reconciliation_runs` ADD `failed_attempt_count` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `reconciliation_runs` ADD `skipped_reasons` text;