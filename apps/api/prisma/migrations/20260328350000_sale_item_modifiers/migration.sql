-- Extras / personalizaciones por línea de venta (sándwich de esa venta).
CREATE TABLE `sale_item_modifiers` (
    `id` CHAR(36) NOT NULL,
    `sale_item_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(16) NOT NULL,
    `ingredient_id` CHAR(36) NULL,
    `ingredient_name` VARCHAR(160) NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `unit_label` VARCHAR(48) NOT NULL,
    `unit_price` DECIMAL(14, 2) NOT NULL,
    `line_total` DECIMAL(14, 2) NOT NULL,
    `unit_cost` DECIMAL(14, 4) NOT NULL,
    `line_cost` DECIMAL(14, 2) NOT NULL,
    `notes` VARCHAR(255) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE INDEX `sale_item_modifiers_sale_item_id_idx` ON `sale_item_modifiers`(`sale_item_id`);
CREATE INDEX `sale_item_modifiers_ingredient_id_idx` ON `sale_item_modifiers`(`ingredient_id`);

ALTER TABLE `sale_item_modifiers`
  ADD CONSTRAINT `sale_item_modifiers_sale_item_id_fkey`
  FOREIGN KEY (`sale_item_id`) REFERENCES `sale_items`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `sale_item_modifiers`
  ADD CONSTRAINT `sale_item_modifiers_ingredient_id_fkey`
  FOREIGN KEY (`ingredient_id`) REFERENCES `products`(`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Origen del consumo en snapshot de sándwich.
ALTER TABLE `sandwich_sale_snapshot_items`
  ADD COLUMN `source` VARCHAR(16) NOT NULL DEFAULT 'RECIPE';
