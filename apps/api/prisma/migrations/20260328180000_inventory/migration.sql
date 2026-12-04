-- CreateTable
CREATE TABLE `inventory_balances` (
    `id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `avg_unit_cost` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `inventory_balances_product_id_key`(`product_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inventory_movements` (
    `id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `type` VARCHAR(32) NOT NULL,
    `quantity_change` DECIMAL(14, 4) NOT NULL,
    `unit_cost` DECIMAL(14, 4) NOT NULL,
    `balance_after` DECIMAL(14, 4) NOT NULL,
    `avg_cost_after` DECIMAL(14, 4) NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `reference_type` VARCHAR(64) NULL,
    `reference_id` CHAR(36) NULL,
    `expires_at` DATETIME(3) NULL,
    `allow_negative` BOOLEAN NOT NULL DEFAULT false,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `inventory_movements_product_id_created_at_idx`(`product_id`, `created_at`),
    INDEX `inventory_movements_type_created_at_idx`(`type`, `created_at`),
    INDEX `inventory_movements_reference_type_reference_id_idx`(`reference_type`, `reference_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inventory_lots` (
    `id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `movement_id` CHAR(36) NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `remaining` DECIMAL(14, 4) NOT NULL,
    `expires_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `inventory_lots_product_id_expires_at_idx`(`product_id`, `expires_at`),
    INDEX `inventory_lots_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `inventory_balances` ADD CONSTRAINT `inventory_balances_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `inventory_movements` ADD CONSTRAINT `inventory_movements_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `inventory_lots` ADD CONSTRAINT `inventory_lots_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `inventory_lots` ADD CONSTRAINT `inventory_lots_movement_id_fkey` FOREIGN KEY (`movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill balances for existing products
INSERT INTO `inventory_balances` (`id`, `product_id`, `quantity`, `avg_unit_cost`, `updated_at`, `created_at`)
SELECT UUID(), p.`id`, 0, p.`cost_price`, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM `products` p
WHERE NOT EXISTS (
  SELECT 1 FROM `inventory_balances` b WHERE b.`product_id` = p.`id`
);
