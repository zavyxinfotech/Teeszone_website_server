import { z } from "zod";

const hexSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, "HEX colour code must be in #RRGGBB format (e.g. #B00020)");

const idParamSchema = z.object({
  id: z.string().regex(/^\d+$/, "Colour ID must be a positive integer"),
});

export const adminListLogoColorsSchema = {
  tags: ["Admin Logo Colours"],
  summary: "Admin: list all logo colours including inactive ones",
  querystring: z.object({
    includeDeleted: z.enum(["true", "false"]).optional(),
  }),
};

export const adminCreateLogoColorSchema = {
  tags: ["Admin Logo Colours"],
  summary: "Admin: add a new logo colour",
  body: z.object({
    color_name: z.string().trim().min(1, "Colour name is required").max(100),
    color_code: hexSchema,
    display_order: z.coerce.number().int().min(0).max(99999).optional().default(0),
    is_active: z.boolean().optional().default(true),
  }),
};

export const adminUpdateLogoColorSchema = {
  tags: ["Admin Logo Colours"],
  summary: "Admin: update logo colour details",
  params: idParamSchema,
  body: z.object({
    color_name: z.string().trim().min(1, "Colour name is required").max(100).optional(),
    color_code: hexSchema.optional(),
    display_order: z.coerce.number().int().min(0).max(99999).optional(),
    is_active: z.boolean().optional(),
  }),
};

export const adminToggleLogoColorStatusSchema = {
  tags: ["Admin Logo Colours"],
  summary: "Admin: activate or deactivate a logo colour",
  params: idParamSchema,
  body: z.object({
    is_active: z.boolean(),
  }),
};

export const adminDeleteLogoColorSchema = {
  tags: ["Admin Logo Colours"],
  summary: "Admin: soft-delete a logo colour",
  params: idParamSchema,
};
