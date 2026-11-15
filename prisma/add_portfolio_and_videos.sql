-- TeesZone Client Real-Work Portfolio & Production Videos Migration
-- Creates client_portfolio and production_videos tables

CREATE TABLE IF NOT EXISTS `client_portfolio` (
  `id` VARCHAR(191) NOT NULL,
  `clientName` VARCHAR(191) NOT NULL,
  `companyName` VARCHAR(191) NOT NULL,
  `businessSector` VARCHAR(191) NOT NULL,
  `category` VARCHAR(191) NULL,
  `description` TEXT NOT NULL,
  `imageUrl` TEXT NOT NULL,
  `imageUrls` JSON NULL,
  `productDetails` VARCHAR(255) NULL,
  `displayOrder` INT NOT NULL DEFAULT 0,
  `isActive` BOOLEAN NOT NULL DEFAULT TRUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `client_portfolio_displayOrder_idx` (`displayOrder`),
  INDEX `client_portfolio_isActive_idx` (`isActive`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `production_videos` (
  `id` VARCHAR(191) NOT NULL,
  `videoTitle` VARCHAR(191) NOT NULL,
  `videoDescription` TEXT NOT NULL,
  `category` VARCHAR(191) NULL,
  `videoUrl` TEXT NULL,
  `thumbnailUrl` TEXT NOT NULL,
  `displayOrder` INT NOT NULL DEFAULT 0,
  `isActive` BOOLEAN NOT NULL DEFAULT TRUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `production_videos_displayOrder_idx` (`displayOrder`),
  INDEX `production_videos_isActive_idx` (`isActive`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
