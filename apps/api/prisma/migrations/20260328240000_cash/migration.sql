-- AlterTable
ALTER TABLE `cash_shifts`
  ADD COLUMN `expected_cash` DECIMAL(14, 2) NULL,
  ADD COLUMN `counted_cash` DECIMAL(14, 2) NULL,
  ADD COLUMN `difference` DECIMAL(14, 2) NULL,
  ADD COLUMN `closing_notes` VARCHAR(255) NULL;

-- CreateTable
CREATE TABLE `cash_counts` (
    `id` CHAR(36) NOT NULL,
    `shift_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(16) NOT NULL,
    `expected_cash` DECIMAL(14, 2) NOT NULL,
    `counted_cash` DECIMAL(14, 2) NOT NULL,
    `difference` DECIMAL(14, 2) NOT NULL,
    `notes` VARCHAR(255) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `cash_counts_shift_id_created_at_idx`(`shift_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `cash_counts` ADD CONSTRAINT `cash_counts_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `cash_shifts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
