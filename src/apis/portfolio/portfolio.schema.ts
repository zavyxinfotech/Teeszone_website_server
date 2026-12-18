import { z } from "zod";
import { envelope } from "../../utils/zod";

export const portfolioItemEntity = z.object({
  id: z.string(),
  clientName: z.string(),
  companyName: z.string(),
  businessSector: z.string(),
  category: z.string().nullable().optional(),
  description: z.string(),
  imageUrl: z.string(),
  imageUrls: z.any().nullable().optional(),
  productDetails: z.string().nullable().optional(),
  displayOrder: z.number(),
  isActive: z.boolean(),
  createdAt: z.any().optional(),
  updatedAt: z.any().optional(),
});

export const listPortfolioSchema = {
  description: "Get all active client portfolio entries",
  tags: ["Portfolio"],
  summary: "List portfolio entries",
  response: {
    200: envelope(
      z.object({
        items: z.array(portfolioItemEntity),
        total: z.number(),
      })
    ),
  },
};

export const adminListPortfolioSchema = {
  description: "Admin: list all client portfolio entries",
  tags: ["Admin", "Portfolio"],
  summary: "Admin list portfolio entries",
  security: [{ ApiToken: [] }],
  response: {
    200: envelope(
      z.object({
        items: z.array(portfolioItemEntity),
        total: z.number(),
      })
    ),
  },
};

export const createPortfolioSchema = {
  description: "Admin: create client portfolio entry",
  tags: ["Admin", "Portfolio"],
  summary: "Create portfolio entry",
  security: [{ ApiToken: [] }],
  body: z.object({
    clientName: z.string().min(1),
    companyName: z.string().optional(),
    businessSector: z.string().min(1),
    category: z.string().optional(),
    description: z.string().min(1),
    imageUrl: z.string().min(1),
    imageUrls: z.any().optional(),
    productDetails: z.string().optional(),
    displayOrder: z.number().int().optional(),
    isActive: z.boolean().optional(),
  }),
  response: {
    201: envelope(portfolioItemEntity),
  },
};

export const updatePortfolioSchema = {
  description: "Admin: update client portfolio entry",
  tags: ["Admin", "Portfolio"],
  summary: "Update portfolio entry",
  security: [{ ApiToken: [] }],
  params: z.object({ id: z.string() }),
  body: z.object({
    clientName: z.string().min(1).optional(),
    companyName: z.string().min(1).optional(),
    businessSector: z.string().min(1).optional(),
    category: z.string().optional(),
    description: z.string().optional(),
    imageUrl: z.string().optional(),
    imageUrls: z.any().optional(),
    productDetails: z.string().optional(),
    displayOrder: z.number().int().optional(),
    isActive: z.boolean().optional(),
  }),
  response: {
    200: envelope(portfolioItemEntity),
  },
};

export const deletePortfolioSchema = {
  description: "Admin: delete client portfolio entry",
  tags: ["Admin", "Portfolio"],
  summary: "Delete portfolio entry",
  security: [{ ApiToken: [] }],
  params: z.object({ id: z.string() }),
  response: {
    200: envelope(z.object({ success: z.boolean(), id: z.string() })),
  },
};
