-- Migration: Create tshirt_colors, tshirt_color_images, and customization_view_data tables

CREATE TABLE IF NOT EXISTS `tshirt_colors` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `color_name` VARCHAR(100) NOT NULL,
  `color_slug` VARCHAR(100) NOT NULL,
  `color_code` VARCHAR(7) NOT NULL,
  `display_order` INT NOT NULL DEFAULT 0,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `tshirt_colors_is_active_is_deleted_display_order_idx` (`is_active`, `is_deleted`, `display_order`),
  INDEX `tshirt_colors_color_slug_is_deleted_idx` (`color_slug`, `is_deleted`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tshirt_color_images` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `tshirt_color_id` BIGINT NOT NULL,
  `view_type` VARCHAR(16) NOT NULL,
  `s3_object_key` VARCHAR(500) NOT NULL,
  `backup_s3_key` VARCHAR(500) NULL,
  `image_url` VARCHAR(1000) NULL,
  `image_width` INT NOT NULL DEFAULT 1254,
  `image_height` INT NOT NULL DEFAULT 1254,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `tshirt_color_images_tshirt_color_id_view_type_key` (`tshirt_color_id`, `view_type`),
  INDEX `tshirt_color_images_view_type_idx` (`view_type`),
  INDEX `tshirt_color_images_is_active_idx` (`is_active`),
  CONSTRAINT `tshirt_color_images_tshirt_color_id_fkey`
    FOREIGN KEY (`tshirt_color_id`) REFERENCES `tshirt_colors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `customization_view_data` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `customization_id` VARCHAR(191) NOT NULL,
  `view_type` VARCHAR(16) NOT NULL,
  `customization_json` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `customization_view_data_customization_id_view_type_key` (`customization_id`, `view_type`),
  INDEX `customization_view_data_customization_id_idx` (`customization_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
