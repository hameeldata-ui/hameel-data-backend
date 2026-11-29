CREATE TABLE `browsing_access_windows` (
	`id` int AUTO_INCREMENT NOT NULL,
	`scope` varchar(64) NOT NULL,
	`activated_at` timestamp NOT NULL,
	`expires_at` timestamp NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `browsing_access_windows_id` PRIMARY KEY(`id`),
	CONSTRAINT `browsing_access_windows_scope_unique` UNIQUE(`scope`)
);
