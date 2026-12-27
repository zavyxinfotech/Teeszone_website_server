import { Prisma } from "@prisma/client";
import { BadRequestException } from "../exception/badrequest.exception";
import { CustomException } from "../exception/custom.exception";
import { NotFoundException } from "../exception/notfound.exception";
import logger from "../utils/logger";
import client from "../utils/prisma";
import { cacheGet, cacheInvalidate, cacheSet } from "./cache.service";

export interface CustomerLogoColorDTO {
  id: number;
  color_name: string;
  color_code: string;
  display_order: number;
}

export interface AdminLogoColorDTO extends CustomerLogoColorDTO {
  is_active: boolean;
  is_deleted: boolean;
  created_at: Date;
  updated_at: Date;
}

export const INITIAL_SEED_LOGO_COLORS: Array<{
  color_name: string;
  color_code: string;
  display_order: number;
}> = [
  { color_name: "Red", color_code: "#B00020", display_order: 1 },
  { color_name: "Blue", color_code: "#1565C0", display_order: 2 },
  { color_name: "Green", color_code: "#008000", display_order: 3 },
  { color_name: "Black", color_code: "#000000", display_order: 4 },
  { color_name: "White", color_code: "#FFFFFF", display_order: 5 },
  { color_name: "Orange", color_code: "#FF9800", display_order: 6 },
  { color_name: "Purple", color_code: "#800080", display_order: 7 },
  { color_name: "Yellow", color_code: "#FFC107", display_order: 8 },
  { color_name: "Cyan", color_code: "#00BCD4", display_order: 9 },
  { color_name: "Pink", color_code: "#FF69B4", display_order: 10 },
  { color_name: "Grey", color_code: "#808080", display_order: 11 },
  { color_name: "Brown", color_code: "#795548", display_order: 12 },
];

const CACHE_KEY_ACTIVE = "logo-colors:active";
const HEX_REGEX = /^#[0-9A-F]{6}$/;

let memoryActiveCache: { data: CustomerLogoColorDTO[]; expiresAt: number } | null = null;
const MEMORY_CACHE_TTL_MS = 15_000;

