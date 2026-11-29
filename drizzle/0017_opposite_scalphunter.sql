CREATE TABLE `bill_orders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`reference` varchar(80) NOT NULL,
	`idempotencyKey` varchar(100) NOT NULL,
	`service` enum('airtime','electricity','cable','waec','jamb','neco') NOT NULL,
	`network` varchar(32),
	`provider` varchar(64) NOT NULL DEFAULT 'toppa',
	`recipientPhoneNumber` varchar(16) NOT NULL,
	`accountReference` varchar(32),
	`billAmountKobo` int NOT NULL,
	`serviceChargeKobo` int NOT NULL,
	`totalAmountKobo` int NOT NULL,
	`currency` varchar(3) NOT NULL DEFAULT 'NGN',
	`paymentStatus` enum('pending','paid','failed','reversed') NOT NULL DEFAULT 'pending',
	`fulfillmentStatus` enum('pending','processing','accepted','fulfilled','failed','unsupported') NOT NULL DEFAULT 'pending',
	`providerReference` varchar(100),
	`providerResponse` text,
	`failureReason` varchar(255),
	`paidAt` timestamp,
	`fulfilledAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `bill_orders_id` PRIMARY KEY(`id`),
	CONSTRAINT `bill_orders_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `bill_orders_idempotency_unique` UNIQUE(`idempotencyKey`)
);
--> statement-breakpoint
ALTER TABLE `payments` MODIFY COLUMN `purpose` enum('wallet_topup','data_order','bill_order') NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `billOrderId` int;--> statement-breakpoint
ALTER TABLE `bill_orders` ADD CONSTRAINT `bill_orders_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `bill_orders_user_created_index` ON `bill_orders` (`userId`,`createdAt`);--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_billOrderId_bill_orders_id_fk` FOREIGN KEY (`billOrderId`) REFERENCES `bill_orders`(`id`) ON DELETE restrict ON UPDATE no action;