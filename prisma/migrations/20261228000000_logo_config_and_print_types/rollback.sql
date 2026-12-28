-- Rollback logo_config, thickness limits, and completed mockup fields

ALTER TABLE `product_tipping_configs`
  DROP COLUMN `thickness_max`,
  DROP COLUMN `thickness_min`,
  DROP COLUMN `logo_config`;

ALTER TABLE `customization_drafts`
  DROP COLUMN `is_completed`,
  DROP COLUMN `required_mockup_views`,
  DROP COLUMN `generated_mockup_key`,
  DROP COLUMN `generated_mockup_url`;
