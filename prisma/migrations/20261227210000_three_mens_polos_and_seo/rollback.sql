-- Rollback SEO metadata fields on Product
ALTER TABLE `Product`
  DROP COLUMN `seoDescription`,
  DROP COLUMN `seoTitle`;
