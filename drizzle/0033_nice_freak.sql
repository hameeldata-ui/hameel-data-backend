CREATE TABLE `monnifyWebhookEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`eventFingerprint` varchar(64) NOT NULL,
	`eventType` varchar(64) NOT NULL,
	`providerReference` varchar(100),
	`payload` text,
	`processed` boolean NOT NULL DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`claimedAt` timestamp,
	`processedAt` timestamp,
	CONSTRAINT `monnifyWebhookEvents_id` PRIMARY KEY(`id`),
	CONSTRAINT `monnify_webhook_events_fingerprint_unique` UNIQUE(`eventFingerprint`)
);
--> statement-breakpoint
CREATE INDEX `monnify_webhook_events_reference_index` ON `monnifyWebhookEvents` (`providerReference`,`createdAt`);