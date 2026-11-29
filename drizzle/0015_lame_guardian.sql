CREATE TABLE `service_charge_audit_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`service_charge_id` int NOT NULL,
	`actor_user_id` int NOT NULL,
	`previous_amount` int NOT NULL,
	`new_amount` int NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `service_charge_audit_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `service_charges` (
	`id` int AUTO_INCREMENT NOT NULL,
	`type` enum('electricity','cable','airtime') NOT NULL,
	`amount` int NOT NULL,
	`updated_by` int,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `service_charges_id` PRIMARY KEY(`id`),
	CONSTRAINT `service_charges_type_unique` UNIQUE(`type`)
);
--> statement-breakpoint
ALTER TABLE `service_charge_audit_logs` ADD CONSTRAINT `sc_audit_charge_fk` FOREIGN KEY (`service_charge_id`) REFERENCES `service_charges`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `service_charge_audit_logs` ADD CONSTRAINT `sc_audit_actor_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `service_charges` ADD CONSTRAINT `sc_updated_by_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `service_charge_audit_charge_created_index` ON `service_charge_audit_logs` (`service_charge_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `service_charge_audit_actor_created_index` ON `service_charge_audit_logs` (`actor_user_id`,`created_at`);
