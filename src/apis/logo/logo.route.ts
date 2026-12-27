import { z } from "zod";
import { API_METHODS } from "../../interface/api.interface";
import { IRouteOptions } from "../../interface/fastify.interface";
import { optionalAuthMiddleware } from "../../middleware/optional-auth.middleware";
import controller from "./logo.controller";

const idParamSchema = z.object({
  id: z.string().regex(/^\d+$/, "Logo asset ID must be a positive integer"),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const routes: IRouteOptions<any>[] = [
  {
    url: "/upload-original",
    method: API_METHODS.POST,
    schema: { tags: ["Logo Assets"], summary: "Upload original customer logo to private S3 & MySQL" },
    preHandler: [optionalAuthMiddleware],
    handler: controller.uploadOriginal,
  },
  {
    url: "/remove-background",
    method: API_METHODS.POST,
    schema: { tags: ["Logo Assets"], summary: "AI-based background removal returning transparent PNG" },
    preHandler: [optionalAuthMiddleware],
    handler: controller.removeBackground,
  },
  {
    url: "/:id",
    method: API_METHODS.GET,
    schema: {
      tags: ["Logo Assets"],
      summary: "Retrieve authorized logo asset metadata and signed URLs",
      params: idParamSchema,
    },
    preHandler: [optionalAuthMiddleware],
    handler: controller.getMetadata,
  },
  {
    url: "/:id/file",
    method: API_METHODS.GET,
    schema: {
      tags: ["Logo Assets"],
      summary: "Stream authorized logo asset image variant",
      params: idParamSchema,
    },
    preHandler: [optionalAuthMiddleware],
    handler: controller.getVariantFile,
  },
  {
    url: "/:id/final",
    method: API_METHODS.PATCH,
    schema: {
      tags: ["Logo Assets"],
      summary: "Save final cropped/recoloured logo and selected colour ID",
      params: idParamSchema,
    },
    preHandler: [optionalAuthMiddleware],
    handler: controller.saveFinal,
  },
  {
    url: "/:id",
    method: API_METHODS.DELETE,
    schema: {
      tags: ["Logo Assets"],
      summary: "Delete temporary un-finalized logo asset",
      params: idParamSchema,
    },
    preHandler: [optionalAuthMiddleware],
    handler: controller.remove,
  },
];

export default routes;
