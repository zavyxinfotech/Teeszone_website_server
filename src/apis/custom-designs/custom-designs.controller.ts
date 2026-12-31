import { FastifyReply, FastifyRequest } from "fastify";
import crypto from "crypto";
import { fmt } from "../../config";
import { captureRequestError } from "../../utils/error-tracking";
import client from "../../utils/prisma";
import tippingService from "../../services/tipping.service";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

class CustomDesignsController {
  getMyDesigns = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const designs = await (client as any).userCustomDesign.findMany({
        where: { userId },
        orderBy: { updatedAt: "desc" },
      });
      reply.status(200).send(fmt.formatResponse({ designs }, "User custom designs retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  getDesignBySlug = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const { productSlug } = (req.params || {}) as any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const design = await (client as any).userCustomDesign.findFirst({
        where: { userId, productSlug },
        orderBy: { updatedAt: "desc" },
      });
      reply.status(200).send(fmt.formatResponse({ design: design || null }, "Design retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  saveDesign = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const b = (req.body || {}) as any;

      await tippingService.validateEmbroiderySelection(b.productId || b.productSlug, {
        printType: b.printType,
        frontElements: b.frontElements,
        backElements: b.backElements,
        leftElements: b.customizationData?.leftElements,
        rightElements: b.customizationData?.rightElements,
        customization: b.customizationData?.customization,
        selectedSizesQty: b.customizationData?.selectedSizesQty,
        isCompleted: true,
      });

      // Upsert user design by slug
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const existing = await (client as any).userCustomDesign.findFirst({
        where: { userId, productSlug: b.productSlug },
      });

      let saved;
      if (existing) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        saved = await (client as any).userCustomDesign.update({
          where: { id: existing.id },
          data: {
            draftUuid: b.draftUuid || existing.draftUuid || null,
            productId: b.productId || null,
            productName: b.productName,
            colorName: b.colorName,
            colorHex: b.colorHex || null,
            companyName: b.companyName || null,
            logoUrl: b.logoUrl || b.frontLogoUrl || null,
            logoName: b.logoName || null,
            originalLogoUrl: b.originalLogoUrl || existing.originalLogoUrl || null,
            bgRemovedLogoUrl:
              b.bgRemovedLogoUrl ||
              b.customizationData?.bgRemovedLogoUrl ||
              existing.bgRemovedLogoUrl ||
              null,
            croppedLogoUrl: b.croppedLogoUrl || existing.croppedLogoUrl || null,
            frontLogoUrl: b.frontLogoUrl || b.logoUrl || null,
            backLogoUrl: b.backLogoUrl || null,
            leftLogoUrl:
              b.leftLogoUrl ||
              b.customizationData?.leftLogoUrl ||
              existing.leftLogoUrl ||
              null,
            rightLogoUrl:
              b.rightLogoUrl ||
              b.customizationData?.rightLogoUrl ||
              existing.rightLogoUrl ||
              null,
            frontPreviewUrl: b.frontPreviewUrl || null,
            backPreviewUrl: b.backPreviewUrl || null,
            leftPreviewUrl:
              b.leftPreviewUrl ||
              b.customizationData?.leftPreviewUrl ||
              existing.leftPreviewUrl ||
              null,
            rightPreviewUrl:
              b.rightPreviewUrl ||
              b.customizationData?.rightPreviewUrl ||
              existing.rightPreviewUrl ||
              null,
            generatedMockupUrl:
              b.generatedMockupUrl ||
              b.customizationData?.generatedMockupUrl ||
              existing.generatedMockupUrl ||
              null,
            frontPositionPreset: b.frontPositionPreset || null,
            backPositionPreset: b.backPositionPreset || null,
            printLocation: b.printLocation || null,
            printType: b.printType || null,
            selectedColors: b.selectedColors ?? b.customizationData?.selectedColors ?? null,
            frontElements: b.frontElements || null,
            backElements: b.backElements || null,
            leftElements:
              b.leftElements ||
              b.customizationData?.leftElements ||
              b.customizationData?.customization?.views?.left?.layers ||
              null,
            rightElements:
              b.rightElements ||
              b.customizationData?.rightElements ||
              b.customizationData?.customization?.views?.right?.layers ||
              null,
            tippingConfig: b.tippingConfig || b.customizationData?.tipping || null,
            customizationData: b.customizationData || null,
            embroideryNotes: b.embroideryNotes || null,
          },
        });
      } else {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        saved = await (client as any).userCustomDesign.create({
          data: {
            id: crypto.randomUUID(),
            userId,
            draftUuid: b.draftUuid || null,
            productId: b.productId || null,
            productSlug: b.productSlug,
            productName: b.productName,
            colorName: b.colorName,
            colorHex: b.colorHex || null,
            companyName: b.companyName || null,
            logoUrl: b.logoUrl || b.frontLogoUrl || null,
            logoName: b.logoName || null,
            originalLogoUrl: b.originalLogoUrl || null,
            bgRemovedLogoUrl:
              b.bgRemovedLogoUrl || b.customizationData?.bgRemovedLogoUrl || null,
            croppedLogoUrl: b.croppedLogoUrl || null,
            frontLogoUrl: b.frontLogoUrl || b.logoUrl || null,
            backLogoUrl: b.backLogoUrl || null,
            leftLogoUrl: b.leftLogoUrl || b.customizationData?.leftLogoUrl || null,
            rightLogoUrl: b.rightLogoUrl || b.customizationData?.rightLogoUrl || null,
            frontPreviewUrl: b.frontPreviewUrl || null,
            backPreviewUrl: b.backPreviewUrl || null,
            leftPreviewUrl: b.leftPreviewUrl || b.customizationData?.leftPreviewUrl || null,
            rightPreviewUrl: b.rightPreviewUrl || b.customizationData?.rightPreviewUrl || null,
            generatedMockupUrl:
              b.generatedMockupUrl || b.customizationData?.generatedMockupUrl || null,
            frontPositionPreset: b.frontPositionPreset || null,
            backPositionPreset: b.backPositionPreset || null,
            printLocation: b.printLocation || null,
            printType: b.printType || null,
            selectedColors: b.selectedColors ?? b.customizationData?.selectedColors ?? null,
            frontElements: b.frontElements || null,
            backElements: b.backElements || null,
            leftElements:
              b.leftElements ||
              b.customizationData?.leftElements ||
              b.customizationData?.customization?.views?.left?.layers ||
              null,
            rightElements:
              b.rightElements ||
              b.customizationData?.rightElements ||
              b.customizationData?.customization?.views?.right?.layers ||
              null,
            tippingConfig: b.tippingConfig || b.customizationData?.tipping || null,
            customizationData: b.customizationData || null,
            embroideryNotes: b.embroideryNotes || null,
          },
        });
      }

      reply.status(200).send(fmt.formatResponse({ design: saved }, "Custom design saved privately"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  deleteDesign = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const { productSlug } = (req.params || {}) as any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client as any).userCustomDesign.deleteMany({
        where: { userId, productSlug },
      });
      reply.status(200).send(fmt.formatResponse({ deleted: true }, "Custom design deleted"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new CustomDesignsController();
