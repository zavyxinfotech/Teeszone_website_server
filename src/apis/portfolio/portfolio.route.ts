import { API_METHODS } from "../../interface/api.interface";
import { IRouteOptions } from "../../interface/fastify.interface";
import { adminMiddleware } from "../../middleware/admin.middleware";
import { authMiddleware } from "../../middleware/auth.middleware";
import portfolioController from "./portfolio.controller";
import {
  listPortfolioSchema,
  adminListPortfolioSchema,
  createPortfolioSchema,
  updatePortfolioSchema,
  deletePortfolioSchema,
} from "./portfolio.schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const routes: IRouteOptions<any>[] = [
  {
    url: "/",
    method: API_METHODS.GET,
    schema: listPortfolioSchema,
    handler: portfolioController.list,
  },
  {
    url: "/admin",
    method: API_METHODS.GET,
    schema: adminListPortfolioSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: portfolioController.adminList,
  },
  {
    url: "/admin",
    method: API_METHODS.POST,
    schema: createPortfolioSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: portfolioController.create,
  },
  {
    url: "/admin/:id",
    method: API_METHODS.PATCH,
    schema: updatePortfolioSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: portfolioController.update,
  },
  {
    url: "/admin/:id",
    method: API_METHODS.DELETE,
    schema: deletePortfolioSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: portfolioController.delete,
  },
];

export default routes;
