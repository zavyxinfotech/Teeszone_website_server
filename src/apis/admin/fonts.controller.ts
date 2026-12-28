import { FastifyReply, FastifyRequest } from "fastify";
import { fmt } from "../../config";
import customizationFontService from "../../services/customization-font.service";
import { captureRequestError } from "../../utils/error-tracking";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

class AdminFontsController {
  listAll = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const data = await customizationFontService.listAllAdmin(false);
      return reply.status(200).send(fmt.formatResponse(data, "Customization fonts retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  create = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const created = await customizationFontService.createAdmin((req.body || {}) as any);
      return reply.status(201).send(fmt.formatResponse(created, "Font family created", "S201"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  update = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const updated = await customizationFontService.updateAdmin(BigInt(id), req.body || {});
      return reply.status(200).send(fmt.formatResponse(updated, "Font family updated"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  toggleStatus = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const { is_active } = req.body as { is_active: boolean };
      const updated = await customizationFontService.updateAdmin(BigInt(id), { is_active });
      return reply.status(200).send(fmt.formatResponse(updated, "Font status updated"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  remove = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const deleted = await customizationFontService.softDeleteAdmin(BigInt(id));
      return reply.status(200).send(fmt.formatResponse(deleted, "Font removed"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new AdminFontsController();
