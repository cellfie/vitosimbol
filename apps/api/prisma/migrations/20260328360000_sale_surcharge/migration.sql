-- Interés / recargo a nivel venta (además del descuento).
ALTER TABLE `sales`
  ADD COLUMN `surcharge_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0 AFTER `discount_amount`;
