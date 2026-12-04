-- CreateTable
CREATE TABLE `sandwich_recipes` (
    `id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `description` VARCHAR(1000) NULL,
    `target_margin_percent` DECIMAL(5, 2) NOT NULL,
    `extra_cost` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `suggested_price` DECIMAL(14, 2) NOT NULL,
    `final_price` DECIMAL(14, 2) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sandwich_recipes_product_id_key`(`product_id`),
    INDEX `sandwich_recipes_is_active_name_idx`(`is_active`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sandwich_recipe_items` (
    `id` CHAR(36) NOT NULL,
    `recipe_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `layer_label` VARCHAR(32) NOT NULL DEFAULT 'extra',
    `is_optional` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `sandwich_recipe_items_ingredient_id_idx`(`ingredient_id`),
    UNIQUE INDEX `sandwich_recipe_items_recipe_id_ingredient_id_key`(`recipe_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sandwich_productions` (
    `id` CHAR(36) NOT NULL,
    `recipe_id` CHAR(36) NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `unit_cost` DECIMAL(14, 4) NOT NULL,
    `total_cost` DECIMAL(14, 2) NOT NULL,
    `notes` VARCHAR(255) NULL,
    `expires_at` DATETIME(3) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sandwich_productions_recipe_id_created_at_idx`(`recipe_id`, `created_at`),
    INDEX `sandwich_productions_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sandwich_production_items` (
    `id` CHAR(36) NOT NULL,
    `production_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `quantity_used` DECIMAL(14, 4) NOT NULL,
    `unit_cost` DECIMAL(14, 4) NOT NULL,
    `line_cost` DECIMAL(14, 2) NOT NULL,

    INDEX `sandwich_production_items_production_id_idx`(`production_id`),
    INDEX `sandwich_production_items_ingredient_id_idx`(`ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sandwich_sale_snapshots` (
    `id` CHAR(36) NOT NULL,
    `recipe_id` CHAR(36) NULL,
    `recipe_name` VARCHAR(160) NOT NULL,
    `mode` VARCHAR(32) NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `unit_cost` DECIMAL(14, 4) NOT NULL,
    `sale_price` DECIMAL(14, 2) NOT NULL,
    `reference_type` VARCHAR(64) NULL,
    `reference_id` CHAR(36) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sandwich_sale_snapshots_recipe_id_created_at_idx`(`recipe_id`, `created_at`),
    INDEX `sandwich_sale_snapshots_reference_type_reference_id_idx`(`reference_type`, `reference_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sandwich_sale_snapshot_items` (
    `id` CHAR(36) NOT NULL,
    `snapshot_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NULL,
    `ingredient_name` VARCHAR(160) NOT NULL,
    `quantity_used` DECIMAL(14, 4) NOT NULL,
    `unit_cost` DECIMAL(14, 4) NOT NULL,
    `line_cost` DECIMAL(14, 2) NOT NULL,

    INDEX `sandwich_sale_snapshot_items_snapshot_id_idx`(`snapshot_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sandwich_recipes` ADD CONSTRAINT `sandwich_recipes_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `sandwich_recipe_items` ADD CONSTRAINT `sandwich_recipe_items_recipe_id_fkey` FOREIGN KEY (`recipe_id`) REFERENCES `sandwich_recipes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `sandwich_recipe_items` ADD CONSTRAINT `sandwich_recipe_items_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `sandwich_productions` ADD CONSTRAINT `sandwich_productions_recipe_id_fkey` FOREIGN KEY (`recipe_id`) REFERENCES `sandwich_recipes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `sandwich_production_items` ADD CONSTRAINT `sandwich_production_items_production_id_fkey` FOREIGN KEY (`production_id`) REFERENCES `sandwich_productions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `sandwich_production_items` ADD CONSTRAINT `sandwich_production_items_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `sandwich_sale_snapshots` ADD CONSTRAINT `sandwich_sale_snapshots_recipe_id_fkey` FOREIGN KEY (`recipe_id`) REFERENCES `sandwich_recipes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `sandwich_sale_snapshot_items` ADD CONSTRAINT `sandwich_sale_snapshot_items_snapshot_id_fkey` FOREIGN KEY (`snapshot_id`) REFERENCES `sandwich_sale_snapshots`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `sandwich_sale_snapshot_items` ADD CONSTRAINT `sandwich_sale_snapshot_items_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `products`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
