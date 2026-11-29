ALTER TABLE `toppa_balance_settings` ADD `last_sms_attempt_at` timestamp;--> statement-breakpoint
ALTER TABLE `toppa_balance_settings` ADD `last_sms_sent_at` timestamp;--> statement-breakpoint
ALTER TABLE `toppa_balance_settings` ADD `last_sms_error` text;