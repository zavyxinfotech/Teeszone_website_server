import { z } from "zod";
import { envelope } from "../../utils/zod";

export const productionVideoEntity = z.object({
  id: z.string(),
  videoTitle: z.string(),
  videoDescription: z.string(),
  category: z.string().nullable().optional(),
  videoUrl: z.string().nullable().optional(),
  thumbnailUrl: z.string(),
  displayOrder: z.number(),
  isActive: z.boolean(),
  createdAt: z.any().optional(),
  updatedAt: z.any().optional(),
});

export const listVideosSchema = {
  description: "Get all active production videos",
  tags: ["Videos"],
  summary: "List production videos",
  response: {
    200: envelope(
      z.object({
        items: z.array(productionVideoEntity),
        total: z.number(),
      })
    ),
  },
};

export const adminListVideosSchema = {
  description: "Admin: list all production videos",
  tags: ["Admin", "Videos"],
  summary: "Admin list production videos",
  security: [{ ApiToken: [] }],
  response: {
    200: envelope(
      z.object({
        items: z.array(productionVideoEntity),
        total: z.number(),
      })
    ),
  },
};

export const createVideoSchema = {
  description: "Admin: create production video entry",
  tags: ["Admin", "Videos"],
  summary: "Create video entry",
  security: [{ ApiToken: [] }],
  body: z.object({
    videoTitle: z.string().min(1),
    videoDescription: z.string().optional().default(""),
    category: z.string().optional(),
    videoUrl: z.string().optional(),
    thumbnailUrl: z.string().optional().default("/portfolio/01-zoho-crm.webp"),
    displayOrder: z.number().int().optional(),
    isActive: z.boolean().optional(),
  }),
  response: {
    201: envelope(productionVideoEntity),
  },
};

export const updateVideoSchema = {
  description: "Admin: update production video entry",
  tags: ["Admin", "Videos"],
  summary: "Update video entry",
  security: [{ ApiToken: [] }],
  params: z.object({ id: z.string() }),
  body: z.object({
    videoTitle: z.string().min(1).optional(),
    videoDescription: z.string().optional(),
    category: z.string().optional(),
    videoUrl: z.string().optional(),
    thumbnailUrl: z.string().optional(),
    displayOrder: z.number().int().optional(),
    isActive: z.boolean().optional(),
  }),
  response: {
    200: envelope(productionVideoEntity),
  },
};

export const deleteVideoSchema = {
  description: "Admin: delete production video entry",
  tags: ["Admin", "Videos"],
  summary: "Delete video entry",
  security: [{ ApiToken: [] }],
  params: z.object({ id: z.string() }),
  response: {
    200: envelope(z.object({ success: z.boolean(), id: z.string() })),
  },
};
