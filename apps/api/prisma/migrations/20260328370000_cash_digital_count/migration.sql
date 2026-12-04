-- Arqueo de saldo virtual al cierre de caja
ALTER TABLE `cash_shifts`
  ADD COLUMN `expected_digital` DECIMAL(14, 2) NULL AFTER `difference`,
  ADD COLUMN `counted_digital` DECIMAL(14, 2) NULL AFTER `expected_digital`,
  ADD COLUMN `digital_difference` DECIMAL(14, 2) NULL AFTER `counted_digital`;
