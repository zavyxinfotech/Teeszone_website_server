import { MultipartFile } from "@fastify/multipart";
import { FastifyReply, FastifyRequest } from "fastify";
import { fmt } from "../../config";
import { BadRequestException } from "../../exception/badrequest.exception";
import { parseImageDataUrl } from "../../services/image-processing.service";
import tshirtColorService, {
  TSHIRT_VIEWS,
  TshirtViewType,
} from "../../services/tshirt-color.service";
import { captureRequestError } from "../../utils/error-tracking";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

function readField(body: Record<string, any>, key: string): string | undefined {
  const val = body?.[key];
  if (val && typeof val === "object" && "value" in val) return String(val.value);
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return String(val);
  }
  return undefined;
}

async function readImageField(
  body: Record<string, any>,
  keys: string[]
): Promise<{ buffer: Buffer; mimetype?: string; filename?: string } | undefined> {
  for (const key of keys) {
    const entry = body?.[key];
    if (!entry) continue;
    if (typeof (entry as MultipartFile).toBuffer === "function") {
      const f = entry as MultipartFile;
      const buf = await f.toBuffer();
      if (buf.length > 0) {
        return { buffer: buf, mimetype: f.mimetype, filename: f.filename };
      }
    } else if (typeof entry === "string" && entry.startsWith("data:")) {
      const parsed = parseImageDataUrl(entry);
      return { buffer: parsed.buffer, mimetype: parsed.mime, filename: `${key}.png` };
    }
  }
  return undefined;
}

class AdminTshirtColorsController {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  listAll = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const includeDeleted =
        (req.query as { includeDeleted?: string } | undefined)?.includeDeleted === "true";
      const data = await tshirtColorService.listAllAdmin(includeDeleted);
      return reply
        .status(200)
        .send(fmt.formatResponse(data, "All T-shirt colours retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  create = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const body = (req.body || {}) as Record<string, any>;
      const colorName = readField(body, "color_name");
      const colorCode = readField(body, "color_code");
      const displayOrderRaw = readField(body, "display_order");
      const isActiveRaw = readField(body, "is_active");

      if (!colorName || !colorCode) {
        throw new BadRequestException({
          message: "Colour name and HEX code are required",
        });
      }

      const viewFiles: Partial<
        Record<TshirtViewType, { buffer: Buffer; mimetype?: string; filename?: string }>
      > = {};
      for (const v of TSHIRT_VIEWS) {
        const file = await readImageField(body, [v, `${v}Image`, `${v}_image`]);
        if (file) viewFiles[v] = file;
      }

      const created = await tshirtColorService.createColorWithViews({
        color_name: colorName,
        color_code: colorCode,
        display_order: displayOrderRaw !== undefined ? Number(displayOrderRaw) : 0,
        is_active: isActiveRaw !== undefined ? isActiveRaw !== "false" : true,
        viewFiles,
      });

      return reply
        .status(201)
        .send(fmt.formatResponse(created, "T-shirt colour created successfully", "S201"));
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
      const updated = await tshirtColorService.updateColor(BigInt(id), body);
      return reply
        .status(200)
        .send(fmt.formatResponse(updated, "T-shirt colour updated successfully"));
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
      const updated = await tshirtColorService.toggleStatus(BigInt(id), is_active);
      return reply
        .status(200)
        .send(
          fmt.formatResponse(
            updated,
            is_active ? "T-shirt colour activated" : "T-shirt colour deactivated"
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
      const res = await tshirtColorService.softDeleteColor(BigInt(id));
      return reply
        .status(200)
        .send(fmt.formatResponse(res, "T-shirt colour removed successfully"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uploadBatchImages = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const body = (req.body || {}) as Record<string, any>;
      let uploadedCount = 0;

      for (const v of TSHIRT_VIEWS) {
        const file = await readImageField(body, [v, `${v}Image`, `${v}_image`]);
        if (file) {
          await tshirtColorService.replaceViewImage(
            BigInt(id),
            v,
            file.buffer,
            file.mimetype,
            file.filename
          );
          uploadedCount++;
        }
      }

      if (uploadedCount === 0) {
        throw new BadRequestException({
          message: "No view images supplied",
          description: 'Upload one or more fields named "front", "back", "left", or "right".',
        });
      }

      const full = (await tshirtColorService.listAllAdmin(false)).find(
        (c) => c.id === Number(id)
      );
      return reply
        .status(200)
        .send(fmt.formatResponse(full, `${uploadedCount} view image(s) saved`));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  replaceSingleImage = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id, view } = req.params as { id: string; view: TshirtViewType };
      const body = (req.body || {}) as Record<string, any>;
      const file = await readImageField(body, ["file", "dataUrl", view, "image"]);

      if (!file) {
        throw new BadRequestException({
          message: "Image file is required",
          description: `Send multipart "file" (or JSON "dataUrl") for the ${view} view.`,
        });
      }

      const updated = await tshirtColorService.replaceViewImage(
        BigInt(id),
        view,
        file.buffer,
        file.mimetype,
        file.filename
      );
      return reply
        .status(200)
        .send(fmt.formatResponse(updated, `${view} view image updated`));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  deleteSingleImage = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id, view } = req.params as { id: string; view: TshirtViewType };
      const res = await tshirtColorService.deleteViewImage(BigInt(id), view);
      return reply
        .status(200)
        .send(fmt.formatResponse(res, `${view} view image removed`));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new AdminTshirtColorsController();
