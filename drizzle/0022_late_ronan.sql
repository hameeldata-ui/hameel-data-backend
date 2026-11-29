ALTER TABLE `users` ADD `phoneVerified` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `passwordResetOtp` varchar(6);--> statement-breakpoint
ALTER TABLE `users` ADD `passwordResetOtpExpiry` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `passwordResetOtpAttempts` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `passwordResetToken` varchar(64);--> statement-breakpoint
ALTER TABLE `users` ADD `passwordResetTokenExpiry` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `adminLoginOtp` varchar(6);--> statement-breakpoint
ALTER TABLE `users` ADD `adminLoginOtpExpiry` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `adminLoginOtpAttempts` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `adminRecoveryPhone` varchar(16);--> statement-breakpoint
ALTER TABLE `users` ADD `adminRecoveryPhoneVerified` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `adminRecoveryPhoneOtp` varchar(6);--> statement-breakpoint
ALTER TABLE `users` ADD `adminRecoveryPhoneOtpExpiry` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `adminRecoveryPhoneOtpAttempts` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `adminRecoveryToken` varchar(64);--> statement-breakpoint
ALTER TABLE `users` ADD `adminRecoveryTokenExpiry` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `phoneVerificationOtp` varchar(6);--> statement-breakpoint
ALTER TABLE `users` ADD `phoneVerificationOtpExpiry` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `phoneVerificationAttempts` int DEFAULT 0 NOT NULL;