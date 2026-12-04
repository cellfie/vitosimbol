-- Elimina el módulo de gastos: ahora se registran como movimientos de caja.
DELETE rp
FROM `role_permissions` rp
INNER JOIN `permissions` p ON p.`id` = rp.`permission_id`
WHERE p.`code` LIKE 'expenses:%';

DELETE FROM `permissions` WHERE `code` LIKE 'expenses:%';

DROP TABLE IF EXISTS `expense_payments`;
DROP TABLE IF EXISTS `expenses`;
DROP TABLE IF EXISTS `expense_categories`;
DROP TABLE IF EXISTS `expense_sequences`;
