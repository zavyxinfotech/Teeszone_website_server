import { z } from "zod";

const hexSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, "HEX colour code must be in #RRGGBB format (e.g. #D3C2AE)");

const idParamSchema = z.object({
  id: z.string().regex(/^\d+$/, "T-shirt colour ID must be a positive integer"),
});

const viewParamSchema = z.object({
  id: z.string().regex(/^\d+$/, "T-shirt colour ID must be a positive integer"),
  view: z.enum(["front", "back", "left", "right"]),
});

export const adminListTshirtColorsSchema = {
  tags: ["Admin T-Shirt Colours"],
  summary: "Admin: list all T-shirt colours and their 4 views",
  querystring: z.object({
    includeDeleted: z.enum(["true", "false"]).optional(),
  }),
};

export const adminCreateTshirtColorSchema = {
  tags: ["Admin T-Shirt Colours"],
  summary: "Admin: create a new T-shirt colour with 4-view images",
};

export const adminUpdateTshirtColorSchema = {
  tags: ["Admin T-Shirt Colours"],
  summary: "Admin: update T-shirt colour metadata",
  params: idParamSchema,
  body: z.object({
    color_name: z.string().trim().min(1).max(100).optional(),
    color_code: hexSchema.optional(),
    display_order: z.coerce.number().int().min(0).max(99999).optional(),
    is_active: z.boolean().optional(),
  }),
};

export const adminToggleTshirtColorStatusSchema = {
  tags: ["Admin T-Shirt Colours"],
  summary: "Admin: activate or deactivate a T-shirt colour",
  params: idParamSchema,
  body: z.object({
    is_active: z.boolean(),
  }),
};

export const adminDeleteTshirtColorSchema = {
  tags: ["Admin T-Shirt Colours"],
  summary: "Admin: delete or soft-delete a T-shirt colour",
  params: idParamSchema,
};

export const adminBatchTshirtImagesSchema = {
  tags: ["Admin T-Shirt Colours"],
  summary: "Admin: upload or replace multiple view images (front/back/left/right)",
  params: idParamSchema,
};

export const adminViewTshirtImageSchema = {
  tags: ["Admin T-Shirt Colours"],
  summary: "Admin: upload/replace or delete a single T-shirt view image",
  params: viewParamSchema,
};
