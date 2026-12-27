-- Migration: Create tipping_settings, tipping_colors, and product_tipping_configs tables + seed initial data

CREATE TABLE IF NOT EXISTS `tipping_settings` (
  `id` INT NOT NULL DEFAULT 1,
  `tipping_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `single_tipping_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `double_tipping_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `allow_custom_colors` BOOLEAN NOT NULL DEFAULT TRUE,
  `allow_independent_sleeves` BOOLEAN NOT NULL DEFAULT TRUE,
  `allow_independent_front_back` BOOLEAN NOT NULL DEFAULT TRUE,
  `allow_independent_double_colors` BOOLEAN NOT NULL DEFAULT TRUE,
  `allow_customer_thickness` BOOLEAN NOT NULL DEFAULT TRUE,
  `allow_customer_spacing` BOOLEAN NOT NULL DEFAULT TRUE,
  `default_thickness` DOUBLE NOT NULL DEFAULT 4.0,
  `default_spacing` DOUBLE NOT NULL DEFAULT 8.0,
  `default_collar_color` VARCHAR(7) NOT NULL DEFAULT '#FFFFFF',
  `default_left_sleeve_color` VARCHAR(7) NOT NULL DEFAULT '#FFFFFF',
  `default_right_sleeve_color` VARCHAR(7) NOT NULL DEFAULT '#FFFFFF',
  `default_config_json` JSON NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tipping_colors` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `color_name` VARCHAR(100) NOT NULL,
  `color_code` VARCHAR(7) NOT NULL,
  `allow_collar` BOOLEAN NOT NULL DEFAULT TRUE,
  `allow_sleeve` BOOLEAN NOT NULL DEFAULT TRUE,
  `display_order` INT NOT NULL DEFAULT 0,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `tipping_colors_is_active_is_deleted_display_order_idx` (`is_active`, `is_deleted`, `display_order`),
  INDEX `tipping_colors_color_code_is_deleted_idx` (`color_code`, `is_deleted`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `product_tipping_configs` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` VARCHAR(191) NOT NULL,
  `tipping_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `single_tipping_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `double_tipping_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `collar_tipping_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `collar_tipping_type` VARCHAR(16) NOT NULL DEFAULT 'none',
  `collar_tipping_colour` VARCHAR(7) NOT NULL DEFAULT '#FFFFFF',
  `collar_stripe_thickness` DOUBLE NOT NULL DEFAULT 4.0,
  `collar_stripe_spacing` DOUBLE NOT NULL DEFAULT 8.0,
  `left_sleeve_tipping_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `left_sleeve_tipping_type` VARCHAR(16) NOT NULL DEFAULT 'none',
  `left_sleeve_tipping_colour` VARCHAR(7) NOT NULL DEFAULT '#FFFFFF',
  `left_sleeve_stripe_thickness` DOUBLE NOT NULL DEFAULT 4.0,
  `left_sleeve_stripe_spacing` DOUBLE NOT NULL DEFAULT 8.0,
  `right_sleeve_tipping_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `right_sleeve_tipping_type` VARCHAR(16) NOT NULL DEFAULT 'none',
  `right_sleeve_tipping_colour` VARCHAR(7) NOT NULL DEFAULT '#FFFFFF',
  `right_sleeve_stripe_thickness` DOUBLE NOT NULL DEFAULT 4.0,
  `right_sleeve_stripe_spacing` DOUBLE NOT NULL DEFAULT 8.0,
  `sync_both_sleeves` BOOLEAN NOT NULL DEFAULT FALSE,
  `sync_front_back` BOOLEAN NOT NULL DEFAULT TRUE,
  `allowed_color_ids` JSON NULL,
  `overlay_assets` JSON NULL,
  `is_published` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `product_tipping_configs_product_id_key` (`product_id`),
  INDEX `product_tipping_configs_tipping_enabled_is_published_idx` (`tipping_enabled`, `is_published`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Seed default global tipping settings
INSERT INTO `tipping_settings` (`id`, `tipping_enabled`, `single_tipping_enabled`, `double_tipping_enabled`, `allow_custom_colors`, `allow_independent_sleeves`, `allow_independent_front_back`, `allow_independent_double_colors`, `allow_customer_thickness`, `allow_customer_spacing`, `default_thickness`, `default_spacing`, `default_collar_color`, `default_left_sleeve_color`, `default_right_sleeve_color`)
SELECT 1, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, 4.0, 8.0, '#FFFFFF', '#FFFFFF', '#FFFFFF'
WHERE NOT EXISTS (SELECT 1 FROM `tipping_settings` WHERE `id` = 1);

-- Seed 8 initial tipping colours idempotently
INSERT INTO `tipping_colors` (`color_name`, `color_code`, `allow_collar`, `allow_sleeve`, `display_order`, `is_active`, `is_deleted`)
SELECT * FROM (
  SELECT 'White' AS color_name, '#FFFFFF' AS color_code, TRUE AS allow_collar, TRUE AS allow_sleeve, 1 AS display_order, TRUE AS is_active, FALSE AS is_deleted
  UNION ALL SELECT 'Black', '#000000', TRUE, TRUE, 2, TRUE, FALSE
  UNION ALL SELECT 'Red', '#E31E24', TRUE, TRUE, 3, TRUE, FALSE
  UNION ALL SELECT 'Royal Blue', '#17479E', TRUE, TRUE, 4, TRUE, FALSE
  UNION ALL SELECT 'Navy Blue', '#092B5A', TRUE, TRUE, 5, TRUE, FALSE
  UNION ALL SELECT 'Yellow', '#FFD500', TRUE, TRUE, 6, TRUE, FALSE
  UNION ALL SELECT 'Green', '#008B65', TRUE, TRUE, 7, TRUE, FALSE
  UNION ALL SELECT 'Grey', '#808080', TRUE, TRUE, 8, TRUE, FALSE
) AS seed_data
WHERE NOT EXISTS (
  SELECT 1 FROM `tipping_colors` existing
  WHERE existing.`color_code` = seed_data.`color_code` AND existing.`is_deleted` = FALSE
);
