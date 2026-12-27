-- TeesZone Persistent Customization Drafts, Cart Customization Fields, and Extended Media Columns

CREATE TABLE IF NOT EXISTS `customization_drafts` (
  `id` VARCHAR(191) NOT NULL,
  `draft_uuid` VARCHAR(191) NOT NULL,
  `user_id` VARCHAR(191) NULL,
  `product_id` VARCHAR(191) NULL,
  `product_slug` VARCHAR(191) NOT NULL,
  `product_name` VARCHAR(512) NOT NULL,
  `product_variant_id` VARCHAR(191) NULL,
  `color_name` VARCHAR(100) NULL,
  `color_hex` VARCHAR(32) NULL,
  `customization_data` JSON NOT NULL,
  `original_logo_url` LONGTEXT NULL,
  `original_logo_key` VARCHAR(255) NULL,
  `cropped_logo_url` LONGTEXT NULL,
  `cropped_logo_key` VARCHAR(255) NULL,
  `front_preview_url` LONGTEXT NULL,
  `front_preview_key` VARCHAR(255) NULL,
  `back_preview_url` LONGTEXT NULL,
  `back_preview_key` VARCHAR(255) NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'GUEST_DRAFT',
  `guest_session_token` VARCHAR(191) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `expires_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `customization_drafts_draft_uuid_key` (`draft_uuid`),
  INDEX `customization_drafts_user_id_idx` (`user_id`),
  INDEX `customization_drafts_product_slug_idx` (`product_slug`),
  INDEX `customization_drafts_status_idx` (`status`),
  INDEX `customization_drafts_expires_at_idx` (`expires_at`),
  INDEX `customization_drafts_user_id_product_slug_idx` (`user_id`, `product_slug`),
  CONSTRAINT `customization_drafts_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Extend usercartitem to preserve customization assets per cart item
ALTER TABLE `usercartitem`
  MODIFY COLUMN `name` VARCHAR(512) NOT NULL,
  MODIFY COLUMN `image` LONGTEXT NOT NULL,
  ADD COLUMN IF NOT EXISTS `draftUuid` VARCHAR(191) NULL,
  ADD COLUMN IF NOT EXISTS `frontPreviewUrl` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `backPreviewUrl` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `frontLogoUrl` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `backLogoUrl` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `customDesign` JSON NULL;

CREATE INDEX `usercartitem_draftUuid_idx` ON `usercartitem`(`draftUuid`);

-- Extend usercustomdesign columns to avoid 64KB TEXT truncation
ALTER TABLE `usercustomdesign`
  ADD COLUMN IF NOT EXISTS `draftUuid` VARCHAR(191) NULL,
  MODIFY COLUMN `productName` VARCHAR(512) NOT NULL,
  MODIFY COLUMN `logoUrl` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `originalLogoUrl` LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS `croppedLogoUrl` LONGTEXT NULL,
  MODIFY COLUMN `frontLogoUrl` LONGTEXT NULL,
  MODIFY COLUMN `backLogoUrl` LONGTEXT NULL,
  MODIFY COLUMN `frontPreviewUrl` LONGTEXT NULL,
  MODIFY COLUMN `backPreviewUrl` LONGTEXT NULL;

CREATE INDEX `usercustomdesign_draftUuid_idx` ON `usercustomdesign`(`draftUuid`);
