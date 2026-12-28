-- Add embroidery quantity threshold, shared mockup configuration, product overrides, and customization font library

ALTER TABLE `tipping_settings`
  ADD COLUMN `embroidery_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN `embroidery_min_qty` INT NOT NULL DEFAULT 100,
  ADD COLUMN `shared_mockup_config` JSON NULL;

ALTER TABLE `product_tipping_configs`
  ADD COLUMN `embroidery_min_qty_override` INT NULL,
  ADD COLUMN `mockup_override_config` JSON NULL;

CREATE TABLE IF NOT EXISTS `customization_fonts` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `font_name` VARCHAR(120) NOT NULL,
  `category` VARCHAR(40) NOT NULL DEFAULT 'Sans-serif',
  `css_stack` VARCHAR(255) NOT NULL,
  `font_source` VARCHAR(32) NOT NULL DEFAULT 'google',
  `google_family` VARCHAR(180) NULL,
  `font_file_url` VARCHAR(500) NULL,
  `preview_sample` VARCHAR(120) NULL,
  `display_order` INT NOT NULL DEFAULT 0,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `customization_fonts_font_name_key`(`font_name`),
  INDEX `idx_customization_fonts_lookup`(`is_active`, `is_deleted`, `category`, `display_order`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
