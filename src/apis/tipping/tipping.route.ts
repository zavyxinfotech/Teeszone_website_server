import { z } from "zod";
import { API_METHODS } from "../../interface/api.interface";
import { IRouteOptions } from "../../interface/fastify.interface";
import controller from "./tipping.controller";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const routes: IRouteOptions<any>[] = [
  {
    url: "/config",
    method: API_METHODS.GET,
    schema: {
      tags: ["Tipping"],
      summary: "Get global, product, and active colour tipping configuration",
      querystring: z.object({
        productId: z.string().optional(),
        productSlug: z.string().optional(),
      }),
    },
    handler: controller.getConfig,
  },
  {
    url: "/colors",
    method: API_METHODS.GET,
    schema: {
      tags: ["Tipping"],
      summary: "Get active admin-configured tipping colours",
      querystring: z.object({
        productId: z.string().optional(),
        productSlug: z.string().optional(),
      }),
    },
    handler: controller.getColors,
  },
  {
    url: "/mask/:productId/:assetType",
    method: API_METHODS.GET,
    schema: {
      tags: ["Tipping"],
      summary: "Stream product-specific tipping overlay/mask asset from S3",
      params: z.object({
        productId: z.string().min(1),
        assetType: z.enum([
          "front_mockup",
          "back_mockup",
          "front_collar_mask",
          "back_collar_mask",
          "left_sleeve_mask",
          "right_sleeve_mask",
        ]),
      }),
    },
    handler: controller.streamMask,
  },
];

export default routes;
