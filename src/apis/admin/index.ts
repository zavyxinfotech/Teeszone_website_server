import { FastifyInstance } from "fastify";
import { RouteOptions } from "fastify/types/route";
import { API_METHODS } from "../../interface/api.interface";
import { IRouteOptions } from "../../interface/fastify.interface";
import { adminMiddleware } from "../../middleware/admin.middleware";
import { authMiddleware } from "../../middleware/auth.middleware";
import logoColorsController from "./logo-colors.controller";
import {
  adminCreateLogoColorSchema,
  adminDeleteLogoColorSchema,
  adminListLogoColorsSchema,
  adminToggleLogoColorStatusSchema,
  adminUpdateLogoColorSchema,
} from "./logo-colors.schema";
import tshirtColorsController from "./tshirt-colors.controller";
import tippingController from "./tipping.controller";
import fontsController from "./fonts.controller";
import {
  adminCreateFontSchema,
  adminDeleteFontSchema,
  adminToggleFontStatusSchema,
  adminUpdateFontSchema,
} from "./fonts.schema";
import {
  adminCreateTippingColorSchema,
  adminDeleteTippingColorSchema,
  adminToggleTippingColorStatusSchema,
  adminUpdateGlobalTippingSchema,
  adminUpdateTippingColorSchema,
  adminUpsertProductTippingSchema,
} from "./tipping.schema";
import {
  adminBatchTshirtImagesSchema,
  adminCreateTshirtColorSchema,
  adminDeleteTshirtColorSchema,
  adminListTshirtColorsSchema,
  adminToggleTshirtColorStatusSchema,
  adminUpdateTshirtColorSchema,
  adminViewTshirtImageSchema,
} from "./tshirt-colors.schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const logoColorRoutes: IRouteOptions<any>[] = [
  {
    url: "/logo-colors",
    method: API_METHODS.GET,
    schema: adminListLogoColorsSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: logoColorsController.listAll,
  },
  {
    url: "/logo-colors",
    method: API_METHODS.POST,
    schema: adminCreateLogoColorSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: logoColorsController.create,
  },
  {
    url: "/logo-colors/:id",
    method: API_METHODS.PUT,
    schema: adminUpdateLogoColorSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: logoColorsController.update,
  },
  {
    url: "/logo-colors/:id/status",
    method: API_METHODS.PATCH,
    schema: adminToggleLogoColorStatusSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: logoColorsController.toggleStatus,
  },
  {
    url: "/logo-colors/:id",
    method: API_METHODS.DELETE,
    schema: adminDeleteLogoColorSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: logoColorsController.remove,
  },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tshirtColorRoutes: IRouteOptions<any>[] = [
  {
    url: "/tshirt-colors",
    method: API_METHODS.GET,
    schema: adminListTshirtColorsSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: tshirtColorsController.listAll,
  },
  {
    url: "/tshirt-colors",
    method: API_METHODS.POST,
    schema: adminCreateTshirtColorSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: tshirtColorsController.create,
  },
  {
    url: "/tshirt-colors/:id",
    method: API_METHODS.PUT,
    schema: adminUpdateTshirtColorSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: tshirtColorsController.update,
  },
  {
    url: "/tshirt-colors/:id/status",
    method: API_METHODS.PATCH,
    schema: adminToggleTshirtColorStatusSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: tshirtColorsController.toggleStatus,
  },
  {
    url: "/tshirt-colors/:id",
    method: API_METHODS.DELETE,
    schema: adminDeleteTshirtColorSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: tshirtColorsController.remove,
  },
  {
    url: "/tshirt-colors/:id/images",
    method: API_METHODS.POST,
    schema: adminBatchTshirtImagesSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: tshirtColorsController.uploadBatchImages,
  },
  {
    url: "/tshirt-colors/:id/images/:view",
    method: API_METHODS.PUT,
    schema: adminViewTshirtImageSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: tshirtColorsController.replaceSingleImage,
  },
  {
    url: "/tshirt-colors/:id/images/:view",
    method: API_METHODS.DELETE,
    schema: adminViewTshirtImageSchema,
    preHandler: [authMiddleware, adminMiddleware],
    handler: tshirtColorsController.deleteSingleImage,
  },
];

export default async (fastify: FastifyInstance) => {
  const tippingRoutes: IRouteOptions<any>[] = [
    {
      url: "/tipping/settings",
      method: API_METHODS.GET,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.getGlobal,
    },
    {
      url: "/tipping/settings",
      method: API_METHODS.PUT,
      schema: adminUpdateGlobalTippingSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.updateGlobal,
    },
    {
      url: "/tipping/colors",
      method: API_METHODS.GET,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.listColors,
    },
    {
      url: "/tipping/colors",
      method: API_METHODS.POST,
      schema: adminCreateTippingColorSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.createColor,
    },
    {
      url: "/tipping/colors/:id",
      method: API_METHODS.PUT,
      schema: adminUpdateTippingColorSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.updateColor,
    },
    {
      url: "/tipping/colors/:id/status",
      method: API_METHODS.PATCH,
      schema: adminToggleTippingColorStatusSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.toggleColorStatus,
    },
    {
      url: "/tipping/colors/:id",
      method: API_METHODS.DELETE,
      schema: adminDeleteTippingColorSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.deleteColor,
    },
    {
      url: "/tipping/products",
      method: API_METHODS.GET,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.listProducts,
    },
    {
      url: "/tipping/products/:productId",
      method: API_METHODS.PUT,
      schema: adminUpsertProductTippingSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.upsertProduct,
    },
    {
      url: "/tipping/products/:productId/assets",
      method: API_METHODS.POST,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.uploadProductAsset,
    },
    {
      url: "/tipping/embroidery/apply-global",
      method: API_METHODS.POST,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.applyGlobalEmbroideryAll,
    },
    {
      url: "/tipping/mockup-models/:scope",
      method: API_METHODS.POST,
      preHandler: [authMiddleware, adminMiddleware],
      handler: tippingController.uploadMockupModelAsset,
    },
  ];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fontRoutes: IRouteOptions<any>[] = [
    {
      url: "/customization-fonts",
      method: API_METHODS.GET,
      preHandler: [authMiddleware, adminMiddleware],
      handler: fontsController.listAll,
    },
    {
      url: "/customization-fonts",
      method: API_METHODS.POST,
      schema: adminCreateFontSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: fontsController.create,
    },
    {
      url: "/customization-fonts/:id",
      method: API_METHODS.PUT,
      schema: adminUpdateFontSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: fontsController.update,
    },
    {
      url: "/customization-fonts/:id/status",
      method: API_METHODS.PATCH,
      schema: adminToggleFontStatusSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: fontsController.toggleStatus,
    },
    {
      url: "/customization-fonts/:id",
      method: API_METHODS.DELETE,
      schema: adminDeleteFontSchema,
      preHandler: [authMiddleware, adminMiddleware],
      handler: fontsController.remove,
    },
  ];

  for (const route of [...logoColorRoutes, ...tshirtColorRoutes, ...tippingRoutes, ...fontRoutes]) {
    fastify.route(route as unknown as RouteOptions);
  }
};
