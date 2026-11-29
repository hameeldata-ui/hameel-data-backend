ALTER TABLE `orders` MODIFY COLUMN `paymentMethod` enum('wallet','paystack','monnify') NOT NULL DEFAULT 'wallet';
