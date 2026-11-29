CREATE TABLE `toppa_balance_settings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`threshold_naira` int NOT NULL DEFAULT 2000,
	`alert_phone_number` varchar(24),
	`sms_enabled` boolean NOT NULL DEFAULT false,
	`last_balance_kobo` int,
	`last_checked_at` timestamp,
	`last_sms_preview` text,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `toppa_balance_settings_id` PRIMARY KEY(`id`)
);
