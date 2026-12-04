-- Precio por unidad intacta / cuarta (modo dual)
ALTER TABLE `products`
  ADD COLUMN `unit_sale_price` DECIMAL(14, 2) NULL;
