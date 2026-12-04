-- Unificación Ventas + Pedidos: sales absorbe orders (la tabla orders NO se elimina aún).

-- 1) Nuevas columnas en sales
ALTER TABLE `sales`
  ADD COLUMN `sale_kind` VARCHAR(16) NOT NULL DEFAULT 'COUNTER',
  ADD COLUMN `channel` VARCHAR(16) NULL,
  ADD COLUMN `fulfillment_status` VARCHAR(16) NULL,
  ADD COLUMN `payment_status` VARCHAR(16) NOT NULL DEFAULT 'PAID',
  ADD COLUMN `phone` VARCHAR(40) NULL,
  ADD COLUMN `address` VARCHAR(255) NULL,
  ADD COLUMN `inventory_committed_at` DATETIME(3) NULL;

-- 2) cash_shift_id opcional (pedidos migrados / edge cases)
ALTER TABLE `sales` MODIFY `cash_shift_id` CHAR(36) NULL;

-- 3) Índices
CREATE INDEX `sales_sale_kind_idx` ON `sales`(`sale_kind`);
CREATE INDEX `sales_fulfillment_status_idx` ON `sales`(`fulfillment_status`);
CREATE INDEX `sales_payment_status_idx` ON `sales`(`payment_status`);

-- 4) Migrar orders -> sales (se reutiliza el id del pedido como id de la venta,
--    así los movimientos de inventario con referenceType='order' siguen vinculados).
INSERT INTO `sales` (
  `id`, `number`, `cash_shift_id`, `customer_id`, `status`,
  `sale_kind`, `channel`, `fulfillment_status`, `payment_status`,
  `phone`, `address`, `inventory_committed_at`,
  `subtotal`, `discount_amount`, `total`, `cost_total`,
  `customer_name`, `notes`, `idempotency_key`, `created_by_id`,
  `voided_at`, `voided_by_id`, `void_reason`, `created_at`, `updated_at`
)
SELECT
  o.`id`,
  o.`number`,
  NULL,
  o.`customer_id`,
  CASE
    WHEN o.`status` = 'CANCELLED' THEN 'VOIDED'
    WHEN o.`status` = 'DELIVERED' AND o.`payment_status` = 'PAID' THEN 'COMPLETED'
    ELSE 'OPEN'
  END,
  'ORDER',
  o.`channel`,
  o.`status`,
  o.`payment_status`,
  o.`phone`,
  o.`address`,
  o.`inventory_fulfilled_at`,
  o.`subtotal`,
  o.`discount_amount`,
  o.`total`,
  0,
  o.`customer_name`,
  o.`notes`,
  NULL,
  o.`created_by_id`,
  CASE WHEN o.`status` = 'CANCELLED' THEN COALESCE(o.`cancelled_at`, o.`updated_at`) ELSE NULL END,
  CASE WHEN o.`status` = 'CANCELLED' THEN o.`cancelled_by_id` ELSE NULL END,
  CASE WHEN o.`status` = 'CANCELLED' THEN o.`cancel_reason` ELSE NULL END,
  o.`created_at`,
  o.`updated_at`
FROM `orders` o
WHERE NOT EXISTS (SELECT 1 FROM `sales` s WHERE s.`number` = o.`number`);

-- 5) Ítems de pedidos -> sale_items
INSERT INTO `sale_items` (
  `id`, `sale_id`, `product_id`, `brand_id`, `brand_name`, `product_name`,
  `item_type`, `sandwich_recipe_id`, `sandwich_mode`, `quantity`, `unit_label`,
  `unit_price`, `line_subtotal`, `discount_amount`, `line_total`,
  `unit_cost`, `line_cost`, `notes`
)
SELECT
  oi.`id`,
  oi.`order_id`,
  oi.`product_id`,
  p.`brand_id`,
  b.`name`,
  oi.`product_name`,
  'PRODUCT',
  NULL,
  NULL,
  oi.`quantity`,
  u.`symbol`,
  oi.`unit_price`,
  oi.`line_total`,
  0,
  oi.`line_total`,
  0,
  0,
  oi.`notes`
FROM `order_items` oi
INNER JOIN `orders` o ON o.`id` = oi.`order_id`
INNER JOIN `sales` s ON s.`id` = o.`id` AND s.`sale_kind` = 'ORDER'
INNER JOIN `products` p ON p.`id` = oi.`product_id`
INNER JOIN `brands` b ON b.`id` = p.`brand_id`
INNER JOIN `units` u ON u.`id` = p.`base_unit_id`
WHERE NOT EXISTS (SELECT 1 FROM `sale_items` si WHERE si.`id` = oi.`id`);
