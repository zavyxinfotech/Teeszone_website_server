import { z } from "zod";

export const upsertDraftSchema = {
  body: z.object({
    draftUuid: z.string().min(8).max(191).optional(),
    guestSecret: z.string().max(191).optional().nullable(),
    productId: z.string().max(191).optional().nullable(),
    productSlug: z.string().min(1).max(191),
    productName: z.string().min(1).max(512),
    productVariantId: z.string().max(191).optional().nullable(),
    colorName: z.string().max(100).optional().nullable(),
    colorHex: z.string().max(32).optional().nullable(),
    selectedColors: z.any().optional().nullable(),
    printType: z.string().max(32).optional().nullable(),
    customizationData: z.record(z.any()),
    originalLogoUrl: z.string().optional().nullable(),
    originalLogoKey: z.string().max(255).optional().nullable(),
    bgRemovedLogoUrl: z.string().optional().nullable(),
    bgRemovedLogoKey: z.string().max(255).optional().nullable(),
    croppedLogoUrl: z.string().optional().nullable(),
    croppedLogoKey: z.string().max(255).optional().nullable(),
    frontPreviewUrl: z.string().optional().nullable(),
    frontPreviewKey: z.string().max(255).optional().nullable(),
    backPreviewUrl: z.string().optional().nullable(),
    backPreviewKey: z.string().max(255).optional().nullable(),
    leftPreviewUrl: z.string().optional().nullable(),
    leftPreviewKey: z.string().max(255).optional().nullable(),
    rightPreviewUrl: z.string().optional().nullable(),
    rightPreviewKey: z.string().max(255).optional().nullable(),
    generatedMockupUrl: z.string().optional().nullable(),
    generatedMockupKey: z.string().max(255).optional().nullable(),
    requiredMockupViews: z.array(z.string()).optional().nullable(),
    isCompleted: z.boolean().optional(),
    status: z.enum(["GUEST_DRAFT", "SAVED", "CART", "ORDERED"]).optional(),
  }),
};

export const updateDraftSchema = {
  params: z.object({
    draftUuid: z.string().min(8).max(191),
  }),
  body: z.object({
    guestSecret: z.string().max(191).optional().nullable(),
    productId: z.string().max(191).optional().nullable(),
    productSlug: z.string().min(1).max(191).optional(),
    productName: z.string().min(1).max(512).optional(),
    productVariantId: z.string().max(191).optional().nullable(),
    colorName: z.string().max(100).optional().nullable(),
    colorHex: z.string().max(32).optional().nullable(),
    selectedColors: z.any().optional().nullable(),
    printType: z.string().max(32).optional().nullable(),
    customizationData: z.record(z.any()).optional(),
    originalLogoUrl: z.string().optional().nullable(),
    originalLogoKey: z.string().max(255).optional().nullable(),
    bgRemovedLogoUrl: z.string().optional().nullable(),
    bgRemovedLogoKey: z.string().max(255).optional().nullable(),
    croppedLogoUrl: z.string().optional().nullable(),
    croppedLogoKey: z.string().max(255).optional().nullable(),
    frontPreviewUrl: z.string().optional().nullable(),
    frontPreviewKey: z.string().max(255).optional().nullable(),
    backPreviewUrl: z.string().optional().nullable(),
    backPreviewKey: z.string().max(255).optional().nullable(),
    leftPreviewUrl: z.string().optional().nullable(),
    leftPreviewKey: z.string().max(255).optional().nullable(),
    rightPreviewUrl: z.string().optional().nullable(),
    rightPreviewKey: z.string().max(255).optional().nullable(),
    generatedMockupUrl: z.string().optional().nullable(),
    generatedMockupKey: z.string().max(255).optional().nullable(),
    requiredMockupViews: z.array(z.string()).optional().nullable(),
    isCompleted: z.boolean().optional(),
    status: z.enum(["GUEST_DRAFT", "SAVED", "CART", "ORDERED"]).optional(),
  }),
};

export const claimDraftsSchema = {
  body: z.object({
    drafts: z
      .array(
        z.object({
          draftUuid: z.string().min(8).max(191),
          guestSecret: z.string().max(191).optional().nullable(),
        })
      )
      .min(1)
      .max(20),
  }),
};

export const attachToCartSchema = {
  params: z.object({
    draftUuid: z.string().min(8).max(191),
  }),
};
