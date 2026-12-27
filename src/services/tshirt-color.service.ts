import fs from "fs";
import path from "path";
import sharp from "sharp";
import { Prisma } from "@prisma/client";
import defaultColors from "../data/customizationColors.json";
import { BadRequestException } from "../exception/badrequest.exception";
import { CustomException } from "../exception/custom.exception";
import { NotFoundException } from "../exception/notfound.exception";
import logger from "../utils/logger";
import client from "../utils/prisma";
import { cacheGet, cacheInvalidate, cacheSet } from "./cache.service";
import { validateLogoImageBuffer } from "./image-processing.service";
import {
  buildTshirtColorS3Key,
  deleteS3ObjectByKey,
  getPresignedLogoUrl,
  getS3ObjectBuffer,
  isS3Configured,
  s3ObjectExists,
  uploadPrivateS3Object,
} from "./s3.service";

export const TSHIRT_VIEWS = ["front", "back", "left", "right"] as const;
export type TshirtViewType = (typeof TSHIRT_VIEWS)[number];

export const NORMALIZED_CANVAS_SIZE = 1254;
const CACHE_KEY_TSHIRT_ACTIVE = "tshirt-colors:active";
const HEX_REGEX = /^#[0-9A-F]{6}$/;

export const DRIVE_FOUR_VIEW_COLORS = new Set([
  "black",
  "aluminium",
  "arrow-red",
  "beige",
]);

export interface TshirtColorImageDTO {
  id: number;
  tshirt_color_id: number;
  view_type: TshirtViewType;
  s3_object_key: string;
  image_url: string;
  proxy_url: string;
  image_width: number;
  image_height: number;
  is_active: boolean;
}

export interface TshirtColorDTO {
  id: number;
  color_name: string;
  color_slug: string;
  color_code: string;
  display_order: number;
  is_active: boolean;
  is_deleted: boolean;
  views: Record<TshirtViewType, string | null>;
  view_proxies: Record<TshirtViewType, string | null>;
  images: TshirtColorImageDTO[];
  created_at: Date;
  updated_at: Date;
}

let memoryTshirtCache: { data: TshirtColorDTO[]; expiresAt: number } | null = null;
const MEMORY_CACHE_TTL_MS = 15_000;

export async function invalidateTshirtColorCache(): Promise<void> {
  memoryTshirtCache = null;
  await cacheInvalidate();
}

export function normalizeTshirtColorName(raw: string): string {
  const cleaned = String(raw || "").trim().replace(/\s+/g, " ");
  if (cleaned.length < 1 || cleaned.length > 100) {
    throw new BadRequestException({
      message: "Invalid colour name",
      description: "Colour name must be between 1 and 100 characters.",
    });
  }
  return cleaned;
}

export function normalizeTshirtHex(raw: string): string {
  const upper = String(raw || "").trim().toUpperCase();
  if (!HEX_REGEX.test(upper)) {
    throw new BadRequestException({
      message: "Invalid HEX colour code",
      description: "HEX colour code must be in #RRGGBB format (e.g. #D3C2AE).",
    });
  }
  return upper;
}

