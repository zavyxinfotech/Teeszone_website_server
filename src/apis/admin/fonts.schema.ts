import { z } from "zod";
import { FONT_CATEGORIES } from "../../services/customization-font.service";

const idParamSchema = z.object({
  id: z.string().regex(/^\d+$/, "Font ID must be a positive integer"),
});

export const adminCreateFontSchema = {
  tags: ["Admin Customization Fonts"],
  summary: "Admin: add a font family to the customization font library",
  body: z.object({
    font_name: z.string().trim().min(1).max(120),
    category: z.enum(FONT_CATEGORIES),
    css_stack: z.string().trim().max(255).optional(),
    font_source: z.enum(["system", "google", "custom_url"]).optional(),
    google_family: z.string().trim().max(180).optional().nullable(),
    font_file_url: z.string().trim().max(500).optional().nullable(),
    preview_sample: z.string().trim().max(120).optional(),
    display_order: z.coerce.number().int().min(0).max(99999).optional(),
    is_active: z.boolean().optional(),
  }),
};

export const adminUpdateFontSchema = {
  tags: ["Admin Customization Fonts"],
  summary: "Admin: update a customization font",
  params: idParamSchema,
  body: z.object({
    font_name: z.string().trim().min(1).max(120).optional(),
    category: z.enum(FONT_CATEGORIES).optional(),
    css_stack: z.string().trim().max(255).optional(),
    font_source: z.enum(["system", "google", "custom_url"]).optional(),
    google_family: z.string().trim().max(180).optional().nullable(),
    font_file_url: z.string().trim().max(500).optional().nullable(),
    preview_sample: z.string().trim().max(120).optional(),
    display_order: z.coerce.number().int().min(0).max(99999).optional(),
    is_active: z.boolean().optional(),
  }),
};

export const adminToggleFontStatusSchema = {
  tags: ["Admin Customization Fonts"],
  summary: "Admin: enable or disable a font",
  params: idParamSchema,
  body: z.object({ is_active: z.boolean() }),
};

export const adminDeleteFontSchema = {
  tags: ["Admin Customization Fonts"],
  summary: "Admin: remove a font from the font library",
  params: idParamSchema,
};
