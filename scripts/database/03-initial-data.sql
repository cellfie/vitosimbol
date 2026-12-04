-- =============================================================================
-- Cabaña El Símbol & Vito — Datos iniciales (idempotente)
-- No incluye productos comerciales ficticios ni contraseñas.
-- Roles/permisos completos se sincronizan también vía Prisma seed.
-- =============================================================================

SET NAMES utf8mb4;

INSERT INTO `brands` (`id`, `code`, `name`, `tagline`, `is_active`, `created_at`, `updated_at`)
SELECT UUID(), 'SIMBOL', 'Cabaña El Símbol', 'Charcutería', TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `brands` WHERE `code` = 'SIMBOL');

INSERT INTO `brands` (`id`, `code`, `name`, `tagline`, `is_active`, `created_at`, `updated_at`)
SELECT UUID(), 'VITO', 'Vito', 'Saludables', TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `brands` WHERE `code` = 'VITO');

INSERT INTO `roles` (`id`, `code`, `name`, `description`, `is_system`, `created_at`, `updated_at`)
SELECT UUID(), 'ADMIN', 'Administrador', 'Acceso completo al sistema', TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `roles` WHERE `code` = 'ADMIN');

INSERT INTO `roles` (`id`, `code`, `name`, `description`, `is_system`, `created_at`, `updated_at`)
SELECT UUID(), 'EMPLOYEE', 'Empleado', 'Operación diaria (venta y consulta)', TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `roles` WHERE `code` = 'EMPLOYEE');

INSERT INTO `system_meta` (`id`, `key`, `value`, `created_at`, `updated_at`)
SELECT UUID(), 'schema_stage', '2-auth', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `system_meta` WHERE `key` = 'schema_stage');

UPDATE `system_meta`
SET `value` = '4-inventory', `updated_at` = CURRENT_TIMESTAMP(3)
WHERE `key` = 'schema_stage';

-- Unidades base (idempotente)
INSERT INTO `units` (`id`, `code`, `name`, `symbol`, `allows_decimal`, `is_active`, `sort_order`, `created_at`, `updated_at`)
SELECT UUID(), 'G', 'Gramo', 'g', TRUE, TRUE, 1, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `units` WHERE `code` = 'G');
INSERT INTO `units` (`id`, `code`, `name`, `symbol`, `allows_decimal`, `is_active`, `sort_order`, `created_at`, `updated_at`)
SELECT UUID(), 'KG', 'Kilogramo', 'kg', TRUE, TRUE, 2, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `units` WHERE `code` = 'KG');
INSERT INTO `units` (`id`, `code`, `name`, `symbol`, `allows_decimal`, `is_active`, `sort_order`, `created_at`, `updated_at`)
SELECT UUID(), 'UNIT', 'Unidad', 'u', FALSE, TRUE, 3, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `units` WHERE `code` = 'UNIT');
INSERT INTO `units` (`id`, `code`, `name`, `symbol`, `allows_decimal`, `is_active`, `sort_order`, `created_at`, `updated_at`)
SELECT UUID(), 'SLICE', 'Feta', 'ft', FALSE, TRUE, 4, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `units` WHERE `code` = 'SLICE');
INSERT INTO `units` (`id`, `code`, `name`, `symbol`, `allows_decimal`, `is_active`, `sort_order`, `created_at`, `updated_at`)
SELECT UUID(), 'PACK', 'Paquete', 'pq', FALSE, TRUE, 5, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `units` WHERE `code` = 'PACK');
INSERT INTO `units` (`id`, `code`, `name`, `symbol`, `allows_decimal`, `is_active`, `sort_order`, `created_at`, `updated_at`)
SELECT UUID(), 'BAG', 'Bolsa', 'bl', FALSE, TRUE, 6, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `units` WHERE `code` = 'BAG');

-- Nota: permisos, role_permissions y categorías por marca se completan con:
--   pnpm db:seed
-- El primer administrador se crea con:
--   pnpm create-admin
-- No se insertan productos comerciales ficticios.
