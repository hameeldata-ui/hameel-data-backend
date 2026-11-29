CREATE TABLE `planPriceAuditLogs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`planId` int NOT NULL,
	`actorUserId` int NOT NULL,
	`previousSellingPriceKobo` int NOT NULL,
	`newSellingPriceKobo` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `planPriceAuditLogs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `planPriceAuditLogs` ADD CONSTRAINT `planPriceAuditLogs_planId_dataPlans_id_fk` FOREIGN KEY (`planId`) REFERENCES `dataPlans`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `planPriceAuditLogs` ADD CONSTRAINT `planPriceAuditLogs_actorUserId_users_id_fk` FOREIGN KEY (`actorUserId`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `plan_price_audit_plan_created_index` ON `planPriceAuditLogs` (`planId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `plan_price_audit_actor_created_index` ON `planPriceAuditLogs` (`actorUserId`,`createdAt`);