CREATE TABLE `adminUsers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`role` enum('owner','operations','analyst') NOT NULL DEFAULT 'operations',
	`isActive` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `adminUsers_id` PRIMARY KEY(`id`),
	CONSTRAINT `admin_users_user_id_unique` UNIQUE(`userId`)
);
--> statement-breakpoint
CREATE TABLE `dataPlans` (
	`id` int AUTO_INCREMENT NOT NULL,
	`network` enum('MTN','Airtel','Glo','9mobile') NOT NULL,
	`providerBundleId` varchar(64),
	`name` varchar(160) NOT NULL,
	`dataSize` varchar(48) NOT NULL,
	`validity` varchar(80) NOT NULL,
	`sellingPriceKobo` int NOT NULL,
	`providerCostKobo` int NOT NULL,
	`isActive` boolean NOT NULL DEFAULT true,
	`sortOrder` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `dataPlans_id` PRIMARY KEY(`id`),
	CONSTRAINT `data_plans_provider_bundle_unique` UNIQUE(`providerBundleId`)
);
--> statement-breakpoint
CREATE TABLE `fulfillmentRecords` (
	`id` int AUTO_INCREMENT NOT NULL,
	`orderId` int NOT NULL,
	`mode` enum('mock','live') NOT NULL,
	`provider` varchar(64) NOT NULL,
	`providerReference` varchar(100),
	`idempotencyKey` varchar(100) NOT NULL,
	`status` enum('processing','succeeded','failed') NOT NULL DEFAULT 'processing',
	`attemptCount` int NOT NULL DEFAULT 1,
	`requestPayload` text,
	`responsePayload` text,
	`fulfilledAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `fulfillmentRecords_id` PRIMARY KEY(`id`),
	CONSTRAINT `fulfillment_records_order_unique` UNIQUE(`orderId`),
	CONSTRAINT `fulfillment_records_idempotency_unique` UNIQUE(`idempotencyKey`)
);
--> statement-breakpoint
CREATE TABLE `orders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`dataPlanId` int NOT NULL,
	`walletTransactionId` int,
	`reference` varchar(80) NOT NULL,
	`idempotencyKey` varchar(100) NOT NULL,
	`network` enum('MTN','Airtel','Glo','9mobile') NOT NULL,
	`planName` varchar(160) NOT NULL,
	`dataSize` varchar(48) NOT NULL,
	`validity` varchar(80) NOT NULL,
	`providerBundleId` varchar(64),
	`recipientPhoneNumber` varchar(16) NOT NULL,
	`sellingPriceKobo` int NOT NULL,
	`providerCostKobo` int NOT NULL,
	`profitKobo` int NOT NULL,
	`paymentMethod` enum('wallet','paystack') NOT NULL DEFAULT 'wallet',
	`paymentStatus` enum('pending','paid','failed','reversed') NOT NULL DEFAULT 'pending',
	`fulfillmentStatus` enum('pending','processing','fulfilled','failed') NOT NULL DEFAULT 'pending',
	`status` enum('pending_payment','paid','processing','fulfilled','failed','refunded') NOT NULL DEFAULT 'pending_payment',
	`paidAt` timestamp,
	`fulfilledAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `orders_id` PRIMARY KEY(`id`),
	CONSTRAINT `orders_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `orders_idempotency_unique` UNIQUE(`idempotencyKey`)
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`orderId` int,
	`walletTransactionId` int,
	`purpose` enum('wallet_topup','data_order') NOT NULL,
	`provider` enum('wallet','paystack') NOT NULL,
	`providerReference` varchar(100) NOT NULL,
	`idempotencyKey` varchar(100) NOT NULL,
	`amountKobo` int NOT NULL,
	`currency` varchar(3) NOT NULL DEFAULT 'NGN',
	`status` enum('initialized','verified','failed','reversed') NOT NULL DEFAULT 'initialized',
	`providerTransactionId` varchar(100),
	`verificationPayload` text,
	`verifiedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `payments_provider_reference_unique` UNIQUE(`providerReference`),
	CONSTRAINT `payments_idempotency_unique` UNIQUE(`idempotencyKey`)
);
--> statement-breakpoint
CREATE TABLE `profiles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`fullName` varchar(160),
	`phoneNumber` varchar(16),
	`email` varchar(320),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `profiles_id` PRIMARY KEY(`id`),
	CONSTRAINT `profiles_user_id_unique` UNIQUE(`userId`),
	CONSTRAINT `profiles_phone_number_unique` UNIQUE(`phoneNumber`)
);
--> statement-breakpoint
CREATE TABLE `walletTransactions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`walletId` int NOT NULL,
	`userId` int NOT NULL,
	`type` enum('topup','purchase','refund','adjustment') NOT NULL,
	`direction` enum('credit','debit') NOT NULL,
	`status` enum('pending','completed','failed','reversed') NOT NULL DEFAULT 'pending',
	`amountKobo` int NOT NULL,
	`balanceAfterKobo` int NOT NULL,
	`reference` varchar(80) NOT NULL,
	`idempotencyKey` varchar(100) NOT NULL,
	`narration` varchar(255) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `walletTransactions_id` PRIMARY KEY(`id`),
	CONSTRAINT `wallet_transactions_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `wallet_transactions_idempotency_unique` UNIQUE(`idempotencyKey`)
);
--> statement-breakpoint
CREATE TABLE `wallets` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`balanceKobo` int NOT NULL DEFAULT 0,
	`status` enum('active','frozen') NOT NULL DEFAULT 'active',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `wallets_id` PRIMARY KEY(`id`),
	CONSTRAINT `wallets_user_id_unique` UNIQUE(`userId`)
);
--> statement-breakpoint
ALTER TABLE `adminUsers` ADD CONSTRAINT `adminUsers_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fulfillmentRecords` ADD CONSTRAINT `fulfillmentRecords_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `orders` ADD CONSTRAINT `orders_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `orders` ADD CONSTRAINT `orders_dataPlanId_dataPlans_id_fk` FOREIGN KEY (`dataPlanId`) REFERENCES `dataPlans`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_walletTransactionId_walletTransactions_id_fk` FOREIGN KEY (`walletTransactionId`) REFERENCES `walletTransactions`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `profiles` ADD CONSTRAINT `profiles_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `walletTransactions` ADD CONSTRAINT `walletTransactions_walletId_wallets_id_fk` FOREIGN KEY (`walletId`) REFERENCES `wallets`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `walletTransactions` ADD CONSTRAINT `walletTransactions_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wallets` ADD CONSTRAINT `wallets_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `data_plans_network_active_index` ON `dataPlans` (`network`,`isActive`);--> statement-breakpoint
CREATE INDEX `fulfillment_records_status_index` ON `fulfillmentRecords` (`status`);--> statement-breakpoint
CREATE INDEX `orders_user_created_index` ON `orders` (`userId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `orders_status_created_index` ON `orders` (`status`,`createdAt`);--> statement-breakpoint
CREATE INDEX `payments_user_created_index` ON `payments` (`userId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `wallet_transactions_user_created_index` ON `walletTransactions` (`userId`,`createdAt`);
