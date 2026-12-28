-- Add per-product logo/print-type config, thickness limits, and completed customization mockup fields

ALTER TABLE `product_tipping_configs`
  ADD COLUMN `logo_config` JSON NULL,
  ADD COLUMN `thickness_min` DOUBLE NOT NULL DEFAULT 2.0,
  ADD COLUMN `thickness_max` DOUBLE NOT NULL DEFAULT 9.0;

ALTER TABLE `customization_drafts`
  ADD COLUMN `generated_mockup_url` LONGTEXT NULL,
  ADD COLUMN `generated_mockup_key` VARCHAR(255) NULL,
  ADD COLUMN `required_mockup_views` JSON NULL,
  ADD COLUMN `is_completed` BOOLEAN NOT NULL DEFAULT FALSE;
