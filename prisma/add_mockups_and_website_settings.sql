-- Migration: Add 4-view mockup columns, download tracking, and website visibility settings

-- 1. usercustomdesign enhancements
ALTER TABLE `usercustomdesign`
  ADD COLUMN IF NOT EXISTS `bg_removed_logo_url` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `left_logo_url` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `right_logo_url` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `left_preview_url` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `right_preview_url` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `generated_mockup_url` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `left_elements` JSON NULL,
  ADD COLUMN IF NOT EXISTS `right_elements` JSON NULL,
  ADD COLUMN IF NOT EXISTS `tipping_config` JSON NULL,
  ADD COLUMN IF NOT EXISTS `download_count` INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS `last_downloaded_at` DATETIME(3) NULL;

-- 2. customization_drafts enhancements
ALTER TABLE `customization_drafts`
  ADD COLUMN IF NOT EXISTS `bg_removed_logo_url` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `bg_removed_logo_key` VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS `left_preview_url` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `left_preview_key` VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS `right_preview_url` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `right_preview_key` VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS `download_count` INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS `last_downloaded_at` DATETIME(3) NULL;

CREATE INDEX IF NOT EXISTS `customization_drafts_is_completed_idx` ON `customization_drafts`(`is_completed`);

-- 3. mockup_download_logs table
CREATE TABLE IF NOT EXISTS `mockup_download_logs` (
  `id` VARCHAR(191) NOT NULL,
  `user_id` VARCHAR(191) NOT NULL,
  `draft_uuid` VARCHAR(191) NOT NULL,
  `product_id` VARCHAR(191) NULL,
  `product_slug` VARCHAR(191) NOT NULL,
  `product_name` VARCHAR(512) NOT NULL,
  `view_type` VARCHAR(32) NOT NULL DEFAULT 'combined',
  `mockup_url` LONGTEXT NULL,
  `mockup_key` VARCHAR(255) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `mockup_download_logs_user_id_idx`(`user_id`),
  INDEX `mockup_download_logs_draft_uuid_idx`(`draft_uuid`),
  INDEX `mockup_download_logs_created_at_idx`(`created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4. website_settings table
CREATE TABLE IF NOT EXISTS `website_settings` (
  `id` VARCHAR(191) NOT NULL,
  `setting_key` VARCHAR(120) NOT NULL,
  `category` VARCHAR(64) NOT NULL,
  `label` VARCHAR(191) NOT NULL,
  `description` VARCHAR(512) NULL,
  `is_visible` BOOLEAN NOT NULL DEFAULT true,
  `sort_order` INT NOT NULL DEFAULT 0,
  `config_json` JSON NULL,
  `default_config_json` JSON NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `website_settings_setting_key_key`(`setting_key`),
  INDEX `website_settings_category_sort_order_idx`(`category`, `sort_order`),
  INDEX `website_settings_is_visible_idx`(`is_visible`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
