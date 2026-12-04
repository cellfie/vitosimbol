-- CreateTable
CREATE TABLE `business_profiles` (
    `id` CHAR(36) NOT NULL,
    `key` VARCHAR(32) NOT NULL,
    `trade_name` VARCHAR(160) NOT NULL,
    `legal_name` VARCHAR(160) NULL,
    `tax_id` VARCHAR(40) NULL,
    `address` VARCHAR(255) NULL,
    `city` VARCHAR(80) NULL,
    `province` VARCHAR(80) NULL,
    `phone` VARCHAR(40) NULL,
    `whatsapp` VARCHAR(40) NULL,
    `email` VARCHAR(160) NULL,
    `website` VARCHAR(255) NULL,
    `currency` VARCHAR(8) NOT NULL DEFAULT 'ARS',
    `timezone` VARCHAR(64) NOT NULL DEFAULT 'America/Argentina/Tucuman',
    `notes` VARCHAR(500) NULL,
    `updated_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `business_profiles_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `operational_limits` (
    `id` CHAR(36) NOT NULL,
    `key` VARCHAR(32) NOT NULL,
    `max_discount_percent` DECIMAL(5, 2) NOT NULL DEFAULT 20,
    `max_price_variance_percent` DECIMAL(5, 2) NOT NULL DEFAULT 30,
    `allow_sales_below_cost` BOOLEAN NOT NULL DEFAULT false,
    `allow_negative_stock` BOOLEAN NOT NULL DEFAULT false,
    `allow_sale_void` BOOLEAN NOT NULL DEFAULT true,
    `allow_ticket_reprint` BOOLEAN NOT NULL DEFAULT true,
    `allow_stock_adjustments` BOOLEAN NOT NULL DEFAULT true,
    `allow_recipe_edit` BOOLEAN NOT NULL DEFAULT true,
    `require_void_reason` BOOLEAN NOT NULL DEFAULT true,
    `sandwich_default_margin_percent` DECIMAL(5, 2) NOT NULL DEFAULT 40,
    `expiry_warning_days` INTEGER NOT NULL DEFAULT 14,
    `default_opening_float` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `require_cash_count_on_close` BOOLEAN NOT NULL DEFAULT true,
    `max_cash_difference_without_note` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `login_max_attempts` INTEGER NOT NULL DEFAULT 5,
    `login_window_minutes` INTEGER NOT NULL DEFAULT 15,
    `session_ttl_hours` INTEGER NOT NULL DEFAULT 12,
    `report_default_days` INTEGER NOT NULL DEFAULT 30,
    `order_cancel_requires_reason` BOOLEAN NOT NULL DEFAULT true,
    `delivery_requires_address` BOOLEAN NOT NULL DEFAULT true,
    `pickup_default_ready_minutes` INTEGER NOT NULL DEFAULT 20,
    `updated_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `operational_limits_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ticket_templates` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `header_text` VARCHAR(255) NULL,
    `footer_text` VARCHAR(255) NULL,
    `custom_message` VARCHAR(500) NULL,
    `show_logo` BOOLEAN NOT NULL DEFAULT false,
    `show_address` BOOLEAN NOT NULL DEFAULT true,
    `show_phone` BOOLEAN NOT NULL DEFAULT true,
    `show_whatsapp` BOOLEAN NOT NULL DEFAULT true,
    `paper_width_mm` INTEGER NOT NULL DEFAULT 80,
    `copies` INTEGER NOT NULL DEFAULT 1,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `updated_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ticket_templates_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `whatsapp_templates` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `body` VARCHAR(1000) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `updated_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `whatsapp_templates_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_rules` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `threshold` DECIMAL(14, 4) NULL,
    `notes` VARCHAR(255) NULL,
    `updated_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `notification_rules_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `system_preferences` (
    `id` CHAR(36) NOT NULL,
    `key` VARCHAR(32) NOT NULL,
    `date_format` VARCHAR(16) NOT NULL DEFAULT 'DD/MM/YYYY',
    `number_locale` VARCHAR(16) NOT NULL DEFAULT 'es-AR',
    `theme_preference` VARCHAR(16) NOT NULL DEFAULT 'light',
    `show_brand_on_ticket` BOOLEAN NOT NULL DEFAULT true,
    `enable_pwa_hints` BOOLEAN NOT NULL DEFAULT true,
    `updated_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `system_preferences_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
