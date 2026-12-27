-- Add Product SKU, Inventory, Customizable flag, 4-view side image columns, and Draft Eco Blend product

ALTER TABLE `Product`
  ADD COLUMN `sku` VARCHAR(120) NULL,
  ADD COLUMN `inventory` INT NOT NULL DEFAULT 100,
  ADD COLUMN `customizable` BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE `Product`
  ADD UNIQUE INDEX `Product_sku_key` (`sku`);

ALTER TABLE `ProductColor`
  ADD COLUMN `leftImage` TEXT NULL,
  ADD COLUMN `rightImage` TEXT NULL;

CREATE TABLE IF NOT EXISTS `product_color_model` (
  `id` VARCHAR(191) NOT NULL,
  `product_id` VARCHAR(191) NOT NULL,
  `product_colour_id` VARCHAR(191) NULL,
  `colour_name` VARCHAR(64) NOT NULL,
  `colour_hex` VARCHAR(9) NOT NULL,
  `model_image_url` TEXT NOT NULL,
  `model_back_image_url` TEXT NULL,
  `model_left_image_url` TEXT NULL,
  `model_right_image_url` TEXT NULL,
  `s3_object_key` VARCHAR(255) NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `product_color_model_product_id_colour_name_key` (`product_id`, `colour_name`),
  INDEX `product_color_model_product_id_idx` (`product_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Insert Eco Blend as a Draft product without touching existing products or duplicating SKUs
INSERT INTO `Product` (
  `id`, `slug`, `name`, `sku`, `inventory`, `customizable`,
  `description`, `fit`, `fabric`, `gsm`, `mrp`, `price`,
  `sizes`, `features`, `isNew`, `bestSeller`, `megaSale`,
  `isActive`, `sortOrder`, `ordersDelivered`, `createdAt`, `updatedAt`
)
SELECT
  'p-eco-blend',
  'eco-blend',
  'ECO BLEND',
  'TZ-ECO-BLEND-DRAFT',
  0,
  TRUE,
  'Eco Blend Apparel — Draft listing awaiting verified product images, colourways, and specifications.',
  'Regular Fit',
  'Eco Blend Fabric',
  200,
  999,
  599,
  JSON_ARRAY('S', 'M', 'L', 'XL', 'XXL'),
  JSON_ARRAY('Eco Blend Sustainable Jersey', 'Customization Ready'),
  FALSE,
  FALSE,
  FALSE,
  FALSE,
  99,
  0,
  NOW(3),
  NOW(3)
WHERE NOT EXISTS (
  SELECT 1 FROM `Product` WHERE `slug` = 'eco-blend' OR `sku` = 'TZ-ECO-BLEND-DRAFT'
);

INSERT INTO `ProductColor` (
  `id`, `productId`, `name`, `hex`, `image`, `sortOrder`, `createdAt`, `updatedAt`
)
SELECT
  'pc-eco-blend-draft',
  p.`id`,
  'Draft Placeholder',
  '#D4D4D8',
  '/products/eco-blend-draft.svg',
  0,
  NOW(3),
  NOW(3)
FROM `Product` p
WHERE p.`slug` = 'eco-blend'
  AND NOT EXISTS (
    SELECT 1 FROM `ProductColor` pc WHERE pc.`productId` = p.`id`
  );
