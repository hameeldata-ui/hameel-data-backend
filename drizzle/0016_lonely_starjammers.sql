ALTER TABLE `service_charges` MODIFY COLUMN `type` enum('electricity','cable','airtime','waec','jamb','neco') NOT NULL;
--> statement-breakpoint
INSERT IGNORE INTO `service_charges` (`type`, `amount`) VALUES ('waec', 700), ('jamb', 500), ('neco', 300);
