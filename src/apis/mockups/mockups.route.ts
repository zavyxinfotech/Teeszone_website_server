import { API_METHODS } from "../../interface/api.interface";
import { IRouteOptions } from "../../interface/fastify.interface";
import { adminMiddleware } from "../../middleware/admin.middleware";
import { authMiddleware } from "../../middleware/auth.middleware";
import controller from "./mockups.controller";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const routes: IRouteOptions<any>[] = [
  {
    url: "/my",
    method: API_METHODS.GET,
    preHandler: [authMiddleware],
    handler: controller.listMyMockups,
  },
  {
    url: "/my/:draftUuid/download",
    method: API_METHODS.POST,
    preHandler: [authMiddleware],
    handler: controller.recordDownload,
  },
  {
    url: "/:draftUuid/asset/:kind",
    method: API_METHODS.GET,
    preHandler: [authMiddleware],
    handler: controller.downloadAssetFile,
  },
  {
    url: "/admin",
    method: API_METHODS.GET,
    preHandler: [authMiddleware, adminMiddleware],
    handler: controller.adminListMockups,
  },
  {
    url: "/admin/:draftUuid",
    method: API_METHODS.GET,
    preHandler: [authMiddleware, adminMiddleware],
    handler: controller.adminGetMockup,
  },
];

export default routes;
