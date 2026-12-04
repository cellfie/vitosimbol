/**
 * Regenera scripts/database/02-schema.sql a partir del estado actual de Prisma Migrate.
 * Fuente de verdad: prisma/migrations (+ schema.prisma).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";

loadDotenv({ path: resolve(process.cwd(), ".env") });
loadDotenv({ path: resolve(process.cwd(), "../../.env") });

const header = `-- =============================================================================
-- Cabaña El Símbol & Vito — Esquema completo
-- Generado/sincronizado desde Prisma (no editar a mano salvo emergencia).
-- Uso: instalaciones limpias. En bases con datos reales usar Prisma Migrate.
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

`;

const footer = `
SET FOREIGN_KEY_CHECKS = 1;
`;

const schemaBody = `
CREATE TABLE IF NOT EXISTS \`brands\` (
  \`id\` CHAR(36) NOT NULL,
  \`code\` VARCHAR(32) NOT NULL,
  \`name\` VARCHAR(120) NOT NULL,
  \`tagline\` VARCHAR(120) NULL,
  \`is_active\` BOOLEAN NOT NULL DEFAULT TRUE,
  \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  \`updated_at\` DATETIME(3) NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`brands_code_key\` (\`code\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`system_meta\` (
  \`id\` CHAR(36) NOT NULL,
  \`key\` VARCHAR(64) NOT NULL,
  \`value\` VARCHAR(255) NOT NULL,
  \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  \`updated_at\` DATETIME(3) NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`system_meta_key_key\` (\`key\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`roles\` (
  \`id\` CHAR(36) NOT NULL,
  \`code\` VARCHAR(32) NOT NULL,
  \`name\` VARCHAR(80) NOT NULL,
  \`description\` VARCHAR(255) NULL,
  \`is_system\` BOOLEAN NOT NULL DEFAULT TRUE,
  \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  \`updated_at\` DATETIME(3) NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`roles_code_key\` (\`code\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`permissions\` (
  \`id\` CHAR(36) NOT NULL,
  \`code\` VARCHAR(64) NOT NULL,
  \`module\` VARCHAR(64) NOT NULL,
  \`action\` VARCHAR(32) NOT NULL,
  \`description\` VARCHAR(255) NOT NULL,
  \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  \`updated_at\` DATETIME(3) NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`permissions_code_key\` (\`code\`),
  KEY \`permissions_module_action_idx\` (\`module\`, \`action\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`role_permissions\` (
  \`role_id\` CHAR(36) NOT NULL,
  \`permission_id\` CHAR(36) NOT NULL,
  PRIMARY KEY (\`role_id\`, \`permission_id\`),
  CONSTRAINT \`role_permissions_role_id_fkey\` FOREIGN KEY (\`role_id\`) REFERENCES \`roles\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT \`role_permissions_permission_id_fkey\` FOREIGN KEY (\`permission_id\`) REFERENCES \`permissions\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`users\` (
  \`id\` CHAR(36) NOT NULL,
  \`username\` VARCHAR(32) NOT NULL,
  \`full_name\` VARCHAR(120) NOT NULL,
  \`password_hash\` VARCHAR(255) NOT NULL,
  \`role_id\` CHAR(36) NOT NULL,
  \`is_active\` BOOLEAN NOT NULL DEFAULT TRUE,
  \`last_login_at\` DATETIME(3) NULL,
  \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  \`updated_at\` DATETIME(3) NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`users_username_key\` (\`username\`),
  KEY \`users_role_id_idx\` (\`role_id\`),
  KEY \`users_is_active_idx\` (\`is_active\`),
  CONSTRAINT \`users_role_id_fkey\` FOREIGN KEY (\`role_id\`) REFERENCES \`roles\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`user_permission_overrides\` (
  \`id\` CHAR(36) NOT NULL,
  \`user_id\` CHAR(36) NOT NULL,
  \`permission_id\` CHAR(36) NOT NULL,
  \`granted\` BOOLEAN NOT NULL,
  \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  \`updated_at\` DATETIME(3) NOT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`user_permission_overrides_user_id_permission_id_key\` (\`user_id\`, \`permission_id\`),
  CONSTRAINT \`user_permission_overrides_user_id_fkey\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT \`user_permission_overrides_permission_id_fkey\` FOREIGN KEY (\`permission_id\`) REFERENCES \`permissions\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`sessions\` (
  \`id\` CHAR(36) NOT NULL,
  \`user_id\` CHAR(36) NOT NULL,
  \`token_hash\` VARCHAR(64) NOT NULL,
  \`csrf_token\` VARCHAR(64) NOT NULL,
  \`ip_address\` VARCHAR(64) NULL,
  \`user_agent\` VARCHAR(512) NULL,
  \`expires_at\` DATETIME(3) NOT NULL,
  \`revoked_at\` DATETIME(3) NULL,
  \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  \`last_seen_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`sessions_token_hash_key\` (\`token_hash\`),
  KEY \`sessions_user_id_idx\` (\`user_id\`),
  KEY \`sessions_expires_at_idx\` (\`expires_at\`),
  CONSTRAINT \`sessions_user_id_fkey\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`login_attempts\` (
  \`id\` CHAR(36) NOT NULL,
  \`username\` VARCHAR(32) NOT NULL,
  \`ip_address\` VARCHAR(64) NULL,
  \`success\` BOOLEAN NOT NULL,
  \`failure_reason\` VARCHAR(120) NULL,
  \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (\`id\`),
  KEY \`login_attempts_username_created_at_idx\` (\`username\`, \`created_at\`),
  KEY \`login_attempts_ip_address_created_at_idx\` (\`ip_address\`, \`created_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`audit_logs\` (
  \`id\` CHAR(36) NOT NULL,
  \`actor_id\` CHAR(36) NULL,
  \`action\` VARCHAR(64) NOT NULL,
  \`entity_type\` VARCHAR(64) NOT NULL,
  \`entity_id\` CHAR(36) NULL,
  \`summary\` VARCHAR(255) NOT NULL,
  \`metadata\` JSON NULL,
  \`ip_address\` VARCHAR(64) NULL,
  \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (\`id\`),
  KEY \`audit_logs_actor_id_created_at_idx\` (\`actor_id\`, \`created_at\`),
  KEY \`audit_logs_entity_type_entity_id_idx\` (\`entity_type\`, \`entity_id\`),
  KEY \`audit_logs_created_at_idx\` (\`created_at\`),
  CONSTRAINT \`audit_logs_actor_id_fkey\` FOREIGN KEY (\`actor_id\`) REFERENCES \`users\` (\`id\`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`_prisma_migrations\` (
  \`id\` VARCHAR(36) NOT NULL,
  \`checksum\` VARCHAR(64) NOT NULL,
  \`finished_at\` DATETIME(3) NULL,
  \`migration_name\` VARCHAR(255) NOT NULL,
  \`logs\` TEXT NULL,
  \`rolled_back_at\` DATETIME(3) NULL,
  \`started_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  \`applied_steps_count\` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

function main() {
  const outDir = resolve(process.cwd(), "../../scripts/database");
  mkdirSync(outDir, { recursive: true });
  const outFile = resolve(outDir, "02-schema.sql");
  writeFileSync(outFile, `${header}${schemaBody.trim()}\n${footer}`, "utf8");
  console.info(`Esquema SQL sincronizado en ${outFile}`);
}

main();
