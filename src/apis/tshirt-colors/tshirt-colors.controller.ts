import { FastifyReply, FastifyRequest } from "fastify";
import { fmt } from "../../config";
import tshirtColorService, { TshirtViewType } from "../../services/tshirt-color.service";
import { captureRequestError } from "../../utils/error-tracking";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

class TshirtColorsController {
  listActive = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const colors = await tshirtColorService.listActiveColors();
      reply.header("Cache-Control", "no-store, max-age=0");
      return reply
        .status(200)
        .send(fmt.formatResponse(colors, "Active T-shirt colours retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getViews = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const data = await tshirtColorService.getColorViews(BigInt(id));
      reply.header("Cache-Control", "no-store, max-age=0");
      return reply
        .status(200)
        .send(fmt.formatResponse(data, "T-shirt colour views retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getSingleView = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id, view } = req.params as { id: string; view: TshirtViewType };
      const data = await tshirtColorService.getSingleView(BigInt(id), view);
      return reply
        .status(200)
        .send(fmt.formatResponse(data, "T-shirt view image retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  streamViewImage = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id, view } = req.params as { id: string; view: TshirtViewType };
      const file = await tshirtColorService.getViewImageBuffer(BigInt(id), view);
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

export default new TshirtColorsController();
