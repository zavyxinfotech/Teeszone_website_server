import { BadRequestException } from "../exception/badrequest.exception";
import { NotFoundException } from "../exception/notfound.exception";
import logger from "../utils/logger";
import client from "../utils/prisma";
import { cacheGet, cacheInvalidate, cacheSet } from "./cache.service";

export const FONT_CATEGORIES = [
  "Sans-serif",
  "Serif",
  "Display",
  "Script",
  "Monospace",
] as const;

export type FontCategory = (typeof FONT_CATEGORIES)[number];

export interface CustomizationFontDTO {
  id: number;
  font_name: string;
  category: FontCategory;
  css_stack: string;
  font_source: "system" | "google" | "custom_url";
  google_family: string | null;
  font_file_url: string | null;
  preview_sample: string;
  display_order: number;
  is_active: boolean;
  is_deleted: boolean;
}

const CACHE_KEY_ACTIVE_FONTS = "customization:fonts:active";
let memFontsCache: { data: CustomizationFontDTO[]; expiresAt: number } | null = null;
let seededFonts = false;

export const INITIAL_CUSTOMIZATION_FONTS: Array<{
  font_name: string;
  category: FontCategory;
  css_stack: string;
  font_source: "system" | "google" | "custom_url";
  google_family: string | null;
  display_order: number;
}> = [
  // A. Sans-serif (15)
  { font_name: "Arial", category: "Sans-serif", css_stack: "Arial, Helvetica, sans-serif", font_source: "system", google_family: null, display_order: 1 },
  { font_name: "Helvetica", category: "Sans-serif", css_stack: "Helvetica, Arial, sans-serif", font_source: "system", google_family: null, display_order: 2 },
  { font_name: "Inter", category: "Sans-serif", css_stack: "'Inter', sans-serif", font_source: "google", google_family: "Inter:wght@400;600;700", display_order: 3 },
  { font_name: "Roboto", category: "Sans-serif", css_stack: "'Roboto', sans-serif", font_source: "google", google_family: "Roboto:ital,wght@0,400;0,700;1,400", display_order: 4 },
  { font_name: "Open Sans", category: "Sans-serif", css_stack: "'Open Sans', sans-serif", font_source: "google", google_family: "Open+Sans:ital,wght@0,400;0,700;1,400", display_order: 5 },
  { font_name: "Lato", category: "Sans-serif", css_stack: "'Lato', sans-serif", font_source: "google", google_family: "Lato:ital,wght@0,400;0,700;1,400", display_order: 6 },
  { font_name: "Montserrat", category: "Sans-serif", css_stack: "'Montserrat', sans-serif", font_source: "google", google_family: "Montserrat:ital,wght@0,400;0,700;1,400", display_order: 7 },
  { font_name: "Poppins", category: "Sans-serif", css_stack: "'Poppins', sans-serif", font_source: "google", google_family: "Poppins:ital,wght@0,400;0,700;1,400", display_order: 8 },
  { font_name: "Nunito", category: "Sans-serif", css_stack: "'Nunito', sans-serif", font_source: "google", google_family: "Nunito:wght@400;700", display_order: 9 },
  { font_name: "Raleway", category: "Sans-serif", css_stack: "'Raleway', sans-serif", font_source: "google", google_family: "Raleway:wght@400;700", display_order: 10 },
  { font_name: "Ubuntu", category: "Sans-serif", css_stack: "'Ubuntu', sans-serif", font_source: "google", google_family: "Ubuntu:ital,wght@0,400;0,700;1,400", display_order: 11 },
  { font_name: "Oswald", category: "Sans-serif", css_stack: "'Oswald', sans-serif", font_source: "google", google_family: "Oswald:wght@400;600;700", display_order: 12 },
  { font_name: "Bebas Neue", category: "Sans-serif", css_stack: "'Bebas Neue', sans-serif", font_source: "google", google_family: "Bebas+Neue", display_order: 13 },
  { font_name: "Archivo", category: "Sans-serif", css_stack: "'Archivo', sans-serif", font_source: "google", google_family: "Archivo:wght@400;700", display_order: 14 },
  { font_name: "Work Sans", category: "Sans-serif", css_stack: "'Work Sans', sans-serif", font_source: "google", google_family: "Work+Sans:wght@400;700", display_order: 15 },

  // B. Serif (8)
  { font_name: "Times New Roman", category: "Serif", css_stack: "'Times New Roman', Times, serif", font_source: "system", google_family: null, display_order: 16 },
  { font_name: "Georgia", category: "Serif", css_stack: "Georgia, serif", font_source: "system", google_family: null, display_order: 17 },
  { font_name: "Merriweather", category: "Serif", css_stack: "'Merriweather', serif", font_source: "google", google_family: "Merriweather:ital,wght@0,400;0,700;1,400", display_order: 18 },
  { font_name: "Playfair Display", category: "Serif", css_stack: "'Playfair Display', serif", font_source: "google", google_family: "Playfair+Display:ital,wght@0,400;0,700;1,400", display_order: 19 },
  { font_name: "Lora", category: "Serif", css_stack: "'Lora', serif", font_source: "google", google_family: "Lora:ital,wght@0,400;0,700;1,400", display_order: 20 },
  { font_name: "Libre Baskerville", category: "Serif", css_stack: "'Libre Baskerville', serif", font_source: "google", google_family: "Libre+Baskerville:ital,wght@0,400;0,700;1,400", display_order: 21 },
  { font_name: "DM Serif Display", category: "Serif", css_stack: "'DM Serif Display', serif", font_source: "google", google_family: "DM+Serif+Display:ital@0;1", display_order: 22 },
  { font_name: "Cormorant Garamond", category: "Serif", css_stack: "'Cormorant Garamond', serif", font_source: "google", google_family: "Cormorant+Garamond:ital,wght@0,500;0,700;1,500", display_order: 23 },

  // C. Display (8)
  { font_name: "Anton", category: "Display", css_stack: "'Anton', sans-serif", font_source: "google", google_family: "Anton", display_order: 24 },
  { font_name: "Barlow Condensed", category: "Display", css_stack: "'Barlow Condensed', sans-serif", font_source: "google", google_family: "Barlow+Condensed:wght@500;700", display_order: 25 },
  { font_name: "Teko", category: "Display", css_stack: "'Teko', sans-serif", font_source: "google", google_family: "Teko:wght@500;700", display_order: 26 },
  { font_name: "Fjalla One", category: "Display", css_stack: "'Fjalla One', sans-serif", font_source: "google", google_family: "Fjalla+One", display_order: 27 },
  { font_name: "Permanent Marker", category: "Display", css_stack: "'Permanent Marker', cursive", font_source: "google", google_family: "Permanent+Marker", display_order: 28 },
  { font_name: "Abril Fatface", category: "Display", css_stack: "'Abril Fatface', serif", font_source: "google", google_family: "Abril+Fatface", display_order: 29 },
  { font_name: "Righteous", category: "Display", css_stack: "'Righteous', sans-serif", font_source: "google", google_family: "Righteous", display_order: 30 },
  { font_name: "Russo One", category: "Display", css_stack: "'Russo One', sans-serif", font_source: "google", google_family: "Russo+One", display_order: 31 },

  // D. Script and handwritten (8)
  { font_name: "Dancing Script", category: "Script", css_stack: "'Dancing Script', cursive", font_source: "google", google_family: "Dancing+Script:wght@500;700", display_order: 32 },
  { font_name: "Pacifico", category: "Script", css_stack: "'Pacifico', cursive", font_source: "google", google_family: "Pacifico", display_order: 33 },
  { font_name: "Caveat", category: "Script", css_stack: "'Caveat', cursive", font_source: "google", google_family: "Caveat:wght@500;700", display_order: 34 },
  { font_name: "Great Vibes", category: "Script", css_stack: "'Great Vibes', cursive", font_source: "google", google_family: "Great+Vibes", display_order: 35 },
  { font_name: "Satisfy", category: "Script", css_stack: "'Satisfy', cursive", font_source: "google", google_family: "Satisfy", display_order: 36 },
  { font_name: "Sacramento", category: "Script", css_stack: "'Sacramento', cursive", font_source: "google", google_family: "Sacramento", display_order: 37 },
  { font_name: "Allura", category: "Script", css_stack: "'Allura', cursive", font_source: "google", google_family: "Allura", display_order: 38 },
  { font_name: "Kalam", category: "Script", css_stack: "'Kalam', cursive", font_source: "google", google_family: "Kalam:wght@400;700", display_order: 39 },

  // E. Monospace (4)
  { font_name: "Roboto Mono", category: "Monospace", css_stack: "'Roboto Mono', monospace", font_source: "google", google_family: "Roboto+Mono:wght@400;700", display_order: 40 },
  { font_name: "Space Mono", category: "Monospace", css_stack: "'Space Mono', monospace", font_source: "google", google_family: "Space+Mono:ital,wght@0,400;0,700;1,400", display_order: 41 },
  { font_name: "IBM Plex Mono", category: "Monospace", css_stack: "'IBM Plex Mono', monospace", font_source: "google", google_family: "IBM+Plex+Mono:wght@400;700", display_order: 42 },
  { font_name: "Courier New", category: "Monospace", css_stack: "'Courier New', Courier, monospace", font_source: "system", google_family: null, display_order: 43 },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function serializeFont(row: any): CustomizationFontDTO {
  return {
    id: Number(row.id),
    font_name: row.fontName,
    category: (FONT_CATEGORIES.includes(row.category) ? row.category : "Sans-serif") as FontCategory,
    css_stack: row.cssStack,
    font_source: (row.fontSource || "google") as "system" | "google" | "custom_url",
    google_family: row.googleFamily || null,
    font_file_url: row.fontFileUrl || null,
    preview_sample: row.previewSample || "TeesZone Style 123",
    display_order: Number(row.displayOrder || 0),
    is_active: Boolean(row.isActive),
    is_deleted: Boolean(row.isDeleted),
  };
}

class CustomizationFontService {
  async invalidateCache(): Promise<void> {
    memFontsCache = null;
    await cacheInvalidate();
  }

  async ensureSeeded(): Promise<void> {
    if (seededFonts) return;
    try {
      const existing = await client.customizationFont.findMany({
        select: { fontName: true },
      });
      const existingNames = new Set(existing.map((r) => r.fontName.toLowerCase()));
      const missing = INITIAL_CUSTOMIZATION_FONTS.filter(
        (f) => !existingNames.has(f.font_name.toLowerCase())
      );
      if (missing.length > 0) {
        await client.customizationFont.createMany({
          data: missing.map((f) => ({
            fontName: f.font_name,
            category: f.category,
            cssStack: f.css_stack,
            fontSource: f.font_source,
            googleFamily: f.google_family,
            fontFileUrl: null,
            previewSample: "TeesZone 123",
            displayOrder: f.display_order,
            isActive: true,
            isDeleted: false,
          })),
          skipDuplicates: true,
        });
        logger.info(`Seeded ${missing.length} customization fonts into MySQL`);
      }
      seededFonts = true;
    } catch (error) {
      logger.warn(`Customization fonts auto-seed skipped or failed: ${String(error)}`);
    }
  }

  async listActivePublic(): Promise<CustomizationFontDTO[]> {
    if (memFontsCache && Date.now() < memFontsCache.expiresAt) {
      return memFontsCache.data;
    }
    const cached = await cacheGet<CustomizationFontDTO[]>(CACHE_KEY_ACTIVE_FONTS);
    if (cached && cached.length > 0) {
      memFontsCache = { data: cached, expiresAt: Date.now() + 15_000 };
      return cached;
    }

    await this.ensureSeeded();
    const rows = await client.customizationFont.findMany({
      where: { isActive: true, isDeleted: false },
      orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
    });
    const list = rows.map(serializeFont);
    memFontsCache = { data: list, expiresAt: Date.now() + 15_000 };
    await cacheSet(CACHE_KEY_ACTIVE_FONTS, list);
    return list;
  }

  async listAllAdmin(includeDeleted = false): Promise<CustomizationFontDTO[]> {
    await this.ensureSeeded();
    const rows = await client.customizationFont.findMany({
      where: includeDeleted ? {} : { isDeleted: false },
      orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
    });
    return rows.map(serializeFont);
  }

  async createAdmin(input: {
    font_name: string;
    category: FontCategory;
    css_stack?: string;
    font_source?: "system" | "google" | "custom_url";
    google_family?: string | null;
    font_file_url?: string | null;
    preview_sample?: string;
    display_order?: number;
    is_active?: boolean;
  }): Promise<CustomizationFontDTO> {
    await this.ensureSeeded();
    const name = String(input.font_name || "").trim();
    if (!name) {
      throw new BadRequestException({ message: "Font name is required" });
    }
    const existingAny = await client.customizationFont.findFirst({
      where: { fontName: name },
    });
    if (existingAny && !existingAny.isDeleted) {
      throw new BadRequestException({
        message: "Font already exists",
        description: `Font "${name}" is already registered.`,
      });
    }
    const fallbackStack =
      input.category === "Serif"
        ? `'${name}', serif`
        : input.category === "Script"
          ? `'${name}', cursive`
          : input.category === "Monospace"
            ? `'${name}', monospace`
            : `'${name}', sans-serif`;

    const dataFields = {
      fontName: name,
      category: input.category || "Sans-serif",
      cssStack: (input.css_stack || fallbackStack).trim(),
      fontSource: input.font_source || (input.font_file_url ? "custom_url" : "google"),
      googleFamily:
        input.google_family !== undefined
          ? input.google_family
          : input.font_source === "google" || !input.font_file_url
            ? name.replace(/\s+/g, "+")
            : null,
      fontFileUrl: input.font_file_url || null,
      previewSample: input.preview_sample || "TeesZone 123",
      displayOrder: Number(input.display_order ?? 100),
      isActive: input.is_active ?? true,
      isDeleted: false,
    };

    const row = existingAny
      ? await client.customizationFont.update({
          where: { id: existingAny.id },
          data: dataFields,
        })
      : await client.customizationFont.create({ data: dataFields });
    await this.invalidateCache();
    return serializeFont(row);
  }

  async updateAdmin(
    id: bigint,
    input: Partial<{
      font_name: string;
      category: FontCategory;
      css_stack: string;
      font_source: "system" | "google" | "custom_url";
      google_family: string | null;
      font_file_url: string | null;
      preview_sample: string;
      display_order: number;
      is_active: boolean;
    }>
  ): Promise<CustomizationFontDTO> {
    const existing = await client.customizationFont.findUnique({ where: { id } });
    if (!existing || existing.isDeleted) {
      throw new NotFoundException({ message: "Font not found" });
    }
    const row = await client.customizationFont.update({
      where: { id },
      data: {
        ...(input.font_name !== undefined ? { fontName: input.font_name.trim() } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.css_stack !== undefined ? { cssStack: input.css_stack.trim() } : {}),
        ...(input.font_source !== undefined ? { fontSource: input.font_source } : {}),
        ...(input.google_family !== undefined ? { googleFamily: input.google_family } : {}),
        ...(input.font_file_url !== undefined ? { fontFileUrl: input.font_file_url } : {}),
        ...(input.preview_sample !== undefined ? { previewSample: input.preview_sample } : {}),
        ...(input.display_order !== undefined ? { displayOrder: Number(input.display_order) } : {}),
        ...(input.is_active !== undefined ? { isActive: input.is_active } : {}),
      },
    });
    await this.invalidateCache();
    return serializeFont(row);
  }

  async softDeleteAdmin(id: bigint): Promise<{ id: number; deleted: boolean }> {
    const existing = await client.customizationFont.findUnique({ where: { id } });
    if (!existing || existing.isDeleted) {
      throw new NotFoundException({ message: "Font not found" });
    }
    await client.customizationFont.update({
      where: { id },
      data: { isActive: false, isDeleted: true },
    });
    await this.invalidateCache();
    return { id: Number(id), deleted: true };
  }
}

export default new CustomizationFontService();
