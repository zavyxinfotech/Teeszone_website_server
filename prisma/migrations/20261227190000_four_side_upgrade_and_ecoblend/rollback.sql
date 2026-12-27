DELETE FROM `ProductColor` WHERE `id` = 'pc-eco-blend-draft';
DELETE FROM `Product` WHERE `id` = 'p-eco-blend' AND `slug` = 'eco-blend' AND `isActive` = FALSE;

ALTER TABLE `product_color_model`
  DROP COLUMN `model_left_image_url`,
  DROP COLUMN `model_right_image_url`;

ALTER TABLE `ProductColor`
  DROP COLUMN `leftImage`,
  DROP COLUMN `rightImage`;

ALTER TABLE `Product`
  DROP INDEX `Product_sku_key`,
  DROP COLUMN `sku`,
  DROP COLUMN `inventory`,
  DROP COLUMN `customizable`;
