CREATE TABLE `fulfillmentProviderEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`eventId` varchar(160) NOT NULL,
	`provider` varchar(64) NOT NULL,
	`orderReference` varchar(80) NOT NULL,
	`providerReference` varchar(100),
	`outcome` enum('accepted','confirmed','failed','unknown') NOT NULL,
	`payload` text NOT NULL,
	`processedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `fulfillmentProviderEvents_id` PRIMARY KEY(`id`),
	CONSTRAINT `fulfillment_provider_events_event_unique` UNIQUE(`eventId`)
);
--> statement-breakpoint
CREATE INDEX `fulfillment_provider_events_order_index` ON `fulfillmentProviderEvents` (`orderReference`);