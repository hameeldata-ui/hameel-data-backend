CREATE TABLE `refund_review_logs` (
	`id` varchar(180) NOT NULL,
	`order_id` int,
	`bill_order_id` int,
	`order_type` enum('data','bill') NOT NULL,
	`order_reference` varchar(80) NOT NULL,
	`payment_method` enum('paystack') NOT NULL,
	`failure_reason` text NOT NULL,
	`provider_reference` varchar(100),
	`amount_kobo` int NOT NULL,
	`status` enum('pending_review','approved_for_manual_refund','rejected','resolved_manually') NOT NULL DEFAULT 'pending_review',
	`admin_notes` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	`created_by_system` boolean NOT NULL DEFAULT true,
	CONSTRAINT `refund_review_logs_id` PRIMARY KEY(`id`),
	CONSTRAINT `refund_review_logs_order_reference_unique` UNIQUE(`order_reference`)
);
--> statement-breakpoint
ALTER TABLE `refund_review_logs` ADD CONSTRAINT `refund_review_logs_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refund_review_logs` ADD CONSTRAINT `refund_review_logs_bill_order_id_bill_orders_id_fk` FOREIGN KEY (`bill_order_id`) REFERENCES `bill_orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `refund_review_logs_status_created_index` ON `refund_review_logs` (`status`,`created_at`);