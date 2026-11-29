CREATE TABLE `tiktokOrders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`reference` varchar(40) NOT NULL,
	`idempotencyKey` varchar(160) NOT NULL,
	`service` varchar(32) NOT NULL,
	`target` varchar(500) NOT NULL,
	`priceKobo` int NOT NULL,
	`status` enum('pending','completed','cancelled') NOT NULL DEFAULT 'pending',
	`adminNotes` text,
	`completedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `tiktokOrders_id` PRIMARY KEY(`id`),
	CONSTRAINT `tiktok_orders_reference_unique` UNIQUE(`reference`),
	CONSTRAINT `tiktok_orders_idempotency_unique` UNIQUE(`idempotencyKey`)
);
--> statement-breakpoint
CREATE TABLE `tiktokSettings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`service` varchar(32) NOT NULL,
	`priceKobo` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `tiktokSettings_id` PRIMARY KEY(`id`),
	CONSTRAINT `tiktok_settings_service_unique` UNIQUE(`service`)
);
--> statement-breakpoint
ALTER TABLE `tiktokOrders` ADD CONSTRAINT `tiktokOrders_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `tiktok_orders_user_created_index` ON `tiktokOrders` (`userId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `tiktok_orders_status_created_index` ON `tiktokOrders` (`status`,`createdAt`);