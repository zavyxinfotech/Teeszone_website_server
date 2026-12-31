import { Prisma } from "@prisma/client";
import { BadRequestException } from "../exception/badrequest.exception";
import { CustomException } from "../exception/custom.exception";
import { NotFoundException } from "../exception/notfound.exception";
import logger from "../utils/logger";
import client from "../utils/prisma";
import { cacheGet, cacheInvalidate, cacheSet } from "./cache.service";
import { validateLogoImageBuffer } from "./image-processing.service";
import {
  buildTippingMaskS3Key,
  getPresignedLogoUrl,
  getS3ObjectBuffer,
  isS3Configured,
  uploadPrivateS3Object,
} from "./s3.service";

export const TIPPING_TYPES = ["none", "single", "double"] as const;
export type TippingType = (typeof TIPPING_TYPES)[number];

const HEX_REGEX = /^#[0-9A-F]{6}$/;
const CACHE_KEY_PREFIX = "tipping:public:";

let memoryCache = new Map<string, { data: unknown; expiresAt: number }>();
const MEMORY_CACHE_TTL_MS = 15_000;

export async function invalidateTippingCache(): Promise<void> {
  memoryCache.clear();
  await cacheInvalidate();
}

export const INITIAL_TIPPING_COLORS = [
  { color_name: "White", color_code: "#FFFFFF", display_order: 1 },
  { color_name: "Black", color_code: "#000000", display_order: 2 },
  { color_name: "Red", color_code: "#E31E24", display_order: 3 },
  { color_name: "Royal Blue", color_code: "#17479E", display_order: 4 },
  { color_name: "Navy Blue", color_code: "#092B5A", display_order: 5 },
  { color_name: "Yellow", color_code: "#FFD500", display_order: 6 },
  { color_name: "Green", color_code: "#008B65", display_order: 7 },
  { color_name: "Grey", color_code: "#808080", display_order: 8 },
];

export interface TippingColorDTO {
  id: number;
  color_name: string;
  color_code: string;
  allow_collar: boolean;
  allow_sleeve: boolean;
  display_order: number;
  is_active: boolean;
}

export interface TippingGlobalDTO {
  id: number;
  tipping_enabled: boolean;
  single_tipping_enabled: boolean;
  double_tipping_enabled: boolean;
  allow_custom_colors: boolean;
  allow_independent_sleeves: boolean;
  allow_independent_front_back: boolean;
  allow_independent_double_colors: boolean;
  allow_customer_thickness: boolean;
  allow_customer_spacing: boolean;
  default_thickness: number;
  default_spacing: number;
  default_collar_color: string;
  default_left_sleeve_color: string;
  default_right_sleeve_color: string;
  embroidery_enabled: boolean;
  embroidery_min_qty: number;
  shared_mockup_config: SharedMockupConfigDTO;
}

export interface SharedMockupConfigDTO {
  use_shared_model_set: boolean;
  default_color_slug: string;
  front_model_url: string | null;
  front_model_key: string | null;
  back_model_url: string | null;
  back_model_key: string | null;
  left_model_url: string | null;
  left_model_key: string | null;
  right_model_url: string | null;
  right_model_key: string | null;
}

export interface ProductMockupOverrideDTO {
  use_override: boolean;
  front_model_url: string | null;
  front_model_key: string | null;
  back_model_url: string | null;
  back_model_key: string | null;
  left_model_url: string | null;
  left_model_key: string | null;
  right_model_url: string | null;
  right_model_key: string | null;
}

export const DEFAULT_SHARED_MOCKUP_CONFIG: SharedMockupConfigDTO = {
  use_shared_model_set: true,
  default_color_slug: "black",
  front_model_url: "/customization/tshirts/black/front.png",
  front_model_key: "teeszone-assets/tshirt-colors/black/front.png",
  back_model_url: "/customization/tshirts/black/back.png",
  back_model_key: "teeszone-assets/tshirt-colors/black/back.png",
  left_model_url: "/customization/tshirts/black/left.png",
  left_model_key: "teeszone-assets/tshirt-colors/black/left.png",
  right_model_url: "/customization/tshirts/black/right.png",
  right_model_key: "teeszone-assets/tshirt-colors/black/right.png",
};

export const DEFAULT_PRODUCT_MOCKUP_OVERRIDE: ProductMockupOverrideDTO = {
  use_override: false,
  front_model_url: null,
  front_model_key: null,
  back_model_url: null,
  back_model_key: null,
  left_model_url: null,
  left_model_key: null,
  right_model_url: null,
  right_model_key: null,
};

function normalizeSharedMockupConfig(raw: unknown): SharedMockupConfigDTO {
  const src = (raw && typeof raw === "object" ? raw : {}) as Partial<SharedMockupConfigDTO>;
  return {
    use_shared_model_set: src.use_shared_model_set ?? DEFAULT_SHARED_MOCKUP_CONFIG.use_shared_model_set,
    default_color_slug: String(src.default_color_slug || DEFAULT_SHARED_MOCKUP_CONFIG.default_color_slug).trim() || "black",
    front_model_url: src.front_model_url !== undefined ? src.front_model_url : DEFAULT_SHARED_MOCKUP_CONFIG.front_model_url,
    front_model_key: src.front_model_key !== undefined ? src.front_model_key : DEFAULT_SHARED_MOCKUP_CONFIG.front_model_key,
    back_model_url: src.back_model_url !== undefined ? src.back_model_url : DEFAULT_SHARED_MOCKUP_CONFIG.back_model_url,
    back_model_key: src.back_model_key !== undefined ? src.back_model_key : DEFAULT_SHARED_MOCKUP_CONFIG.back_model_key,
    left_model_url: src.left_model_url !== undefined ? src.left_model_url : DEFAULT_SHARED_MOCKUP_CONFIG.left_model_url,
    left_model_key: src.left_model_key !== undefined ? src.left_model_key : DEFAULT_SHARED_MOCKUP_CONFIG.left_model_key,
    right_model_url: src.right_model_url !== undefined ? src.right_model_url : DEFAULT_SHARED_MOCKUP_CONFIG.right_model_url,
    right_model_key: src.right_model_key !== undefined ? src.right_model_key : DEFAULT_SHARED_MOCKUP_CONFIG.right_model_key,
  };
}

