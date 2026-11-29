CREATE TABLE `api_provider_health_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`providerId` int NOT NULL,
	`status` enum('healthy','degraded','offline') NOT NULL,
	`httpStatus` int,
	`responseMs` int,
	`errorMessage` text,
	`checkedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `api_provider_health_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `api_providers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`slug` varchar(64) NOT NULL,
	`displayName` varchar(120) NOT NULL,
	`baseUrl` varchar(255) NOT NULL,
	`credentialSecretName` varchar(120) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT false,
	`isPrimary` boolean NOT NULL DEFAULT false,
	`healthStatus` enum('unknown','healthy','degraded','offline') NOT NULL DEFAULT 'unknown',
	`lastCheckedAt` timestamp,
	`lastError` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `api_providers_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_providers_slug_unique` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `api_service_mappings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`providerId` int NOT NULL,
	`service` varchar(64) NOT NULL,
	`providerEndpoint` varchar(160) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `api_service_mappings_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_service_mappings_provider_service_unique` UNIQUE(`providerId`,`service`)
);
--> statement-breakpoint
ALTER TABLE `api_provider_health_events` ADD CONSTRAINT `api_provider_health_events_providerId_api_providers_id_fk` FOREIGN KEY (`providerId`) REFERENCES `api_providers`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `api_service_mappings` ADD CONSTRAINT `api_service_mappings_providerId_api_providers_id_fk` FOREIGN KEY (`providerId`) REFERENCES `api_providers`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `api_provider_health_events_provider_checked_index` ON `api_provider_health_events` (`providerId`,`checkedAt`);--> statement-breakpoint
CREATE INDEX `api_providers_enabled_index` ON `api_providers` (`enabled`);--> statement-breakpoint
CREATE INDEX `api_service_mappings_service_index` ON `api_service_mappings` (`service`);