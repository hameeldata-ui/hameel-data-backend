ALTER TABLE `dataPlans` MODIFY COLUMN `network` enum('MTN','Airtel','Glo','9mobile','Telecel','AirtelTigo') NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` MODIFY COLUMN `network` enum('MTN','Airtel','Glo','9mobile','Telecel','AirtelTigo') NOT NULL;--> statement-breakpoint
ALTER TABLE `dataPlans` ADD `country` varchar(2) DEFAULT 'NG' NOT NULL;--> statement-breakpoint
ALTER TABLE `dataPlans` ADD `provider` varchar(64) DEFAULT 'cheapdatahub' NOT NULL;--> statement-breakpoint
ALTER TABLE `dataPlans` ADD `currency` varchar(3) DEFAULT 'NGN' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `country` varchar(2) DEFAULT 'NG' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `provider` varchar(64) DEFAULT 'cheapdatahub' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `currency` varchar(3) DEFAULT 'NGN' NOT NULL;