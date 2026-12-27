import { z } from "zod";
import { envelope } from "../../utils/zod";

export const productEntity = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  sku: z.string().optional().nullable(),
  inventory: z.number().optional(),
  customizable: z.boolean().optional(),
  collections: z.array(z.string()),
  description: z.string(),
  fit: z.string(),
  fabric: z.string(),
  gsm: z.number(),
  mrp: z.number(),
  price: z.number(),
  colors: z.array(
    z.object({
      name: z.string(),
      hex: z.string(),
      image: z.string(),
      backImage: z.string().optional().nullable(),
      leftImage: z.string().optional().nullable(),
      rightImage: z.string().optional().nullable(),
      chestImage: z.string().optional().nullable(),
      detailImage: z.string().optional().nullable(),
      image4: z.string().optional().nullable(),
      image5: z.string().optional().nullable(),
    }),
  ),
  sizes: z.array(z.string()),
  qtyDiscounts: z.array(z.object({ minQty: z.number(), offPct: z.number() })),
  features: z.array(z.string()),
  isNew: z.boolean(),
  bestSeller: z.boolean(),
  megaSale: z.boolean(),
  ordersDelivered: z.number().optional().nullable(),
  sizeChartImage: z.string().optional().nullable(),
  seoTitle: z.string().optional().nullable(),
  seoDescription: z.string().optional().nullable(),
});

export const adminProductEntity = productEntity.extend({
  isActive: z.boolean(),
  sortOrder: z.number(),
});

const upsertBody = z.object({
  name: z.string().min(1),
  slug: z
    .string()
    .min(1)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug must be kebab-case"),
  sku: z.string().trim().max(120).optional().nullable(),
  inventory: z.coerce.number().int().min(0).optional().default(100),
  customizable: z.boolean().optional().default(true),
  description: z.string().min(1),
  fit: z.string().min(1),
  fabric: z.string().min(1),
  gsm: z.number().int().positive(),
  mrp: z.number().int().positive(),
  price: z.number().int().positive(),
  sizes: z.array(z.string().min(1)).min(1),
  features: z.array(z.string()).default([]),
  colors: z
    .array(
      z.object({
        name: z.string().min(1),
        hex: z.string().min(1),
        image: z.string().optional().default(""),
        backImage: z.string().optional().nullable(),
        leftImage: z.string().optional().nullable(),
        rightImage: z.string().optional().nullable(),
        chestImage: z.string().optional().nullable(),
        detailImage: z.string().optional().nullable(),
        image4: z.string().optional().nullable(),
        image5: z.string().optional().nullable(),
      }),
    )
    .default([]),
  qtyDiscounts: z.array(z.object({ minQty: z.number().int().positive(), offPct: z.number().int().min(0).max(90) })).default([]),
  collections: z.array(z.string()).default([]),
  isNew: z.boolean().default(false),
  bestSeller: z.boolean().default(false),
  megaSale: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  ordersDelivered: z.number().int().nonnegative().optional().default(850),
  sizeChartImage: z.string().optional().nullable(),
  seoTitle: z.string().max(255).optional().nullable(),
  seoDescription: z.string().optional().nullable(),
}).superRefine((val, ctx) => {
  if (val.isActive && (!val.colors.length || !val.colors[0]?.image)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["colors"],
      message: "Active products require at least one color variant with a primary image",
    });
  }
});

export const listProductsSchema = {
  description: "List active products, optionally filtered by collection, search term, color, or size",
  tags: ["Catalog"],
  summary: "List products",
  querystring: z.object({
    collection: z.string().optional(),
    search: z.string().optional(),
    q: z.string().optional(),
    color: z.string().optional(),
    size: z.string().optional(),
  }),
  response: { 200: envelope(z.array(productEntity)) },
};

export const getProductSchema = {
  description: "Get one product by slug",
  tags: ["Catalog"],
  summary: "Get product",
  params: z.object({ slug: z.string() }),
  response: { 200: envelope(productEntity) },
};

export const adminListProductsSchema = {
  description: "Admin: list all products including inactive",
  tags: ["Admin"],
  summary: "Admin list products",
  security: [{ ApiToken: [] }],
  querystring: z.object({ includeInactive: z.coerce.boolean().optional().default(true) }),
  response: { 200: envelope(z.array(adminProductEntity)) },
};

export const adminGetProductSchema = {
  description: "Admin: get one product by id, including inactive",
  tags: ["Admin"],
  summary: "Admin get product",
  security: [{ ApiToken: [] }],
  params: z.object({ id: z.string() }),
  response: { 200: envelope(adminProductEntity) },
};

export const createProductSchema = {
  description: "Admin: create a product (colors/tiers/collection joins written in one transaction)",
  tags: ["Admin"],
  summary: "Create product",
  security: [{ ApiToken: [] }],
  body: upsertBody,
  response: { 201: envelope(productEntity) },
};

export const updateProductSchema = {
  description: "Admin: full-replace update of a product",
  tags: ["Admin"],
  summary: "Update product",
  security: [{ ApiToken: [] }],
  params: z.object({ id: z.string() }),
  body: upsertBody,
  response: { 200: envelope(productEntity) },
};

export const deleteProductSchema = {
  description: "Admin: soft-delete a product",
  tags: ["Admin"],
  summary: "Delete product",
  security: [{ ApiToken: [] }],
  params: z.object({ id: z.string() }),
  response: { 200: envelope(z.object({ deleted: z.boolean() })) },
};

export const updateSizeChartSchema = {
  description: "Admin: update size chart image for a product",
  tags: ["Admin"],
  summary: "Update size chart image",
  security: [{ ApiToken: [] }],
  params: z.object({ id: z.string() }),
  body: z.object({ sizeChartImage: z.string().nullable() }),
  response: { 200: envelope(productEntity) },
};