function normalizeProductMockupOverride(raw: unknown): ProductMockupOverrideDTO {
  const src = (raw && typeof raw === "object" ? raw : {}) as Partial<ProductMockupOverrideDTO>;
  return {
    use_override: Boolean(src.use_override),
    front_model_url: src.front_model_url || null,
    front_model_key: src.front_model_key || null,
    back_model_url: src.back_model_url || null,
    back_model_key: src.back_model_key || null,
    left_model_url: src.left_model_url || null,
    left_model_key: src.left_model_key || null,
    right_model_url: src.right_model_url || null,
    right_model_key: src.right_model_key || null,
  };
}

export interface TippingOverlayAssets {
  frontMockupKey?: string | null;
  frontMockupUrl?: string | null;
  backMockupKey?: string | null;
  backMockupUrl?: string | null;
  frontCollarMaskKey?: string | null;
  frontCollarMaskUrl?: string | null;
  backCollarMaskKey?: string | null;
  backCollarMaskUrl?: string | null;
  leftSleeveMaskKey?: string | null;
  leftSleeveMaskUrl?: string | null;
  rightSleeveMaskKey?: string | null;
  rightSleeveMaskUrl?: string | null;
  geometry?: {
    collarOffsetX?: number;
    collarOffsetY?: number;
    collarScale?: number;
    leftSleeveOffsetX?: number;
    leftSleeveOffsetY?: number;
    rightSleeveOffsetX?: number;
    rightSleeveOffsetY?: number;
    sleeveScale?: number;
  };
}

export interface LogoConfigDTO {
  logo_enabled: boolean;
  bg_removal_enabled: boolean;
  crop_enabled: boolean;
  allowed_formats: string[];
  max_resolution_px: number;
  max_file_size_mb: number;
  embroidery_enabled: boolean;
  printing_enabled: boolean;
}

export const DEFAULT_LOGO_CONFIG: LogoConfigDTO = {
  logo_enabled: true,
  bg_removal_enabled: true,
  crop_enabled: true,
  allowed_formats: ["PNG", "JPG", "JPEG", "WEBP", "SVG"],
  max_resolution_px: 8000,
  max_file_size_mb: 25,
  embroidery_enabled: true,
  printing_enabled: true,
};

function normalizeLogoConfig(raw: unknown): LogoConfigDTO {
  const src = (raw && typeof raw === "object" ? raw : {}) as Partial<LogoConfigDTO>;
  return {
    logo_enabled: src.logo_enabled ?? DEFAULT_LOGO_CONFIG.logo_enabled,
    bg_removal_enabled: src.bg_removal_enabled ?? DEFAULT_LOGO_CONFIG.bg_removal_enabled,
    crop_enabled: src.crop_enabled ?? DEFAULT_LOGO_CONFIG.crop_enabled,
    allowed_formats:
      Array.isArray(src.allowed_formats) && src.allowed_formats.length > 0
        ? src.allowed_formats.map((f) => String(f).toUpperCase())
        : [...DEFAULT_LOGO_CONFIG.allowed_formats],
    max_resolution_px:
      Number.isFinite(Number(src.max_resolution_px)) && Number(src.max_resolution_px) >= 256
        ? Number(src.max_resolution_px)
        : DEFAULT_LOGO_CONFIG.max_resolution_px,
    max_file_size_mb:
      Number.isFinite(Number(src.max_file_size_mb)) && Number(src.max_file_size_mb) >= 1
        ? Number(src.max_file_size_mb)
        : DEFAULT_LOGO_CONFIG.max_file_size_mb,
    embroidery_enabled: src.embroidery_enabled ?? DEFAULT_LOGO_CONFIG.embroidery_enabled,
    printing_enabled: src.printing_enabled ?? DEFAULT_LOGO_CONFIG.printing_enabled,
  };
}

export interface ProductTippingConfigDTO {
  id?: number;
  product_id: string;
  product_slug?: string;
  product_name?: string;
  tipping_enabled: boolean;
  single_tipping_enabled: boolean;
  double_tipping_enabled: boolean;
  collar_tipping_enabled: boolean;
  collar_tipping_type: TippingType;
  collar_tipping_colour: string;
  collar_stripe_thickness: number;
  collar_stripe_spacing: number;
  left_sleeve_tipping_enabled: boolean;
  left_sleeve_tipping_type: TippingType;
  left_sleeve_tipping_colour: string;
  left_sleeve_stripe_thickness: number;
  left_sleeve_stripe_spacing: number;
  right_sleeve_tipping_enabled: boolean;
  right_sleeve_tipping_type: TippingType;
  right_sleeve_tipping_colour: string;
  right_sleeve_stripe_thickness: number;
  right_sleeve_stripe_spacing: number;
  sync_both_sleeves: boolean;
  sync_front_back: boolean;
  allowed_color_ids: number[] | null;
  overlay_assets: TippingOverlayAssets;
  logo_config?: LogoConfigDTO;
  embroidery_min_qty_override?: number | null;
  mockup_override_config?: ProductMockupOverrideDTO;
  thickness_min?: number;
  thickness_max?: number;
  is_published: boolean;
}

export function normalizeHex(raw: string): string {
  const upper = String(raw || "").trim().toUpperCase();
  if (!HEX_REGEX.test(upper)) {
    throw new BadRequestException({
      message: "Invalid HEX colour code",
      description: "HEX colour code must be in #RRGGBB format.",
    });
  }
  return upper;
}

