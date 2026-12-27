import { FastifyReply, FastifyRequest } from "fastify";
import { fmt } from "../../config";
import logoColorService from "../../services/logo-color.service";
import { captureRequestError } from "../../utils/error-tracking";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

class LogoColorsController {
  listActive = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const colors = await logoColorService.listActiveColors();
      reply.header("Cache-Control", "no-store, max-age=0");
      return reply
        .status(200)
        .send(fmt.formatResponse(colors, "Active logo colours fetched successfully"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new LogoColorsController();
