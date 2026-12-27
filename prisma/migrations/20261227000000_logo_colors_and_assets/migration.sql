-- Migration: Create logo_colors and logo_assets tables + seed 12 default logo colours

CREATE TABLE IF NOT EXISTS `logo_colors` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `color_name` VARCHAR(100) NOT NULL,
  `color_code` VARCHAR(7) NOT NULL,
  `display_order` INT NOT NULL DEFAULT 0,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `logo_colors_is_active_is_deleted_display_order_idx` (`is_active`, `is_deleted`, `display_order`),
  INDEX `logo_colors_color_code_is_deleted_idx` (`color_code`, `is_deleted`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `logo_assets` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(191) NULL,
  `draft_uuid` VARCHAR(191) NULL,
  `guest_session_token` VARCHAR(191) NULL,
  `original_s3_key` VARCHAR(500) NOT NULL,
  `processed_s3_key` VARCHAR(500) NULL,
  `final_s3_key` VARCHAR(500) NULL,
  `original_file_name` VARCHAR(255) NOT NULL,
  `file_type` VARCHAR(50) NOT NULL,
  `original_width` INT NOT NULL DEFAULT 0,
  `original_height` INT NOT NULL DEFAULT 0,
  `processing_status` VARCHAR(50) NOT NULL DEFAULT 'UPLOADED',
  `background_removed` BOOLEAN NOT NULL DEFAULT FALSE,
  `selected_color_id` BIGINT NULL,
  `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `logo_assets_user_id_idx` (`user_id`),
  INDEX `logo_assets_draft_uuid_idx` (`draft_uuid`),
  INDEX `logo_assets_selected_color_id_idx` (`selected_color_id`),
  INDEX `logo_assets_processing_status_idx` (`processing_status`),
  INDEX `logo_assets_is_deleted_created_at_idx` (`is_deleted`, `created_at`),
  CONSTRAINT `logo_assets_selected_color_id_fkey` FOREIGN KEY (`selected_color_id`) REFERENCES `logo_colors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Seed initial 12 colours idempotently (only insert if no non-deleted colour with that HEX exists)
INSERT INTO `logo_colors` (`color_name`, `color_code`, `display_order`, `is_active`, `is_deleted`)
SELECT * FROM (
  SELECT 'Red' AS color_name, '#B00020' AS color_code, 1 AS display_order, TRUE AS is_active, FALSE AS is_deleted
  UNION ALL SELECT 'Blue', '#1565C0', 2, TRUE, FALSE
  UNION ALL SELECT 'Green', '#008000', 3, TRUE, FALSE
  UNION ALL SELECT 'Black', '#000000', 4, TRUE, FALSE
  UNION ALL SELECT 'White', '#FFFFFF', 5, TRUE, FALSE
  UNION ALL SELECT 'Orange', '#FF9800', 6, TRUE, FALSE
  UNION ALL SELECT 'Purple', '#800080', 7, TRUE, FALSE
  UNION ALL SELECT 'Yellow', '#FFC107', 8, TRUE, FALSE
  UNION ALL SELECT 'Cyan', '#00BCD4', 9, TRUE, FALSE
  UNION ALL SELECT 'Pink', '#FF69B4', 10, TRUE, FALSE
  UNION ALL SELECT 'Grey', '#808080', 11, TRUE, FALSE
  UNION ALL SELECT 'Brown', '#795548', 12, TRUE, FALSE
) AS seed_data
WHERE NOT EXISTS (
  SELECT 1 FROM `logo_colors` existing
  WHERE existing.`color_code` = seed_data.`color_code` AND existing.`is_deleted` = FALSE
);