export function slugifyTshirtColor(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function normalizeTshirtViewPng(
  fileBuffer: Buffer,
  claimedMime = "",
  fileName = "view.png"
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const validated = await validateLogoImageBuffer(fileBuffer, claimedMime, fileName);
  const input = validated.isSvg
    ? sharp(validated.buffer, { density: 220 })
    : sharp(validated.buffer);

  const buffer = await input
    .ensureAlpha()
    .resize({
      width: NORMALIZED_CANVAS_SIZE,
      height: NORMALIZED_CANVAS_SIZE,
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9 })
    .toBuffer();

  return {
    buffer,
    width: NORMALIZED_CANVAS_SIZE,
    height: NORMALIZED_CANVAS_SIZE,
  };
}

async function resolveViewUrls(
  colorId: number,
  colorSlug: string,
  viewType: TshirtViewType,
  s3ObjectKey: string,
  storedImageUrl?: string | null
): Promise<{ imageUrl: string; proxyUrl: string }> {
  const proxyUrl = `/api/tshirt-colors/${colorId}/views/${viewType}/image`;
  if (s3ObjectKey && isS3Configured()) {
    const signed = await getPresignedLogoUrl(s3ObjectKey, 3600);
    if (signed) {
      return { imageUrl: signed, proxyUrl };
    }
  }
  if (storedImageUrl && storedImageUrl.startsWith("http")) {
    return { imageUrl: storedImageUrl, proxyUrl };
  }
  return {
    imageUrl: storedImageUrl || `/customization/tshirts/${colorSlug}/${viewType}.png`,
    proxyUrl,
  };
}

async function serializeTshirtColor(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  row: any,
  onlyActiveViews = false
): Promise<TshirtColorDTO> {
  const id = Number(row.id);
  const imagesRaw = Array.isArray(row.images) ? row.images : [];
  const filteredImages = onlyActiveViews
    ? imagesRaw.filter((img: { isActive: boolean }) => img.isActive)
    : imagesRaw;

  const serializedImages: TshirtColorImageDTO[] = await Promise.all(
    filteredImages.map(async (img: any) => {
      const vt = img.viewType as TshirtViewType;
      const { imageUrl, proxyUrl } = await resolveViewUrls(
        id,
        row.colorSlug,
        vt,
        img.s3ObjectKey,
        img.imageUrl
      );
      return {
        id: Number(img.id),
        tshirt_color_id: Number(img.tshirtColorId),
        view_type: vt,
        s3_object_key: img.s3ObjectKey,
        image_url: imageUrl,
        proxy_url: proxyUrl,
        image_width: Number(img.imageWidth || NORMALIZED_CANVAS_SIZE),
        image_height: Number(img.imageHeight || NORMALIZED_CANVAS_SIZE),
        is_active: Boolean(img.isActive),
      };
    })
  );

  const views: Record<TshirtViewType, string | null> = {
    front: null,
    back: null,
    left: null,
    right: null,
  };
  const viewProxies: Record<TshirtViewType, string | null> = {
    front: null,
    back: null,
    left: null,
    right: null,
  };

  for (const img of serializedImages) {
    if (TSHIRT_VIEWS.includes(img.view_type)) {
      views[img.view_type] = img.image_url;
      viewProxies[img.view_type] = img.proxy_url;
    }
  }

  return {
    id,
    color_name: row.colorName,
    color_slug: row.colorSlug,
    color_code: row.colorCode,
    display_order: Number(row.displayOrder),
    is_active: Boolean(row.isActive),
    is_deleted: Boolean(row.isDeleted),
    views,
    view_proxies: viewProxies,
    images: serializedImages,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

async function assertNoDuplicateTshirtColor(
  tx: Prisma.TransactionClient,
  colorName: string,
  colorSlug: string,
  excludeId?: bigint
): Promise<void> {
  const existing = await tx.tshirtColor.findMany({
    where: {
      isDeleted: false,
      ...(excludeId !== undefined ? { id: { not: excludeId } } : {}),
      OR: [{ colorName }, { colorSlug }],
    },
    select: { id: true, colorName: true, colorSlug: true },
  });

  const dupName = existing.find(
    (c) => c.colorName.toLowerCase() === colorName.toLowerCase() || c.colorSlug === colorSlug
  );
  if (dupName) {
    throw new CustomException({
      status: 409,
      code: "E409",
      message: "Duplicate T-shirt colour",
      description: `Colour "${dupName.colorName}" already exists.`,
    });
  }
}

export async function isColorReferencedByOrders(
  colorName: string,
  colorSlug: string
): Promise<boolean> {
  const [designRef, draftRef, recentOrders] = await Promise.all([
    client.userCustomDesign.findFirst({
      where: { colorName: { equals: colorName } },
      select: { id: true },
    }),
    client.customizationDraft.findFirst({
      where: { colorName: { equals: colorName } },
      select: { id: true },
    }),
    client.userOrder.findMany({
      select: { items: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
  ]);

  if (designRef || draftRef) return true;

  const lowerName = colorName.toLowerCase();
  const lowerSlug = colorSlug.toLowerCase();
  for (const ord of recentOrders) {
    try {
      const json = JSON.stringify(ord.items || []).toLowerCase();
      if (json.includes(lowerName) || json.includes(`tshirt-colors/${lowerSlug}/`)) {
        return true;
      }
    } catch {
      // Ignore serialization issues
    }
  }
  return false;
}

function getSeedDefinitions() {
  const base = (defaultColors as Array<{
    name: string;
    slug: string;
    hex: string;
    s3FrontKey?: string;
    s3BackKey?: string;
    s3FrontUrl?: string;
    s3BackUrl?: string;
    isActive?: boolean;
  }>).map((c) => ({ ...c }));

  if (!base.some((c) => c.slug === "beige")) {
    base.splice(4, 0, {
      name: "Beige",
      slug: "beige",
      hex: "#D3C2AE",
      isActive: true,
    });
  }

  return base.map((c, idx) => {
    const slug = c.slug;
    const isFourViewDrive = DRIVE_FOUR_VIEW_COLORS.has(slug);
    // Use exact sampled fabric HEX for Black/Aluminium/Arrow Red/Beige while preserving user-facing hex if present
    const hexMap: Record<string, string> = {
      black: "#26282D",
      aluminium: "#BEBEBA",
      "arrow-red": "#D12F35",
      beige: "#D3C2AE",
    };

    const views: Array<{ view: TshirtViewType; s3Key: string; fallbackUrl: string }> = isFourViewDrive
      ? TSHIRT_VIEWS.map((view) => ({
          view,
          s3Key: `teeszone-assets/tshirt-colors/${slug}/${view}.png`,
          fallbackUrl: `/customization/tshirts/${slug}/${view}.png`,
        }))
      : [
          {
            view: "front",
            s3Key: c.s3FrontKey || `teeszone/customization/tshirts/${slug}/front.png`,
            fallbackUrl: c.s3FrontUrl || `/customization/tshirts/${slug}/front.png`,
          },
          {
            view: "back",
            s3Key: c.s3BackKey || `teeszone/customization/tshirts/${slug}/back.png`,
            fallbackUrl: c.s3BackUrl || `/customization/tshirts/${slug}/back.png`,
          },
        ];

    return {
      colorName: c.name,
      colorSlug: slug,
      colorCode: normalizeTshirtHex(hexMap[slug] || c.hex),
      displayOrder: idx + 1,
      isActive: c.isActive !== false,
      views,
    };
  });
}

class TshirtColorService {
  async ensureSeededIfEmpty(): Promise<void> {
    const count = await client.tshirtColor.count();
    if (count > 0) {
      // Also ensure Beige and the 4-view keys exist on first upgrade run
      const hasBeige = await client.tshirtColor.findFirst({
        where: { colorSlug: "beige", isDeleted: false },
      });
      if (hasBeige) return;
    }

    const defs = getSeedDefinitions();
    await client.$transaction(async (tx) => {
      for (const def of defs) {
        let colorRow = await tx.tshirtColor.findFirst({
          where: { colorSlug: def.colorSlug, isDeleted: false },
        });
        if (!colorRow) {
          colorRow = await tx.tshirtColor.create({
            data: {
              colorName: def.colorName,
              colorSlug: def.colorSlug,
              colorCode: def.colorCode,
              displayOrder: def.displayOrder,
              isActive: def.isActive,
              isDeleted: false,
            },
          });
        }
        for (const v of def.views) {
          await tx.tshirtColorImage.upsert({
            where: {
              tshirtColorId_viewType: {
                tshirtColorId: colorRow.id,
                viewType: v.view,
              },
            },
            update: DRIVE_FOUR_VIEW_COLORS.has(def.colorSlug)
              ? {
                  s3ObjectKey: v.s3Key,
                  imageUrl: v.fallbackUrl,
                  imageWidth: NORMALIZED_CANVAS_SIZE,
                  imageHeight: NORMALIZED_CANVAS_SIZE,
                  isActive: true,
                }
              : {},
            create: {
              tshirtColorId: colorRow.id,
              viewType: v.view,
              s3ObjectKey: v.s3Key,
              imageUrl: v.fallbackUrl,
              imageWidth: NORMALIZED_CANVAS_SIZE,
              imageHeight: NORMALIZED_CANVAS_SIZE,
              isActive: true,
            },
          });
        }
      }
    });
    logger.info("Seeded/synchronized tshirt_colors and 4-view tshirt_color_images");
  }

  async listActiveColors(): Promise<TshirtColorDTO[]> {
    if (memoryTshirtCache && memoryTshirtCache.expiresAt > Date.now()) {
      return memoryTshirtCache.data;
    }

    const cached = await cacheGet<TshirtColorDTO[]>(CACHE_KEY_TSHIRT_ACTIVE);
    if (cached && cached.length > 0) {
      memoryTshirtCache = { data: cached, expiresAt: Date.now() + MEMORY_CACHE_TTL_MS };
      return cached;
    }

    await this.ensureSeededIfEmpty();

    const rows = await client.tshirtColor.findMany({
      where: { isActive: true, isDeleted: false },
      include: { images: true },
      orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
    });

    const formatted = await Promise.all(rows.map((r) => serializeTshirtColor(r, true)));
    memoryTshirtCache = { data: formatted, expiresAt: Date.now() + MEMORY_CACHE_TTL_MS };
    await cacheSet(CACHE_KEY_TSHIRT_ACTIVE, formatted);
    return formatted;
  }

  async getColorViews(id: bigint): Promise<TshirtColorDTO> {
    await this.ensureSeededIfEmpty();
    const row = await client.tshirtColor.findFirst({
      where: { id, isDeleted: false, isActive: true },
      include: { images: true },
    });
    if (!row) {
      throw new NotFoundException({ message: "T-shirt colour not found" });
    }
    return serializeTshirtColor(row, true);
  }

  async getSingleView(id: bigint, view: TshirtViewType): Promise<TshirtColorImageDTO> {
    const color = await this.getColorViews(id);
    const img = color.images.find((i) => i.view_type === view && i.is_active);
    if (!img) {
      throw new NotFoundException({ message: `Image for view "${view}" not found` });
    }
    return img;
  }

  async getViewImageBuffer(
    id: bigint,
    view: TshirtViewType
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const row = await client.tshirtColor.findFirst({
      where: { id, isDeleted: false },
      include: { images: { where: { viewType: view } } },
    });
    if (!row || !row.images[0]) {
      throw new NotFoundException({ message: "T-shirt view image not found" });
    }
    const img = row.images[0];

    if (img.s3ObjectKey && isS3Configured()) {
      try {
        const obj = await getS3ObjectBuffer(img.s3ObjectKey);
        if (obj?.buffer) return obj;
      } catch (err) {
        logger.warn({ err, key: img.s3ObjectKey }, "Failed to fetch S3 T-shirt view, checking fallback");
      }
    }

    // Fallback to frontend public local copy in dev if S3 unreachable
    const localCandidate = path.resolve(
      process.cwd(),
      "../../frontend/public/customization/tshirts",
      row.colorSlug,
      `${view}.png`
    );
    if (fs.existsSync(localCandidate)) {
      return {
        buffer: fs.readFileSync(localCandidate),
        contentType: "image/png",
      };
    }

    throw new NotFoundException({ message: "View image binary is unavailable" });
  }

  async listAllAdmin(includeDeleted = false): Promise<TshirtColorDTO[]> {
    await this.ensureSeededIfEmpty();
    const rows = await client.tshirtColor.findMany({
      where: includeDeleted ? {} : { isDeleted: false },
      include: { images: true },
      orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
    });
    return Promise.all(rows.map((r) => serializeTshirtColor(r, false)));
  }

  async createColorWithViews(input: {
    color_name: string;
    color_code: string;
    display_order?: number;
    is_active?: boolean;
    viewFiles: Partial<
      Record<TshirtViewType, { buffer: Buffer; mimetype?: string; filename?: string }>
    >;
  }): Promise<TshirtColorDTO> {
    const colorName = normalizeTshirtColorName(input.color_name);
    const colorSlug = slugifyTshirtColor(colorName);
    const colorCode = normalizeTshirtHex(input.color_code);
    const displayOrder =
      typeof input.display_order === "number" && Number.isFinite(input.display_order)
        ? Math.trunc(input.display_order)
        : 0;
    const isActive = input.is_active ?? true;

    if (isActive) {
      const missing = TSHIRT_VIEWS.filter((v) => !input.viewFiles[v]?.buffer);
      if (missing.length > 0) {
        throw new BadRequestException({
          message: "All four view images are required before activating a colour",
          description: `Missing views: ${missing.join(", ")}`,
        });
      }
    }

    // Validate & normalize all uploaded view PNGs before transaction/S3 upload
    const preparedViews: Array<{
      view: TshirtViewType;
      buffer: Buffer;
      width: number;
      height: number;
      s3Key: string;
    }> = [];

    for (const view of TSHIRT_VIEWS) {
      const file = input.viewFiles[view];
      if (!file?.buffer) continue;
      const normalized = await normalizeTshirtViewPng(
        file.buffer,
        file.mimetype || "image/png",
        file.filename || `${view}.png`
      );
      preparedViews.push({
        view,
        buffer: normalized.buffer,
        width: normalized.width,
        height: normalized.height,
        s3Key: buildTshirtColorS3Key(colorSlug, view, true),
      });
    }

    // Upload images to S3
    if (isS3Configured()) {
      for (const item of preparedViews) {
        await uploadPrivateS3Object(item.s3Key, item.buffer, "image/png", "private, max-age=86400");
      }
    }

    const createdId = await client.$transaction(async (tx) => {
      await assertNoDuplicateTshirtColor(tx, colorName, colorSlug);
      const color = await tx.tshirtColor.create({
        data: {
          colorName,
          colorSlug,
          colorCode,
          displayOrder,
          isActive,
          isDeleted: false,
        },
      });
      for (const item of preparedViews) {
        await tx.tshirtColorImage.create({
          data: {
            tshirtColorId: color.id,
            viewType: item.view,
            s3ObjectKey: item.s3Key,
            imageUrl: `/api/tshirt-colors/${Number(color.id)}/views/${item.view}/image`,
            imageWidth: item.width,
            imageHeight: item.height,
            isActive: true,
          },
        });
      }
      return color.id;
    });

    await invalidateTshirtColorCache();
    const row = await client.tshirtColor.findUnique({
      where: { id: createdId },
      include: { images: true },
    });
    return serializeTshirtColor(row, false);
  }

  async updateColor(
    id: bigint,
    input: {
      color_name?: string;
      color_code?: string;
      display_order?: number;
      is_active?: boolean;
    }
  ): Promise<TshirtColorDTO> {
    const updatedId = await client.$transaction(async (tx) => {
      const existing = await tx.tshirtColor.findFirst({
        where: { id, isDeleted: false },
        include: { images: true },
      });
      if (!existing) {
        throw new NotFoundException({ message: "T-shirt colour not found" });
      }

      const nextName =
        input.color_name !== undefined
          ? normalizeTshirtColorName(input.color_name)
          : existing.colorName;
      const nextSlug =
        input.color_name !== undefined ? slugifyTshirtColor(nextName) : existing.colorSlug;
      const nextCode =
        input.color_code !== undefined ? normalizeTshirtHex(input.color_code) : existing.colorCode;
      const nextOrder =
        input.display_order !== undefined
          ? Math.trunc(input.display_order)
          : existing.displayOrder;
      const nextActive =
        input.is_active !== undefined ? Boolean(input.is_active) : existing.isActive;

      if (nextActive) {
        const activeViews = new Set(
          existing.images.filter((i) => i.isActive).map((i) => i.viewType)
        );
        const missing = TSHIRT_VIEWS.filter((v) => !activeViews.has(v));
        if (missing.length > 0) {
          throw new BadRequestException({
            message: "All four view images are required to activate this colour",
            description: `Upload missing views first: ${missing.join(", ")}`,
          });
        }
      }

      await assertNoDuplicateTshirtColor(tx, nextName, nextSlug, id);

      await tx.tshirtColor.update({
        where: { id },
        data: {
          colorName: nextName,
          colorSlug: nextSlug,
          colorCode: nextCode,
          displayOrder: nextOrder,
          isActive: nextActive,
        },
      });
      return id;
    });

    await invalidateTshirtColorCache();
    const row = await client.tshirtColor.findUnique({
      where: { id: updatedId },
      include: { images: true },
    });
    return serializeTshirtColor(row, false);
  }

  async toggleStatus(id: bigint, isActive: boolean): Promise<TshirtColorDTO> {
    return this.updateColor(id, { is_active: isActive });
  }

  async replaceViewImage(
    id: bigint,
    view: TshirtViewType,
    fileBuffer: Buffer,
    claimedMime = "",
    fileName = "view.png"
  ): Promise<TshirtColorImageDTO> {
    const color = await client.tshirtColor.findFirst({
      where: { id, isDeleted: false },
      include: { images: { where: { viewType: view } } },
    });
    if (!color) {
      throw new NotFoundException({ message: "T-shirt colour not found" });
    }

    const normalized = await normalizeTshirtViewPng(fileBuffer, claimedMime, fileName);
    const newS3Key = buildTshirtColorS3Key(color.colorSlug, view, true);

    if (isS3Configured()) {
      await uploadPrivateS3Object(
        newS3Key,
        normalized.buffer,
        "image/png",
        "private, max-age=86400"
      );
    }

    const prevImg = color.images[0] || null;
    const prevKey = prevImg?.s3ObjectKey || null;
    const olderBackupKey = prevImg?.backupS3Key || null;

    const updatedImg = await client.$transaction(async (tx) => {
      return tx.tshirtColorImage.upsert({
        where: {
          tshirtColorId_viewType: { tshirtColorId: id, viewType: view },
        },
        update: {
          s3ObjectKey: newS3Key,
          backupS3Key: prevKey || olderBackupKey,
          imageUrl: `/api/tshirt-colors/${Number(id)}/views/${view}/image`,
          imageWidth: normalized.width,
          imageHeight: normalized.height,
          isActive: true,
        },
        create: {
          tshirtColorId: id,
          viewType: view,
          s3ObjectKey: newS3Key,
          imageUrl: `/api/tshirt-colors/${Number(id)}/views/${view}/image`,
          imageWidth: normalized.width,
          imageHeight: normalized.height,
          isActive: true,
        },
      });
    });

    // Clean up stale secondary backup only if obsolete and unreferenced in placed orders
    if (olderBackupKey && olderBackupKey !== prevKey) {
      const referenced = await isColorReferencedByOrders(color.colorName, color.colorSlug);
      if (!referenced && (await s3ObjectExists(olderBackupKey))) {
        void deleteS3ObjectByKey(olderBackupKey);
      }
    }

    await invalidateTshirtColorCache();
    const { imageUrl, proxyUrl } = await resolveViewUrls(
      Number(id),
      color.colorSlug,
      view,
      updatedImg.s3ObjectKey,
      updatedImg.imageUrl
    );
    return {
      id: Number(updatedImg.id),
      tshirt_color_id: Number(updatedImg.tshirtColorId),
      view_type: view,
      s3_object_key: updatedImg.s3ObjectKey,
      image_url: imageUrl,
      proxy_url: proxyUrl,
      image_width: updatedImg.imageWidth,
      image_height: updatedImg.imageHeight,
      is_active: updatedImg.isActive,
    };
  }

  async deleteViewImage(id: bigint, view: TshirtViewType): Promise<{ deleted: boolean }> {
    const color = await client.tshirtColor.findFirst({
      where: { id, isDeleted: false },
      include: { images: { where: { viewType: view } } },
    });
    if (!color || !color.images[0]) {
      return { deleted: true };
    }

    const img = color.images[0];
    const hasOrders = await isColorReferencedByOrders(color.colorName, color.colorSlug);

    await client.$transaction(async (tx) => {
      if (hasOrders) {
        await tx.tshirtColorImage.update({
          where: { id: img.id },
          data: { isActive: false },
        });
      } else {
        await tx.tshirtColorImage.delete({ where: { id: img.id } });
      }
      // If active colour loses a required view, mark inactive
      if (color.isActive) {
        await tx.tshirtColor.update({
          where: { id },
          data: { isActive: false },
        });
      }
    });

    if (!hasOrders && img.s3ObjectKey && img.s3ObjectKey.startsWith("teeszone-assets/tshirt-colors/")) {
      void deleteS3ObjectByKey(img.s3ObjectKey);
    }

    await invalidateTshirtColorCache();
    return { deleted: true };
  }

  async softDeleteColor(
    id: bigint
  ): Promise<{ id: number; is_deleted: boolean; is_active: boolean; preservedForOrders: boolean }> {
    const color = await client.tshirtColor.findUnique({
      where: { id },
      include: { images: true },
    });
    if (!color || color.isDeleted) {
      throw new NotFoundException({ message: "T-shirt colour not found" });
    }

    const hasOrders = await isColorReferencedByOrders(color.colorName, color.colorSlug);

    const row = await client.$transaction(async (tx) => {
      const updated = await tx.tshirtColor.update({
        where: { id },
        data: { isDeleted: true, isActive: false },
      });
      await tx.tshirtColorImage.updateMany({
        where: { tshirtColorId: id },
        data: { isActive: false },
      });
      return updated;
    });

    if (!hasOrders) {
      for (const img of color.images) {
        if (img.s3ObjectKey && img.s3ObjectKey.startsWith("teeszone-assets/tshirt-colors/")) {
          void deleteS3ObjectByKey(img.s3ObjectKey);
        }
        if (img.backupS3Key && img.backupS3Key.startsWith("teeszone-assets/tshirt-colors/")) {
          void deleteS3ObjectByKey(img.backupS3Key);
        }
      }
    }

    await invalidateTshirtColorCache();
    return {
      id: Number(row.id),
      is_deleted: row.isDeleted,
      is_active: row.isActive,
      preservedForOrders: hasOrders,
    };
  }
}

export default new TshirtColorService();
