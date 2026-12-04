-- Quitar presentaciones del sistema
ALTER TABLE `sale_items` DROP FOREIGN KEY `sale_items_presentation_id_fkey`;
ALTER TABLE `sale_items` DROP COLUMN `presentation_id`;
DROP TABLE `product_presentations`;
