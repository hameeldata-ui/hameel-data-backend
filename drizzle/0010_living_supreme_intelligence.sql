ALTER TABLE `notifications` ADD `archivedAt` timestamp;--> statement-breakpoint
CREATE INDEX `notifications_user_archived_index` ON `notifications` (`userId`,`archivedAt`);