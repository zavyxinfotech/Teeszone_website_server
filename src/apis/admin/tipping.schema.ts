import { z } from "zod";

const hexSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, "HEX colour code must be in #RRGGBB format");

const tippingTypeSchema = z.enum(["none", "single", "double"]);

const idParamSchema = z.object({
  id: z.string().regex(/^\d+$/, "ID must be a positive integer"),
});

export const adminUpdateGlobalTippingSchema = {
  tags: ["Admin Tipping Management"],
  summary: "Admin: update global tipping customization settings",
  body: z.object({
    tipping_enabled: z.boolean().optional(),
    single_tipping_enabled: z.boolean().optional(),
    double_tipping_enabled: z.boolean().optional(),
    allow_custom_colors: z.boolean().optional(),
    allow_independent_sleeves: z.boolean().optional(),
    allow_independent_front_back: z.boolean().optional(),
    allow_independent_double_colors: z.boolean().optional(),
    allow_customer_thickness: z.boolean().optional(),
    allow_customer_spacing: z.boolean().optional(),
    default_thickness: z.coerce.number().min(1).max(12).optional(),
    default_spacing: z.coerce.number().min(2).max(24).optional(),
    default_collar_color: hexSchema.optional(),
    default_left_sleeve_color: hexSchema.optional(),
    default_right_sleeve_color: hexSchema.optional(),
    embroidery_enabled: z.boolean().optional(),
    embroidery_min_qty: z.coerce.number().int().min(0).max(100000).optional(),
    shared_mockup_config: z.record(z.any()).optional(),
  }),
};

export const adminCreateTippingColorSchema = {
  tags: ["Admin Tipping Management"],
  summary: "Admin: add tipping colour",
  body: z.object({
    color_name: z.string().trim().min(1).max(100),
    color_code: hexSchema,
    allow_collar: z.boolean().optional().default(true),
    allow_sleeve: z.boolean().optional().default(true),
    display_order: z.coerce.number().int().min(0).max(99999).optional().default(0),
    is_active: z.boolean().optional().default(true),
  }),
};

export const adminUpdateTippingColorSchema = {
  tags: ["Admin Tipping Management"],
  summary: "Admin: update tipping colour",
  params: idParamSchema,
  body: z.object({
    color_name: z.string().trim().min(1).max(100).optional(),
    color_code: hexSchema.optional(),
    allow_collar: z.boolean().optional(),
    allow_sleeve: z.boolean().optional(),
    display_order: z.coerce.number().int().min(0).max(99999).optional(),
    is_active: z.boolean().optional(),
  }),
};

export const adminToggleTippingColorStatusSchema = {
  tags: ["Admin Tipping Management"],
  summary: "Admin: activate or deactivate tipping colour",
  params: idParamSchema,
  body: z.object({ is_active: z.boolean() }),
};

export const adminDeleteTippingColorSchema = {
  tags: ["Admin Tipping Management"],
  summary: "Admin: soft-delete tipping colour",
  params: idParamSchema,
};

export const adminUpsertProductTippingSchema = {
  tags: ["Admin Tipping Management"],
  summary: "Admin: configure product-specific tipping rules & geometry",
  params: z.object({ productId: z.string().min(1) }),
  body: z.object({
    tipping_enabled: z.boolean().optional(),
    single_tipping_enabled: z.boolean().optional(),
    double_tipping_enabled: z.boolean().optional(),
    collar_tipping_enabled: z.boolean().optional(),
    collar_tipping_type: tippingTypeSchema.optional(),
    collar_tipping_colour: hexSchema.optional(),
    collar_stripe_thickness: z.coerce.number().min(1).max(12).optional(),
    collar_stripe_spacing: z.coerce.number().min(2).max(24).optional(),
    left_sleeve_tipping_enabled: z.boolean().optional(),
    left_sleeve_tipping_type: tippingTypeSchema.optional(),
    left_sleeve_tipping_colour: hexSchema.optional(),
    left_sleeve_stripe_thickness: z.coerce.number().min(1).max(12).optional(),
    left_sleeve_stripe_spacing: z.coerce.number().min(2).max(24).optional(),
    right_sleeve_tipping_enabled: z.boolean().optional(),
    right_sleeve_tipping_type: tippingTypeSchema.optional(),
    right_sleeve_tipping_colour: hexSchema.optional(),
    right_sleeve_stripe_thickness: z.coerce.number().min(1).max(12).optional(),
    right_sleeve_stripe_spacing: z.coerce.number().min(2).max(24).optional(),
    sync_both_sleeves: z.boolean().optional(),
    sync_front_back: z.boolean().optional(),
    allowed_color_ids: z.array(z.number().int()).nullable().optional(),
    geometry_config: z.record(z.any()).optional(),
    overlay_assets: z.record(z.any()).optional(),
    logo_config: z.record(z.any()).optional(),
    embroidery_min_qty_override: z.coerce.number().int().min(0).max(100000).nullable().optional(),
    mockup_override_config: z.record(z.any()).optional(),
    thickness_min: z.coerce.number().min(1).max(12).optional(),
    thickness_max: z.coerce.number().min(1).max(12).optional(),
    is_published: z.boolean().optional(),
  }),
};
