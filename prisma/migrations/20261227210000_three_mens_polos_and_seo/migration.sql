-- Add SEO metadata fields to Product for Men's Polo T-Shirts and catalog SEO
ALTER TABLE `Product`
  ADD COLUMN `seoTitle` VARCHAR(255) NULL,
  ADD COLUMN `seoDescription` TEXT NULL;
