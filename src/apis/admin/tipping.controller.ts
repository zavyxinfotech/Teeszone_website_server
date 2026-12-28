import { MultipartFile } from "@fastify/multipart";
import { FastifyReply, FastifyRequest } from "fastify";
import { fmt } from "../../config";
import { BadRequestException } from "../../exception/badrequest.exception";
import { parseImageDataUrl } from "../../services/image-processing.service";
import tippingService from "../../services/tipping.service";
import { captureRequestError } from "../../utils/error-tracking";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

class AdminTippingController {
  getGlobal = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const data = await tippingService.getGlobalAdmin();
      return reply.status(200).send(fmt.formatResponse(data, "Global tipping settings retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  updateGlobal = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const updated = await tippingService.updateGlobalAdmin(req.body || {});
      return reply.status(200).send(fmt.formatResponse(updated, "Global tipping settings saved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  listColors = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const includeDeleted = (req.query as { includeDeleted?: string } | undefined)?.includeDeleted === "true";
      const data = await tippingService.listColorsAdmin(includeDeleted);
      return reply.status(200).send(fmt.formatResponse(data, "Tipping colours retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createColor = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const created = await tippingService.createColorAdmin(req.body as any);
      return reply.status(201).send(fmt.formatResponse(created, "Tipping colour added", "S201"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  updateColor = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const updated = await tippingService.updateColorAdmin(BigInt(id), req.body || {});
      return reply.status(200).send(fmt.formatResponse(updated, "Tipping colour updated"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  toggleColorStatus = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const { is_active } = req.body as { is_active: boolean };
      const updated = await tippingService.updateColorAdmin(BigInt(id), { is_active });
      return reply.status(200).send(fmt.formatResponse(updated, "Tipping colour status updated"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  deleteColor = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const res = await tippingService.softDeleteColorAdmin(BigInt(id));
      return reply.status(200).send(fmt.formatResponse(res, "Tipping colour removed"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  listProducts = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const data = await tippingService.listProductConfigsAdmin();
      return reply.status(200).send(fmt.formatResponse(data, "Product tipping configs retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  upsertProduct = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { productId } = req.params as { productId: string };
      const data = await tippingService.upsertProductConfigAdmin(productId, req.body || {});
      return reply.status(200).send(fmt.formatResponse(data, "Product tipping settings saved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uploadProductAsset = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { productId } = req.params as { productId: string };
      const body = (req.body || {}) as Record<string, any>;
      const assetType = String(body?.assetType?.value || body?.assetType || "").trim() as
        | "front_mockup"
        | "back_mockup"
        | "front_collar_mask"
        | "back_collar_mask"
        | "left_sleeve_mask"
        | "right_sleeve_mask";

      const validAssetTypes = new Set([
        "front_mockup",
        "back_mockup",
        "front_collar_mask",
        "back_collar_mask",
        "left_sleeve_mask",
        "right_sleeve_mask",
      ]);
      if (!validAssetTypes.has(assetType)) {
        throw new BadRequestException({ message: "Invalid tipping assetType" });
      }

      let fileBuffer: Buffer | null = null;
      let claimedMime = "";
      let fileName = `${assetType}.png`;

      const multipartFile = body?.file as MultipartFile | undefined;
      if (multipartFile && typeof multipartFile.toBuffer === "function") {
        claimedMime = multipartFile.mimetype || "";
        fileName = multipartFile.filename || fileName;
        fileBuffer = await multipartFile.toBuffer();
      } else if (typeof body?.dataUrl === "string" && body.dataUrl.startsWith("data:")) {
        const parsed = parseImageDataUrl(body.dataUrl);
        claimedMime = parsed.mime;
        fileBuffer = parsed.buffer;
      }

      if (!fileBuffer || fileBuffer.length === 0) {
        throw new BadRequestException({ message: "Mask/mockup image file is required" });
      }

      const updated = await tippingService.uploadProductMaskAsset(
        productId,
        assetType,
        fileBuffer,
        claimedMime,
        fileName
      );
      return reply.status(200).send(fmt.formatResponse(updated, "Tipping asset uploaded to S3"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  applyGlobalEmbroideryAll = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const result = await tippingService.applyGlobalEmbroideryThresholdToAllProducts();
      return reply
        .status(200)
        .send(fmt.formatResponse(result, "Applied global embroidery threshold to all products"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uploadMockupModelAsset = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { scope } = req.params as { scope: string };
      const body = (req.body || {}) as Record<string, any>;
      const viewType = String(body?.viewType?.value || body?.viewType || "").trim() as
        | "front"
        | "back"
        | "left"
        | "right";

      if (!["front", "back", "left", "right"].includes(viewType)) {
        throw new BadRequestException({ message: "Invalid viewType (front, back, left, right)" });
      }

      let fileBuffer: Buffer | null = null;
      let claimedMime = "";
      let fileName = `${viewType}-model.png`;

      const multipartFile = body?.file as MultipartFile | undefined;
      if (multipartFile && typeof multipartFile.toBuffer === "function") {
        claimedMime = multipartFile.mimetype || "";
        fileName = multipartFile.filename || fileName;
        fileBuffer = await multipartFile.toBuffer();
      } else if (typeof body?.dataUrl === "string" && body.dataUrl.startsWith("data:")) {
        const parsed = parseImageDataUrl(body.dataUrl);
        claimedMime = parsed.mime;
        fileBuffer = parsed.buffer;
      }

      if (!fileBuffer || fileBuffer.length === 0) {
        throw new BadRequestException({ message: "Model mockup image file is required" });
      }

      const uploaded = await tippingService.uploadSharedMockupModelAsset(
        scope,
        viewType,
        fileBuffer,
        claimedMime,
        fileName
      );
      return reply.status(200).send(fmt.formatResponse(uploaded, "Shared model mockup uploaded"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new AdminTippingController();