export async function invalidateLogoColorCache(): Promise<void> {
  memoryActiveCache = null;
  await cacheInvalidate();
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

export function normalizeHexCode(raw: string): string {
  const upper = String(raw || "").trim().toUpperCase();
  if (!HEX_REGEX.test(upper)) {
    throw new BadRequestException({
      message: "Invalid HEX colour code",
      description: "HEX colour code must be in #RRGGBB format (e.g. #B00020).",
    });
  }
  return upper;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function serializeCustomerColor(row: any): CustomerLogoColorDTO {
  return {
    id: Number(row.id),
    color_name: row.colorName,
    color_code: row.colorCode,
    display_order: Number(row.displayOrder),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function serializeAdminColor(row: any): AdminLogoColorDTO {
  return {
    id: Number(row.id),
    color_name: row.colorName,
    color_code: row.colorCode,
    display_order: Number(row.displayOrder),
    is_active: Boolean(row.isActive),
    is_deleted: Boolean(row.isDeleted),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

async function assertNoDuplicateColor(
  tx: Prisma.TransactionClient,
  colorName: string,
  colorCode: string,
  excludeId?: bigint
): Promise<void> {
  const existingRows = await tx.logoColor.findMany({
    where: {
      isDeleted: false,
      ...(excludeId !== undefined ? { id: { not: excludeId } } : {}),
      OR: [{ colorCode }, { colorName }],
    },
    select: { id: true, colorName: true, colorCode: true },
  });

  const duplicateCode = existingRows.find(
    (r) => r.colorCode.toUpperCase() === colorCode.toUpperCase()
  );
  if (duplicateCode) {
    throw new CustomException({
      status: 409,
      code: "E409",
      message: "Duplicate HEX colour code",
      description: `Colour "${duplicateCode.colorName}" already uses ${colorCode}.`,
    });
  }

  const duplicateName = existingRows.find(
    (r) => r.colorName.toLowerCase() === colorName.toLowerCase()
  );
  if (duplicateName) {
    throw new CustomException({
      status: 409,
      code: "E409",
      message: "Duplicate colour name",
      description: `Colour name "${duplicateName.colorName}" already exists.`,
    });
  }
}

class LogoColorService {
  async ensureSeededIfEmpty(): Promise<void> {
    const count = await client.logoColor.count();
    if (count > 0) return;

    await client.$transaction(async (tx) => {
      const innerCount = await tx.logoColor.count();
      if (innerCount > 0) return;
      await tx.logoColor.createMany({
        data: INITIAL_SEED_LOGO_COLORS.map((c) => ({
          colorName: c.color_name,
          colorCode: c.color_code,
          displayOrder: c.display_order,
          isActive: true,
          isDeleted: false,
        })),
      });
    });
    logger.info("Seeded 12 default logo_colors records");
  }

  async listActiveColors(): Promise<CustomerLogoColorDTO[]> {
    if (memoryActiveCache && memoryActiveCache.expiresAt > Date.now()) {
      return memoryActiveCache.data;
    }

    const cached = await cacheGet<CustomerLogoColorDTO[]>(CACHE_KEY_ACTIVE);
    if (cached && cached.length >= 0) {
      memoryActiveCache = { data: cached, expiresAt: Date.now() + MEMORY_CACHE_TTL_MS };
      return cached;
    }

    await this.ensureSeededIfEmpty();

    const rows = await client.logoColor.findMany({
      where: { isActive: true, isDeleted: false },
      orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
    });

    const formatted = rows.map(serializeCustomerColor);
    memoryActiveCache = { data: formatted, expiresAt: Date.now() + MEMORY_CACHE_TTL_MS };
    await cacheSet(CACHE_KEY_ACTIVE, formatted);
    return formatted;
  }

  async listAllColorsAdmin(includeDeleted = false): Promise<AdminLogoColorDTO[]> {
    await this.ensureSeededIfEmpty();
    const rows = await client.logoColor.findMany({
      where: includeDeleted ? {} : { isDeleted: false },
      orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
    });
    return rows.map(serializeAdminColor);
  }

  async createColor(input: {
    color_name: string;
    color_code: string;
    display_order?: number;
    is_active?: boolean;
  }): Promise<AdminLogoColorDTO> {
    const colorName = normalizeColorName(input.color_name);
    const colorCode = normalizeHexCode(input.color_code);
    const displayOrder =
      typeof input.display_order === "number" && Number.isFinite(input.display_order)
        ? Math.trunc(input.display_order)
        : 0;
    const isActive = input.is_active ?? true;

    const created = await client.$transaction(async (tx) => {
      await assertNoDuplicateColor(tx, colorName, colorCode);
      return tx.logoColor.create({
        data: {
          colorName,
          colorCode,
          displayOrder,
          isActive,
          isDeleted: false,
        },
      });
    });

    await invalidateLogoColorCache();
    return serializeAdminColor(created);
  }

  async updateColor(
    id: bigint,
    input: {
      color_name?: string;
      color_code?: string;
      display_order?: number;
      is_active?: boolean;
    }
  ): Promise<AdminLogoColorDTO> {
    const updated = await client.$transaction(async (tx) => {
      const existing = await tx.logoColor.findFirst({
        where: { id, isDeleted: false },
      });
      if (!existing) {
        throw new NotFoundException({ message: "Logo colour not found" });
      }

      const nextName =
        input.color_name !== undefined ? normalizeColorName(input.color_name) : existing.colorName;
      const nextCode =
        input.color_code !== undefined ? normalizeHexCode(input.color_code) : existing.colorCode;
      const nextOrder =
        input.display_order !== undefined ? Math.trunc(input.display_order) : existing.displayOrder;
      const nextActive = input.is_active !== undefined ? Boolean(input.is_active) : existing.isActive;

      await assertNoDuplicateColor(tx, nextName, nextCode, id);

      return tx.logoColor.update({
        where: { id },
        data: {
          colorName: nextName,
          colorCode: nextCode,
          displayOrder: nextOrder,
          isActive: nextActive,
        },
      });
    });

    await invalidateLogoColorCache();
    return serializeAdminColor(updated);
  }

  async toggleColorStatus(id: bigint, isActive: boolean): Promise<AdminLogoColorDTO> {
    const updated = await client.$transaction(async (tx) => {
      const existing = await tx.logoColor.findFirst({
        where: { id, isDeleted: false },
      });
      if (!existing) {
        throw new NotFoundException({ message: "Logo colour not found" });
      }

      return tx.logoColor.update({
        where: { id },
        data: { isActive: Boolean(isActive) },
      });
    });

    await invalidateLogoColorCache();
    return serializeAdminColor(updated);
  }

  async softDeleteColor(id: bigint): Promise<{ id: number; is_deleted: boolean; is_active: boolean }> {
    const result = await client.$transaction(async (tx) => {
      const existing = await tx.logoColor.findUnique({ where: { id } });
      if (!existing || existing.isDeleted) {
        throw new NotFoundException({ message: "Logo colour not found" });
      }

      // Soft-delete and deactivate so historical orders and logo_assets references remain intact
      const row = await tx.logoColor.update({
        where: { id },
        data: {
          isDeleted: true,
          isActive: false,
        },
      });

      return {
        id: Number(row.id),
        is_deleted: row.isDeleted,
        is_active: row.isActive,
      };
    });

    await invalidateLogoColorCache();
    return result;
  }
}

export default new LogoColorService();
