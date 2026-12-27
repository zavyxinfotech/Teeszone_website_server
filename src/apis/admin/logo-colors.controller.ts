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

class AdminLogoColorsController {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  listAll = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const includeDeleted = (req.query as { includeDeleted?: string } | undefined)?.includeDeleted === "true";
      const colors = await logoColorService.listAllColorsAdmin(includeDeleted);
      return reply
        .status(200)
        .send(fmt.formatResponse(colors, "All logo colours fetched successfully"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  create = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const body = (req.body || {}) as {
        color_name: string;
        color_code: string;
        display_order?: number;
        is_active?: boolean;
      };
      const created = await logoColorService.createColor(body);
      return reply
        .status(201)
        .send(fmt.formatResponse(created, "Logo colour added successfully", "S201"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  update = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const body = (req.body || {}) as {
        color_name?: string;
        color_code?: string;
        display_order?: number;
        is_active?: boolean;
      };
      const updated = await logoColorService.updateColor(BigInt(id), body);
      return reply
        .status(200)
        .send(fmt.formatResponse(updated, "Logo colour updated successfully"));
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
      const updated = await logoColorService.toggleColorStatus(BigInt(id), is_active);
      return reply
        .status(200)
        .send(
          fmt.formatResponse(
            updated,
            is_active ? "Logo colour activated" : "Logo colour deactivated"
          )
        );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  remove = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const deleted = await logoColorService.softDeleteColor(BigInt(id));
      return reply
        .status(200)
        .send(fmt.formatResponse(deleted, "Logo colour deleted successfully"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new AdminLogoColorsController();
