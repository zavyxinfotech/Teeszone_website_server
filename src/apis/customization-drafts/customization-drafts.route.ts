import { API_METHODS } from "../../interface/api.interface";
import { IRouteOptions } from "../../interface/fastify.interface";
import { adminMiddleware } from "../../middleware/admin.middleware";
import { authMiddleware } from "../../middleware/auth.middleware";
import { optionalAuthMiddleware } from "../../middleware/optional-auth.middleware";
import controller from "./customization-drafts.controller";
import {
  attachToCartSchema,
  claimDraftsSchema,
  updateDraftSchema,
  upsertDraftSchema,
} from "./customization-drafts.schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const routes: IRouteOptions<any>[] = [
  {
    url: "/",
    method: API_METHODS.GET,
    preHandler: [authMiddleware],
    handler: controller.listMyDrafts,
  },
  {
    url: "/",
    method: API_METHODS.POST,
    schema: upsertDraftSchema,
    preHandler: [optionalAuthMiddleware],
    handler: controller.upsertDraft,
  },
  {
    url: "/upload-logo",
    method: API_METHODS.POST,
    preHandler: [optionalAuthMiddleware],
    handler: controller.uploadLogo,
  },
  {
    url: "/remove-background",
    method: API_METHODS.POST,
    preHandler: [optionalAuthMiddleware],
    handler: controller.removeBackground,
  },
  {
    url: "/claim",
    method: API_METHODS.POST,
    schema: claimDraftsSchema,
    preHandler: [authMiddleware],
    handler: controller.claimDrafts,
  },
  {
    url: "/cleanup-expired",
    method: API_METHODS.DELETE,
    preHandler: [authMiddleware, adminMiddleware],
    handler: controller.cleanupExpired,
  },
  {
    url: "/by-product/:productSlug",
    method: API_METHODS.GET,
    preHandler: [authMiddleware],
    handler: controller.getLatestByProduct,
  },
  {
    url: "/:draftUuid/attach-to-cart",
    method: API_METHODS.POST,
    schema: attachToCartSchema,
    preHandler: [authMiddleware],
    handler: controller.attachToCart,
  },
  {
    url: "/:draftUuid",
    method: API_METHODS.GET,
    preHandler: [optionalAuthMiddleware],
    handler: controller.getDraft,
  },
  {
    url: "/:draftUuid",
    method: API_METHODS.PUT,
    schema: updateDraftSchema,
    preHandler: [optionalAuthMiddleware],
    handler: controller.updateDraft,
  },
  {
    url: "/:draftUuid",
    method: API_METHODS.DELETE,
    preHandler: [optionalAuthMiddleware],
    handler: controller.deleteDraft,
  },
];

export default routes;
