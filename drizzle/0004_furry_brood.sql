ALTER TABLE `fulfillmentRecords` MODIFY COLUMN `status` enum('processing','accepted','succeeded','failed') NOT NULL DEFAULT 'processing';--> statement-breakpoint
ALTER TABLE `fulfillmentRecords` ADD `actualProviderReference` varchar(100);--> statement-breakpoint
ALTER TABLE `fulfillmentRecords` ADD `providerHttpStatus` int;--> statement-breakpoint
ALTER TABLE `fulfillmentRecords` ADD `deliveryStatus` enum('unknown','accepted','confirmed','failed') DEFAULT 'unknown' NOT NULL;