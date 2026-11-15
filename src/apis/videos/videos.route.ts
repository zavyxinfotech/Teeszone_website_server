import { API_METHODS } from "../../interface/api.interface";
import { IRouteOptions } from "../../interface/fastify.interface";
import { adminMiddleware } from "../../middleware/admin.middleware";
import { authMiddleware } from "../../middleware/auth.middleware";
import videosController from "./videos.controller";
import {
  listVideosSchema,
  adminListVideosSchema,
  createVideoSchema,
  updateVideoSchema,
  deleteVideoSchema,
} from "./videos.schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const routes: IRouteOptions<any>[] = [
  {
    url: "/",
    method: API_METHODS.GET,
    schema: listVideosSchema,
    handler: videosController.list,
  },
  {
    url: "/admin",
    method: API_METHODS.GET,
    schema: adminListVideosSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: videosController.adminList,
  },
  {
    url: "/admin",
    method: API_METHODS.POST,
    schema: createVideoSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: videosController.create,
  },
  {
    url: "/admin/:id",
    method: API_METHODS.PATCH,
    schema: updateVideoSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: videosController.update,
  },
  {
    url: "/admin/:id",
    method: API_METHODS.DELETE,
    schema: deleteVideoSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: videosController.delete,
  },
];

export default routes;
