CREATE TABLE `pricing_proposals` (
	`id` int AUTO_INCREMENT NOT NULL,
	`productType` varchar(32) NOT NULL,
	`productKey` varchar(160) NOT NULL,
	`displayName` varchar(200) NOT NULL,
	`currency` varchar(3) NOT NULL,
	`providerCostKobo` int,
	`providerCostVerified` boolean NOT NULL DEFAULT false,
	`profitRateBps` int,
	`minimumProfitKobo` int,
	`targetProfitKobo` int,
	`paystackFeeKobo` int,
	`walletSellingPriceKobo` int,
	`paystackSellingPriceKobo` int,
	`walletExpectedNetProfitKobo` int,
	`paystackExpectedNetProfitKobo` int,
	`status` enum('pending_review','approved','rejected','unavailable') NOT NULL DEFAULT 'pending_review',
	`unavailableReason` text,
	`sourceMetadata` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `pricing_proposals_id` PRIMARY KEY(`id`),
	CONSTRAINT `pricing_proposals_product_key_unique` UNIQUE(`productKey`)
);
--> statement-breakpoint
ALTER TABLE `api_providers` ADD `lastBalanceKobo` int;--> statement-breakpoint
ALTER TABLE `api_providers` ADD `lastBalanceCheckedAt` timestamp;--> statement-breakpoint
CREATE INDEX `pricing_proposals_status_index` ON `pricing_proposals` (`status`);