import { FastifyReply, FastifyRequest } from "fastify";
import { fmt } from "../../config";
import tippingService from "../../services/tipping.service";
import { captureRequestError } from "../../utils/error-tracking";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

class TippingController {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getConfig = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const q = (req.query || {}) as { productId?: string; productSlug?: string };
      const data = await tippingService.getPublicTippingConfig(q.productId || q.productSlug || null);
      reply.header("Cache-Control", "no-store, max-age=0");
      return reply
        .status(200)
        .send(fmt.formatResponse(data, "Tipping configuration retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getColors = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const q = (req.query || {}) as { productId?: string; productSlug?: string };
      const { colors } = await tippingService.getPublicTippingConfig(q.productId || q.productSlug || null);
      reply.header("Cache-Control", "no-store, max-age=0");
      return reply
        .status(200)
        .send(fmt.formatResponse(colors, "Tipping colours retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  streamMask = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { productId, assetType } = req.params as { productId: string; assetType: string };
      const file = await tippingService.streamMaskAsset(productId, assetType);
      reply.header("Content-Type", file.contentType);
      reply.header("Cache-Control", "public, max-age=3600");
      reply.header("Access-Control-Allow-Origin", "*");
      return reply.send(file.buffer);
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new TippingController();
