import { z } from "zod";
import { API_METHODS } from "../../interface/api.interface";
import { IRouteOptions } from "../../interface/fastify.interface";
import controller from "./tshirt-colors.controller";

const idParam = z.object({
  id: z.string().regex(/^\d+$/, "Colour ID must be a positive integer"),
});

const viewParam = z.object({
  id: z.string().regex(/^\d+$/, "Colour ID must be a positive integer"),
  view: z.enum(["front", "back", "left", "right"]),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const routes: IRouteOptions<any>[] = [
  {
    url: "/",
    method: API_METHODS.GET,
    schema: { tags: ["T-Shirt Colours"], summary: "List active T-shirt colours and 4-view images" },
    handler: controller.listActive,
  },
  {
    url: "/:id/views",
    method: API_METHODS.GET,
    schema: { tags: ["T-Shirt Colours"], summary: "Get 4-view image metadata for a T-shirt colour", params: idParam },
    handler: controller.getViews,
  },
  {
    url: "/:id/views/:view",
    method: API_METHODS.GET,
    schema: { tags: ["T-Shirt Colours"], summary: "Get single view metadata for a T-shirt colour", params: viewParam },
    handler: controller.getSingleView,
  },
  {
    url: "/:id/views/:view/image",
    method: API_METHODS.GET,
    schema: { tags: ["T-Shirt Colours"], summary: "Stream normalized PNG view image with CORS headers", params: viewParam },
    handler: controller.streamViewImage,
  },
];

export default routes;
