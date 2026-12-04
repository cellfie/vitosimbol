-- Dual-mode stock: intact units + opened kg (fiambres)
ALTER TABLE `products`
  ADD COLUMN `dual_mode` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `unit_weight` DECIMAL(14, 4) NULL;

ALTER TABLE `inventory_balances`
  ADD COLUMN `intact_units` DECIMAL(14, 4) NOT NULL DEFAULT 0;