export function normalizeColorName(raw: string): string {
  const cleaned = String(raw || "").trim().replace(/\s+/g, " ");
  if (cleaned.length < 1 || cleaned.length > 100) {
    throw new BadRequestException({
      message: "Invalid colour name",
      description: "Colour name must be between 1 and 100 characters.",
    });
  }
  return cleaned;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function serializeGlobal(row: any): TippingGlobalDTO {
  return {
    id: row.id,
    tipping_enabled: Boolean(row.tippingEnabled),
    single_tipping_enabled: Boolean(row.singleTippingEnabled),
    double_tipping_enabled: Boolean(row.doubleTippingEnabled),
    allow_custom_colors: Boolean(row.allowCustomColors),
    allow_independent_sleeves: Boolean(row.allowIndependentSleeves),
    allow_independent_front_back: Boolean(row.allowIndependentFrontBack),
    allow_independent_double_colors: Boolean(row.allowIndependentDoubleCol),
    allow_customer_thickness: Boolean(row.allowCustomerThickness),
    allow_customer_spacing: Boolean(row.allowCustomerSpacing),
    default_thickness: Number(row.defaultThickness ?? 4),
    default_spacing: Number(row.defaultSpacing ?? 8),
    default_collar_color: row.defaultCollarColor || "#FFFFFF",
    default_left_sleeve_color: row.defaultLeftSleeveColor || "#FFFFFF",
    default_right_sleeve_color: row.defaultRightSleeveColor || "#FFFFFF",
    embroidery_enabled: row.embroideryEnabled !== undefined ? Boolean(row.embroideryEnabled) : true,
    embroidery_min_qty: Number(row.embroideryMinQty ?? 100),
    shared_mockup_config: normalizeSharedMockupConfig(row.sharedMockupConfig),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function serializeColor(row: any): TippingColorDTO {
  return {
    id: Number(row.id),
    color_name: row.colorName,
    color_code: row.colorCode,
    allow_collar: Boolean(row.allowCollar),
    allow_sleeve: Boolean(row.allowSleeve),
    display_order: Number(row.displayOrder),
    is_active: Boolean(row.isActive),
  };
}

async function resolveOverlayUrls(
  productId: string,
  assets: TippingOverlayAssets | null | undefined
): Promise<TippingOverlayAssets> {
  const src = { ...(assets || {}) };
  const mappings = [
    ["frontMockupKey", "frontMockupUrl", "front_mockup"],
    ["backMockupKey", "backMockupUrl", "back_mockup"],
    ["frontCollarMaskKey", "frontCollarMaskUrl", "front_collar_mask"],
    ["backCollarMaskKey", "backCollarMaskUrl", "back_collar_mask"],
    ["leftSleeveMaskKey", "leftSleeveMaskUrl", "left_sleeve_mask"],
    ["rightSleeveMaskKey", "rightSleeveMaskUrl", "right_sleeve_mask"],
  ] as const;

  for (const [keyField, urlField, assetType] of mappings) {
    const s3Key = src[keyField];
    if (s3Key) {
      const signed = await getPresignedLogoUrl(s3Key, 3600);
      src[urlField] =
        signed || `/api/tipping/mask/${encodeURIComponent(productId)}/${assetType}`;
    }
  }
  return src;
}

async function serializeProductConfig(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  row: any,
  productMeta?: { id: string; slug: string; name: string }
): Promise<ProductTippingConfigDTO> {
  const resolvedAssets = await resolveOverlayUrls(
    row.productId,
    (row.overlayAssets || {}) as TippingOverlayAssets
  );
  return {
    id: row.id ? Number(row.id) : undefined,
    product_id: row.productId,
    product_slug: productMeta?.slug || row.product?.slug,
    product_name: productMeta?.name || row.product?.name,
    tipping_enabled: Boolean(row.tippingEnabled),
    single_tipping_enabled: Boolean(row.singleTippingEnabled),
    double_tipping_enabled: Boolean(row.doubleTippingEnabled),
    collar_tipping_enabled: Boolean(row.collarTippingEnabled),
    collar_tipping_type: (row.collarTippingType || "none") as TippingType,
    collar_tipping_colour: row.collarTippingColour || "#FFFFFF",
    collar_stripe_thickness: Number(row.collarStripeThickness ?? 4),
    collar_stripe_spacing: Number(row.collarStripeSpacing ?? 8),
    left_sleeve_tipping_enabled: Boolean(row.leftSleeveTippingEnabled),
    left_sleeve_tipping_type: (row.leftSleeveTippingType || "none") as TippingType,
    left_sleeve_tipping_colour: row.leftSleeveTippingColour || "#FFFFFF",
    left_sleeve_stripe_thickness: Number(row.leftSleeveStripeThickness ?? 4),
    left_sleeve_stripe_spacing: Number(row.leftSleeveStripeSpacing ?? 8),
    right_sleeve_tipping_enabled: Boolean(row.rightSleeveTippingEnabled),
    right_sleeve_tipping_type: (row.rightSleeveTippingType || "none") as TippingType,
    right_sleeve_tipping_colour: row.rightSleeveTippingColour || "#FFFFFF",
    right_sleeve_stripe_thickness: Number(row.rightSleeveStripeThickness ?? 4),
    right_sleeve_stripe_spacing: Number(row.rightSleeveStripeSpacing ?? 8),
    sync_both_sleeves: Boolean(row.syncBothSleeves),
    sync_front_back: Boolean(row.syncFrontBack),
    allowed_color_ids: Array.isArray(row.allowedColorIds) ? row.allowedColorIds : null,
    overlay_assets: resolvedAssets,
    logo_config: normalizeLogoConfig(row.logoConfig),
    embroidery_min_qty_override:
      row.embroideryMinQtyOverride !== null && row.embroideryMinQtyOverride !== undefined
        ? Number(row.embroideryMinQtyOverride)
        : null,
    mockup_override_config: normalizeProductMockupOverride(row.mockupOverrideConfig),
    thickness_min: Number(row.thicknessMin ?? 2),
    thickness_max: Number(row.thicknessMax ?? 9),
    is_published: Boolean(row.isPublished),
  };
}

class TippingService {
  async ensureSeeded(): Promise<void> {
    const existingSetting = await client.tippingGlobalSetting.findUnique({ where: { id: 1 } });
    if (!existingSetting) {
      await client.tippingGlobalSetting.create({ data: { id: 1 } });
    }
    const colorCount = await client.tippingColor.count();
    if (colorCount === 0) {
      await client.tippingColor.createMany({
        data: INITIAL_TIPPING_COLORS.map((c) => ({
          colorName: c.color_name,
          colorCode: c.color_code,
          allowCollar: true,
          allowSleeve: true,
          displayOrder: c.display_order,
          isActive: true,
          isDeleted: false,
        })),
      });
      logger.info("Seeded 8 default tipping_colors records");
    }
  }

  async resolveProduct(productIdOrSlug?: string | null) {
    if (!productIdOrSlug) return null;
    return client.product.findFirst({
      where: {
        deletedAt: null,
        OR: [{ id: productIdOrSlug }, { slug: productIdOrSlug }],
      },
      select: { id: true, slug: true, name: true },
    });
  }

  async getPublicTippingConfig(productIdOrSlug?: string | null): Promise<{
    global: TippingGlobalDTO;
    colors: TippingColorDTO[];
    productConfig: ProductTippingConfigDTO;
  }> {
    const cacheKey = `${CACHE_KEY_PREFIX}${productIdOrSlug || "default"}`;
    const mem = memoryCache.get(cacheKey);
    if (mem && mem.expiresAt > Date.now()) {
      return mem.data as {
        global: TippingGlobalDTO;
        colors: TippingColorDTO[];
        productConfig: ProductTippingConfigDTO;
      };
    }

    const redisCached = await cacheGet<{
      global: TippingGlobalDTO;
      colors: TippingColorDTO[];
      productConfig: ProductTippingConfigDTO;
    }>(cacheKey);
    if (redisCached) {
      memoryCache.set(cacheKey, { data: redisCached, expiresAt: Date.now() + MEMORY_CACHE_TTL_MS });
      return redisCached;
    }

    await this.ensureSeeded();

    const [globalRow, colorRows, product] = await Promise.all([
      client.tippingGlobalSetting.findUnique({ where: { id: 1 } }),
      client.tippingColor.findMany({
        where: { isActive: true, isDeleted: false },
        orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
      }),
      this.resolveProduct(productIdOrSlug),
    ]);

    const global = serializeGlobal(globalRow || { id: 1 });
    let colors = colorRows.map(serializeColor);

    let productCfgRow = product
      ? await client.productTippingConfig.findFirst({
          where: { productId: product.id },
        })
      : null;

    let productConfig: ProductTippingConfigDTO;
    if (productCfgRow && productCfgRow.isPublished) {
      productConfig = await serializeProductConfig(productCfgRow, product || undefined);
      if (
        Array.isArray(productConfig.allowed_color_ids) &&
        productConfig.allowed_color_ids.length > 0
      ) {
        const allowSet = new Set(productConfig.allowed_color_ids.map(Number));
        colors = colors.filter((c) => allowSet.has(c.id));
      }
    } else {
      // Build effective default config inheriting global admin defaults
      const isPoloProduct = product
        ? product.slug.includes("polo") || product.name.toLowerCase().includes("polo")
        : true;
      productConfig = {
        product_id: product?.id || productIdOrSlug || "default",
        product_slug: product?.slug,
        product_name: product?.name,
        tipping_enabled: global.tipping_enabled && (productCfgRow ? productCfgRow.tippingEnabled : isPoloProduct),
        single_tipping_enabled: global.single_tipping_enabled,
        double_tipping_enabled: global.double_tipping_enabled,
        collar_tipping_enabled: true,
        collar_tipping_type: "none",
        collar_tipping_colour: global.default_collar_color,
        collar_stripe_thickness: global.default_thickness,
        collar_stripe_spacing: global.default_spacing,
        left_sleeve_tipping_enabled: true,
        left_sleeve_tipping_type: "none",
        left_sleeve_tipping_colour: global.default_left_sleeve_color,
        left_sleeve_stripe_thickness: global.default_thickness,
        left_sleeve_stripe_spacing: global.default_spacing,
        right_sleeve_tipping_enabled: true,
        right_sleeve_tipping_type: "none",
        right_sleeve_tipping_colour: global.default_right_sleeve_color,
        right_sleeve_stripe_thickness: global.default_thickness,
        right_sleeve_stripe_spacing: global.default_spacing,
        sync_both_sleeves: false,
        sync_front_back: true,
        allowed_color_ids: null,
        overlay_assets: {},
        logo_config: productCfgRow?.logoConfig
          ? normalizeLogoConfig(productCfgRow.logoConfig)
          : { ...DEFAULT_LOGO_CONFIG },
        embroidery_min_qty_override:
          productCfgRow?.embroideryMinQtyOverride !== null &&
          productCfgRow?.embroideryMinQtyOverride !== undefined
            ? Number(productCfgRow.embroideryMinQtyOverride)
            : null,
        mockup_override_config: normalizeProductMockupOverride(productCfgRow?.mockupOverrideConfig),
        thickness_min: Number(productCfgRow?.thicknessMin ?? 2),
        thickness_max: Number(productCfgRow?.thicknessMax ?? 9),
        is_published: true,
      };
    }

    const result = { global, colors, productConfig };
    memoryCache.set(cacheKey, { data: result, expiresAt: Date.now() + MEMORY_CACHE_TTL_MS });
    await cacheSet(cacheKey, result);
    return result;
  }

  async validateCustomerTippingPayload(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tipping: any,
    productIdOrSlug?: string | null
  ): Promise<void> {
    if (!tipping || typeof tipping !== "object") return;

    const { global, colors, productConfig } = await this.getPublicTippingConfig(productIdOrSlug);
    const activeHexSet = new Set(colors.map((c) => c.color_code.toUpperCase()));

    const checkArea = (
      areaName: string,
      area: Record<string, unknown> | undefined | null,
      enabledForProduct: boolean
    ) => {
      if (!area || typeof area !== "object") return;
      const type = String(area.type || "none");
      if (!TIPPING_TYPES.includes(type as TippingType)) {
        throw new BadRequestException({
          message: `Unsupported tipping type "${type}" for ${areaName}`,
        });
      }
      if (type === "none") return;

      if (!global.tipping_enabled || !productConfig.tipping_enabled || !enabledForProduct) {
        throw new BadRequestException({
          message: `${areaName} tipping is disabled for this product`,
        });
      }
      if (type === "single" && (!global.single_tipping_enabled || !productConfig.single_tipping_enabled)) {
        throw new BadRequestException({
          message: `Single tipping is disabled`,
        });
      }
      if (type === "double" && (!global.double_tipping_enabled || !productConfig.double_tipping_enabled)) {
        throw new BadRequestException({
          message: `Double tipping is disabled`,
        });
      }

      const colorHex = normalizeHex(String(area.colorHex || "#FFFFFF"));
      if (!global.allow_custom_colors && activeHexSet.size > 0 && !activeHexSet.has(colorHex)) {
        throw new BadRequestException({
          message: `Tipping colour ${colorHex} is not in the allowed palette`,
        });
      }
      if (area.secondaryColorHex) {
        const secHex = normalizeHex(String(area.secondaryColorHex));
        if (!global.allow_custom_colors && activeHexSet.size > 0 && !activeHexSet.has(secHex)) {
          throw new BadRequestException({
            message: `Secondary tipping colour ${secHex} is not in the allowed palette`,
          });
        }
      }
      if (area.thickness !== undefined) {
        const t = Number(area.thickness);
        const minT = Number(productConfig.thickness_min ?? 1);
        const maxT = Number(productConfig.thickness_max ?? 12);
        if (!Number.isFinite(t) || t < Math.min(1, minT) || t > Math.max(12, maxT)) {
          throw new BadRequestException({
            message: `Tipping thickness must be between ${minT} and ${maxT}`,
          });
        }
      }
      if (area.spacing !== undefined) {
        const s = Number(area.spacing);
        if (!Number.isFinite(s) || s < 2 || s > 24) {
          throw new BadRequestException({ message: "Tipping spacing must be between 2 and 24" });
        }
      }
    };

    checkArea("Collar", tipping.collar, productConfig.collar_tipping_enabled);
    checkArea("Back Collar", tipping.backCollar, productConfig.collar_tipping_enabled);
    checkArea("Left Sleeve", tipping.leftSleeve, productConfig.left_sleeve_tipping_enabled);
    checkArea("Right Sleeve", tipping.rightSleeve, productConfig.right_sleeve_tipping_enabled);
  }

  // ---------- Admin Methods ----------
  async getGlobalAdmin(): Promise<TippingGlobalDTO> {
    await this.ensureSeeded();
    const row = await client.tippingGlobalSetting.findUnique({ where: { id: 1 } });
    return serializeGlobal(row || { id: 1 });
  }

  async updateGlobalAdmin(input: Partial<TippingGlobalDTO>): Promise<TippingGlobalDTO> {
    await this.ensureSeeded();
    const updated = await client.tippingGlobalSetting.update({
      where: { id: 1 },
      data: {
        ...(input.tipping_enabled !== undefined ? { tippingEnabled: input.tipping_enabled } : {}),
        ...(input.single_tipping_enabled !== undefined ? { singleTippingEnabled: input.single_tipping_enabled } : {}),
        ...(input.double_tipping_enabled !== undefined ? { doubleTippingEnabled: input.double_tipping_enabled } : {}),
        ...(input.allow_custom_colors !== undefined ? { allowCustomColors: input.allow_custom_colors } : {}),
        ...(input.allow_independent_sleeves !== undefined ? { allowIndependentSleeves: input.allow_independent_sleeves } : {}),
        ...(input.allow_independent_front_back !== undefined ? { allowIndependentFrontBack: input.allow_independent_front_back } : {}),
        ...(input.allow_independent_double_colors !== undefined ? { allowIndependentDoubleCol: input.allow_independent_double_colors } : {}),
        ...(input.allow_customer_thickness !== undefined ? { allowCustomerThickness: input.allow_customer_thickness } : {}),
        ...(input.allow_customer_spacing !== undefined ? { allowCustomerSpacing: input.allow_customer_spacing } : {}),
        ...(input.default_thickness !== undefined ? { defaultThickness: input.default_thickness } : {}),
        ...(input.default_spacing !== undefined ? { defaultSpacing: input.default_spacing } : {}),
        ...(input.default_collar_color !== undefined ? { defaultCollarColor: normalizeHex(input.default_collar_color) } : {}),
        ...(input.default_left_sleeve_color !== undefined ? { defaultLeftSleeveColor: normalizeHex(input.default_left_sleeve_color) } : {}),
        ...(input.default_right_sleeve_color !== undefined ? { defaultRightSleeveColor: normalizeHex(input.default_right_sleeve_color) } : {}),
        ...(input.embroidery_enabled !== undefined ? { embroideryEnabled: Boolean(input.embroidery_enabled) } : {}),
        ...(input.embroidery_min_qty !== undefined
          ? { embroideryMinQty: Math.max(0, Math.trunc(Number(input.embroidery_min_qty))) }
          : {}),
        ...(input.shared_mockup_config !== undefined
          ? {
              sharedMockupConfig: normalizeSharedMockupConfig(
                input.shared_mockup_config
              ) as unknown as Prisma.InputJsonValue,
            }
          : {}),
      },
    });
    await invalidateTippingCache();
    return serializeGlobal(updated);
  }

  async applyGlobalEmbroideryThresholdToAllProducts(): Promise<{ updatedCount: number }> {
    const res = await client.productTippingConfig.updateMany({
      data: { embroideryMinQtyOverride: null },
    });
    await invalidateTippingCache();
    return { updatedCount: res.count };
  }

  async validateEmbroiderySelection(
    productIdOrSlug: string | null | undefined,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    payload: any,
    explicitTotalQty?: number
  ): Promise<void> {
    if (!payload || typeof payload !== "object") return;

    const layers: Array<Record<string, unknown>> = [];
    const pushArr = (arr: unknown) => {
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (item && typeof item === "object") layers.push(item as Record<string, unknown>);
        }
      }
    };
    pushArr(payload.frontElements);
    pushArr(payload.backElements);
    pushArr(payload.leftElements);
    pushArr(payload.rightElements);
    if (payload.customization && typeof payload.customization === "object") {
      const views = (payload.customization as Record<string, any>).views || {};
      pushArr(views.front?.layers);
      pushArr(views.back?.layers);
      pushArr(views.left?.layers);
      pushArr(views.right?.layers);
    }

    const hasEmbroideryLayer = layers.some(
      (l) =>
        (l.type === "logo" || l.type === "image") &&
        String(l.printType || "").trim().toLowerCase() === "embroidery"
    );
    const hasTopLevelEmbroidery =
      String(payload.printType || "").trim().toLowerCase() === "embroidery" &&
      (layers.some((l) => l.type === "logo") || payload.isCompleted === true);

    if (!hasEmbroideryLayer && !hasTopLevelEmbroidery) return;

    // Sum quantity from explicitTotalQty, selectedSizesQty, or selectedColors (without double-counting)
    let totalQty = Number.isFinite(Number(explicitTotalQty)) ? Number(explicitTotalQty) : 0;
    if (!explicitTotalQty && payload.selectedSizesQty && typeof payload.selectedSizesQty === "object") {
      for (const sizes of Object.values(payload.selectedSizesQty as Record<string, Record<string, number>>)) {
        if (sizes && typeof sizes === "object") {
          for (const v of Object.values(sizes)) {
            totalQty += Math.max(0, Number(v) || 0);
          }
        }
      }
    } else if (!explicitTotalQty && Array.isArray(payload.selectedColors)) {
      for (const col of payload.selectedColors as Array<{ totalQty?: number }>) {
        totalQty += Math.max(0, Number(col?.totalQty) || 0);
      }
    }

    const { global, productConfig } = await this.getPublicTippingConfig(productIdOrSlug);
    const globalEnabled = Boolean(global.embroidery_enabled);
    const productLogoEnabled = productConfig.logo_config?.embroidery_enabled ?? true;
    const effectiveThreshold =
      productConfig.embroidery_min_qty_override !== null &&
      productConfig.embroidery_min_qty_override !== undefined
        ? Number(productConfig.embroidery_min_qty_override)
        : Number(global.embroidery_min_qty ?? 100);

    if (!globalEnabled || !productLogoEnabled) {
      throw new BadRequestException({
        message: "Embroidery disabled",
        description: "Embroidery is currently disabled for this product.",
      });
    }

    if (totalQty < effectiveThreshold) {
      throw new BadRequestException({
        message: "Embroidery minimum quantity not met",
        description: `Add ${effectiveThreshold}+ quantities to unlock Embroidery (received ${totalQty}).`,
      });
    }
  }

  async listColorsAdmin(includeDeleted = false): Promise<TippingColorDTO[]> {
    await this.ensureSeeded();
    const rows = await client.tippingColor.findMany({
      where: includeDeleted ? {} : { isDeleted: false },
      orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
    });
    return rows.map(serializeColor);
  }

  async createColorAdmin(input: {
    color_name: string;
    color_code: string;
    allow_collar?: boolean;
    allow_sleeve?: boolean;
    display_order?: number;
    is_active?: boolean;
  }): Promise<TippingColorDTO> {
    const colorName = normalizeColorName(input.color_name);
    const colorCode = normalizeHex(input.color_code);

    const created = await client.$transaction(async (tx) => {
      const existing = await tx.tippingColor.findMany({
        where: { isDeleted: false, OR: [{ colorCode }, { colorName }] },
      });
      if (existing.some((c) => c.colorCode.toUpperCase() === colorCode)) {
        throw new CustomException({ status: 409, code: "E409", message: "Duplicate HEX colour code" });
      }
      if (existing.some((c) => c.colorName.toLowerCase() === colorName.toLowerCase())) {
        throw new CustomException({ status: 409, code: "E409", message: "Duplicate tipping colour name" });
      }
      return tx.tippingColor.create({
        data: {
          colorName,
          colorCode,
          allowCollar: input.allow_collar ?? true,
          allowSleeve: input.allow_sleeve ?? true,
          displayOrder: Math.trunc(input.display_order ?? 0),
          isActive: input.is_active ?? true,
          isDeleted: false,
        },
      });
    });

    await invalidateTippingCache();
    return serializeColor(created);
  }

  async updateColorAdmin(
    id: bigint,
    input: Partial<TippingColorDTO>
  ): Promise<TippingColorDTO> {
    const updated = await client.$transaction(async (tx) => {
      const existing = await tx.tippingColor.findFirst({ where: { id, isDeleted: false } });
      if (!existing) throw new NotFoundException({ message: "Tipping colour not found" });

      const nextName = input.color_name !== undefined ? normalizeColorName(input.color_name) : existing.colorName;
      const nextCode = input.color_code !== undefined ? normalizeHex(input.color_code) : existing.colorCode;
      const dups = await tx.tippingColor.findMany({
        where: { isDeleted: false, id: { not: id }, OR: [{ colorCode: nextCode }, { colorName: nextName }] },
      });
      if (dups.some((c) => c.colorCode.toUpperCase() === nextCode)) {
        throw new CustomException({ status: 409, code: "E409", message: "Duplicate HEX colour code" });
      }
      if (dups.some((c) => c.colorName.toLowerCase() === nextName.toLowerCase())) {
        throw new CustomException({ status: 409, code: "E409", message: "Duplicate tipping colour name" });
      }

      return tx.tippingColor.update({
        where: { id },
        data: {
          colorName: nextName,
          colorCode: nextCode,
          ...(input.allow_collar !== undefined ? { allowCollar: input.allow_collar } : {}),
          ...(input.allow_sleeve !== undefined ? { allowSleeve: input.allow_sleeve } : {}),
          ...(input.display_order !== undefined ? { displayOrder: Math.trunc(input.display_order) } : {}),
          ...(input.is_active !== undefined ? { isActive: input.is_active } : {}),
        },
      });
    });

    await invalidateTippingCache();
    return serializeColor(updated);
  }

  async softDeleteColorAdmin(id: bigint): Promise<{ id: number; is_deleted: boolean }> {
    const row = await client.tippingColor.findUnique({ where: { id } });
    if (!row || row.isDeleted) throw new NotFoundException({ message: "Tipping colour not found" });
    await client.tippingColor.update({
      where: { id },
      data: { isDeleted: true, isActive: false },
    });
    await invalidateTippingCache();
    return { id: Number(id), is_deleted: true };
  }

  async listProductConfigsAdmin(): Promise<ProductTippingConfigDTO[]> {
    await this.ensureSeeded();
    const [products, existingConfigs] = await Promise.all([
      client.product.findMany({
        where: { deletedAt: null },
        select: { id: true, slug: true, name: true },
        orderBy: { sortOrder: "asc" },
      }),
      client.productTippingConfig.findMany({ include: { product: true } }),
    ]);

    const configMap = new Map(existingConfigs.map((c) => [c.productId, c]));
    const global = await this.getGlobalAdmin();

    const list: ProductTippingConfigDTO[] = [];
    for (const prod of products) {
      const cfg = configMap.get(prod.id);
      if (cfg) {
        list.push(await serializeProductConfig(cfg, prod));
      } else {
        const isPolo = prod.slug.includes("polo") || prod.name.toLowerCase().includes("polo");
        list.push({
          product_id: prod.id,
          product_slug: prod.slug,
          product_name: prod.name,
          tipping_enabled: isPolo,
          single_tipping_enabled: global.single_tipping_enabled,
          double_tipping_enabled: global.double_tipping_enabled,
          collar_tipping_enabled: true,
          collar_tipping_type: "none",
          collar_tipping_colour: global.default_collar_color,
          collar_stripe_thickness: global.default_thickness,
          collar_stripe_spacing: global.default_spacing,
          left_sleeve_tipping_enabled: true,
          left_sleeve_tipping_type: "none",
          left_sleeve_tipping_colour: global.default_left_sleeve_color,
          left_sleeve_stripe_thickness: global.default_thickness,
          left_sleeve_stripe_spacing: global.default_spacing,
          right_sleeve_tipping_enabled: true,
          right_sleeve_tipping_type: "none",
          right_sleeve_tipping_colour: global.default_right_sleeve_color,
          right_sleeve_stripe_thickness: global.default_thickness,
          right_sleeve_stripe_spacing: global.default_spacing,
          sync_both_sleeves: false,
          sync_front_back: true,
          allowed_color_ids: null,
          overlay_assets: {},
          logo_config: { ...DEFAULT_LOGO_CONFIG },
          embroidery_min_qty_override: null,
          mockup_override_config: { ...DEFAULT_PRODUCT_MOCKUP_OVERRIDE },
          thickness_min: 2,
          thickness_max: 9,
          is_published: true,
        });
      }
    }
    return list;
  }

  async upsertProductConfigAdmin(
    productIdOrSlug: string,
    input: Partial<ProductTippingConfigDTO>
  ): Promise<ProductTippingConfigDTO> {
    const product = await this.resolveProduct(productIdOrSlug);
    if (!product) {
      throw new NotFoundException({ message: "Product not found" });
    }

    const row = await client.productTippingConfig.upsert({
      where: { productId: product.id },
      update: {
        ...(input.tipping_enabled !== undefined ? { tippingEnabled: input.tipping_enabled } : {}),
        ...(input.single_tipping_enabled !== undefined ? { singleTippingEnabled: input.single_tipping_enabled } : {}),
        ...(input.double_tipping_enabled !== undefined ? { doubleTippingEnabled: input.double_tipping_enabled } : {}),
        ...(input.collar_tipping_enabled !== undefined ? { collarTippingEnabled: input.collar_tipping_enabled } : {}),
        ...(input.collar_tipping_type !== undefined ? { collarTippingType: input.collar_tipping_type } : {}),
        ...(input.collar_tipping_colour !== undefined ? { collarTippingColour: normalizeHex(input.collar_tipping_colour) } : {}),
        ...(input.collar_stripe_thickness !== undefined ? { collarStripeThickness: input.collar_stripe_thickness } : {}),
        ...(input.collar_stripe_spacing !== undefined ? { collarStripeSpacing: input.collar_stripe_spacing } : {}),
        ...(input.left_sleeve_tipping_enabled !== undefined ? { leftSleeveTippingEnabled: input.left_sleeve_tipping_enabled } : {}),
        ...(input.left_sleeve_tipping_type !== undefined ? { leftSleeveTippingType: input.left_sleeve_tipping_type } : {}),
        ...(input.left_sleeve_tipping_colour !== undefined ? { leftSleeveTippingColour: normalizeHex(input.left_sleeve_tipping_colour) } : {}),
        ...(input.left_sleeve_stripe_thickness !== undefined ? { leftSleeveStripeThickness: input.left_sleeve_stripe_thickness } : {}),
        ...(input.left_sleeve_stripe_spacing !== undefined ? { leftSleeveStripeSpacing: input.left_sleeve_stripe_spacing } : {}),
        ...(input.right_sleeve_tipping_enabled !== undefined ? { rightSleeveTippingEnabled: input.right_sleeve_tipping_enabled } : {}),
        ...(input.right_sleeve_tipping_type !== undefined ? { rightSleeveTippingType: input.right_sleeve_tipping_type } : {}),
        ...(input.right_sleeve_tipping_colour !== undefined ? { rightSleeveTippingColour: normalizeHex(input.right_sleeve_tipping_colour) } : {}),
        ...(input.right_sleeve_stripe_thickness !== undefined ? { rightSleeveStripeThickness: input.right_sleeve_stripe_thickness } : {}),
        ...(input.right_sleeve_stripe_spacing !== undefined ? { rightSleeveStripeSpacing: input.right_sleeve_stripe_spacing } : {}),
        ...(input.sync_both_sleeves !== undefined ? { syncBothSleeves: input.sync_both_sleeves } : {}),
        ...(input.sync_front_back !== undefined ? { syncFrontBack: input.sync_front_back } : {}),
        ...(input.allowed_color_ids !== undefined
          ? { allowedColorIds: input.allowed_color_ids as unknown as Prisma.InputJsonValue }
          : {}),
        ...(input.overlay_assets !== undefined
          ? { overlayAssets: input.overlay_assets as unknown as Prisma.InputJsonValue }
          : {}),
        ...(input.logo_config !== undefined
          ? { logoConfig: normalizeLogoConfig(input.logo_config) as unknown as Prisma.InputJsonValue }
          : {}),
        ...(input.embroidery_min_qty_override !== undefined
          ? {
              embroideryMinQtyOverride:
                input.embroidery_min_qty_override === null
                  ? null
                  : Math.max(0, Math.trunc(Number(input.embroidery_min_qty_override))),
            }
          : {}),
        ...(input.mockup_override_config !== undefined
          ? {
              mockupOverrideConfig: normalizeProductMockupOverride(
                input.mockup_override_config
              ) as unknown as Prisma.InputJsonValue,
            }
          : {}),
        ...(input.thickness_min !== undefined ? { thicknessMin: input.thickness_min } : {}),
        ...(input.thickness_max !== undefined ? { thicknessMax: input.thickness_max } : {}),
        ...(input.is_published !== undefined ? { isPublished: input.is_published } : {}),
      },
      create: {
        productId: product.id,
        tippingEnabled: input.tipping_enabled ?? true,
        singleTippingEnabled: input.single_tipping_enabled ?? true,
        doubleTippingEnabled: input.double_tipping_enabled ?? true,
        collarTippingEnabled: input.collar_tipping_enabled ?? true,
        collarTippingType: input.collar_tipping_type ?? "none",
        collarTippingColour: normalizeHex(input.collar_tipping_colour || "#FFFFFF"),
        collarStripeThickness: input.collar_stripe_thickness ?? 4,
        collarStripeSpacing: input.collar_stripe_spacing ?? 8,
        leftSleeveTippingEnabled: input.left_sleeve_tipping_enabled ?? true,
        leftSleeveTippingType: input.left_sleeve_tipping_type ?? "none",
        leftSleeveTippingColour: normalizeHex(input.left_sleeve_tipping_colour || "#FFFFFF"),
        leftSleeveStripeThickness: input.left_sleeve_stripe_thickness ?? 4,
        leftSleeveStripeSpacing: input.left_sleeve_stripe_spacing ?? 8,
        rightSleeveTippingEnabled: input.right_sleeve_tipping_enabled ?? true,
        rightSleeveTippingType: input.right_sleeve_tipping_type ?? "none",
        rightSleeveTippingColour: normalizeHex(input.right_sleeve_tipping_colour || "#FFFFFF"),
        rightSleeveStripeThickness: input.right_sleeve_stripe_thickness ?? 4,
        rightSleeveStripeSpacing: input.right_sleeve_stripe_spacing ?? 8,
        syncBothSleeves: input.sync_both_sleeves ?? false,
        syncFrontBack: input.sync_front_back ?? true,
        ...(input.allowed_color_ids !== undefined
          ? { allowedColorIds: input.allowed_color_ids as unknown as Prisma.InputJsonValue }
          : {}),
        ...(input.overlay_assets !== undefined
          ? { overlayAssets: input.overlay_assets as unknown as Prisma.InputJsonValue }
          : {}),
        ...(input.logo_config !== undefined
          ? { logoConfig: normalizeLogoConfig(input.logo_config) as unknown as Prisma.InputJsonValue }
          : {}),
        embroideryMinQtyOverride:
          input.embroidery_min_qty_override !== undefined && input.embroidery_min_qty_override !== null
            ? Math.max(0, Math.trunc(Number(input.embroidery_min_qty_override)))
            : null,
        ...(input.mockup_override_config !== undefined
          ? {
              mockupOverrideConfig: normalizeProductMockupOverride(
                input.mockup_override_config
              ) as unknown as Prisma.InputJsonValue,
            }
          : {}),
        thicknessMin: input.thickness_min ?? 2,
        thicknessMax: input.thickness_max ?? 9,
        isPublished: input.is_published ?? true,
      },
    });

    await invalidateTippingCache();
    return serializeProductConfig(row, product);
  }

  async uploadSharedMockupModelAsset(
    scope: "global" | string,
    viewType: "front" | "back" | "left" | "right",
    fileBuffer: Buffer,
    claimedMime = "",
    fileName = "model.png"
  ): Promise<{ url: string; s3Key: string }> {
    const validated = await validateLogoImageBuffer(fileBuffer, claimedMime, fileName);
    const safeScope = scope === "global" ? "shared" : scope.replace(/[^a-zA-Z0-9_-]+/g, "-");
    const ext = validated.contentType === "image/webp" ? "webp" : "png";
    const s3Key = `teeszone-assets/customization-models/${safeScope}/${viewType}-${Date.now()}.${ext}`;
    if (isS3Configured()) {
      await uploadPrivateS3Object(s3Key, validated.buffer, validated.contentType, "private, max-age=31536000");
    }
    const url = `/api/upload/media/${s3Key}`;

    if (scope === "global") {
      const current = await this.getGlobalAdmin();
      const nextShared: SharedMockupConfigDTO = {
        ...current.shared_mockup_config,
        [`${viewType}_model_url`]: url,
        [`${viewType}_model_key`]: s3Key,
      };
      await this.updateGlobalAdmin({ shared_mockup_config: nextShared });
    } else {
      const product = await this.resolveProduct(scope);
      if (!product) throw new NotFoundException({ message: "Product not found" });
      const existing = await client.productTippingConfig.findUnique({ where: { productId: product.id } });
      const prevOverride = normalizeProductMockupOverride(existing?.mockupOverrideConfig);
      const nextOverride: ProductMockupOverrideDTO = {
        ...prevOverride,
        use_override: true,
        [`${viewType}_model_url`]: url,
        [`${viewType}_model_key`]: s3Key,
      };
      await this.upsertProductConfigAdmin(product.id, { mockup_override_config: nextOverride });
    }

    return { url, s3Key };
  }

  async uploadProductMaskAsset(
    productIdOrSlug: string,
    assetType:
      | "front_mockup"
      | "back_mockup"
      | "front_collar_mask"
      | "back_collar_mask"
      | "left_sleeve_mask"
      | "right_sleeve_mask",
    fileBuffer: Buffer,
    claimedMime = "",
    fileName = "mask.png"
  ): Promise<ProductTippingConfigDTO> {
    const product = await this.resolveProduct(productIdOrSlug);
    if (!product) throw new NotFoundException({ message: "Product not found" });

    const validated = await validateLogoImageBuffer(fileBuffer, claimedMime, fileName);
    const s3Key = buildTippingMaskS3Key(product.slug, assetType);
    if (isS3Configured()) {
      await uploadPrivateS3Object(s3Key, validated.buffer, validated.contentType, "private, max-age=86400");
    }

    const existing = await client.productTippingConfig.findUnique({ where: { productId: product.id } });
    const prevAssets = ((existing?.overlayAssets || {}) as TippingOverlayAssets) || {};

    const keyMap: Record<typeof assetType, keyof TippingOverlayAssets> = {
      front_mockup: "frontMockupKey",
      back_mockup: "backMockupKey",
      front_collar_mask: "frontCollarMaskKey",
      back_collar_mask: "backCollarMaskKey",
      left_sleeve_mask: "leftSleeveMaskKey",
      right_sleeve_mask: "rightSleeveMaskKey",
    };

    const nextAssets: TippingOverlayAssets = {
      ...prevAssets,
      [keyMap[assetType]]: s3Key,
    };

    return this.upsertProductConfigAdmin(product.id, { overlay_assets: nextAssets });
  }

  async streamMaskAsset(
    productIdOrSlug: string,
    assetType: string
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const product = await this.resolveProduct(productIdOrSlug);
    const targetId = product?.id || productIdOrSlug;
    const cfg = await client.productTippingConfig.findUnique({ where: { productId: targetId } });
    const assets = (cfg?.overlayAssets || {}) as Record<string, string | null | undefined>;
    const keyMap: Record<string, string> = {
      front_mockup: "frontMockupKey",
      back_mockup: "backMockupKey",
      front_collar_mask: "frontCollarMaskKey",
      back_collar_mask: "backCollarMaskKey",
      left_sleeve_mask: "leftSleeveMaskKey",
      right_sleeve_mask: "rightSleeveMaskKey",
    };
    const key = assets[keyMap[assetType]];
    if (!key || !isS3Configured()) {
      throw new NotFoundException({ message: "Tipping mask asset not found" });
    }
    const obj = await getS3ObjectBuffer(key);
    if (!obj) throw new NotFoundException({ message: "Mask object missing in S3" });
    return obj;
  }
}

export default new TippingService();
