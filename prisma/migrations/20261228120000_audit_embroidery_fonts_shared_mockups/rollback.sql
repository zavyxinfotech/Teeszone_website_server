-- Rollback embroidery threshold, shared mockup configuration, and customization_fonts table

ALTER TABLE `tipping_settings`
  DROP COLUMN `embroidery_enabled`,
  DROP COLUMN `embroidery_min_qty`,
  DROP COLUMN `shared_mockup_config`;

ALTER TABLE `product_tipping_configs`
  DROP COLUMN `embroidery_min_qty_override`,
  DROP COLUMN `mockup_override_config`;

DROP TABLE IF EXISTS `customization_fonts`;
