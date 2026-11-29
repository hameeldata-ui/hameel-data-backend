ALTER TABLE `dataPlans` ADD `providerCostVerified` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `providerCostVerified` boolean DEFAULT false NOT NULL;