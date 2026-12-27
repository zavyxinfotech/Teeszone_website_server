import { API_METHODS } from "../../interface/api.interface";
import { IRouteOptions } from "../../interface/fastify.interface";
import controller from "./logo-colors.controller";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const routes: IRouteOptions<any>[] = [
  {
    url: "/",
    method: API_METHODS.GET,
    schema: {
      tags: ["Logo Colours"],
      summary: "Get active logo colours ordered by display_order",
    },
    handler: controller.listActive,
  },
];

export default routes;
