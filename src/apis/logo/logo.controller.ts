import { MultipartFile } from "@fastify/multipart";
import { FastifyReply, FastifyRequest } from "fastify";
import { fmt } from "../../config";
import { BadRequestException } from "../../exception/badrequest.exception";
import { parseImageDataUrl } from "../../services/image-processing.service";
import logoAssetService, { extractLogoSecret } from "../../services/logo-asset.service";
import { captureRequestError } from "../../utils/error-tracking";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

async function extractUploadInput(req: FastifyRequest<any>): Promise<{
  fileBuffer: Buffer | null;
  claimedMime: string;
  fileName: string;
  draftUuid: string | null;
  guestSecret: string | null;
  logoAssetId: bigint | null;
  selectedColorId: number | null;
  backgroundRemoved: boolean | undefined;
  imageUrl: string | undefined;
  force: boolean;
}> {
  const body = (req.body || {}) as Record<string, any>;
  let fileBuffer: Buffer | null = null;
  let claimedMime = "";
  let fileName = "logo.png";

  const readField = (key: string): string | undefined => {
    const val = body?.[key];
    if (val && typeof val === "object" && "value" in val) return String(val.value);
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      return String(val);
    }
    return undefined;
  };

  const multipartFile = body?.file as MultipartFile | undefined;
  if (multipartFile && typeof multipartFile.toBuffer === "function") {
    claimedMime = (multipartFile.mimetype || "").toLowerCase();
    fileName = multipartFile.filename || "logo.png";
    fileBuffer = await multipartFile.toBuffer();
  } else if (typeof body?.dataUrl === "string" && body.dataUrl.startsWith("data:")) {
    const parsed = parseImageDataUrl(body.dataUrl);
    claimedMime = parsed.mime;
    fileBuffer = parsed.buffer;
    fileName = readField("fileName") || "logo.png";
  }

  const rawDraftUuid = readField("draftUuid");
  const rawAssetId = readField("logoAssetId");
  const rawColorId = readField("selectedColorId");
  const rawBgRemoved = readField("backgroundRemoved");

  return {
    fileBuffer,
    claimedMime,
    fileName,
    draftUuid: rawDraftUuid?.trim() ? rawDraftUuid.trim() : null,
    guestSecret: readField("guestSecret") || extractLogoSecret(req),
    logoAssetId: rawAssetId && /^\d+$/.test(rawAssetId) ? BigInt(rawAssetId) : null,
    selectedColorId:
      rawColorId && /^\d+$/.test(rawColorId) ? Number(rawColorId) : null,
    backgroundRemoved:
      rawBgRemoved === "true" ? true : rawBgRemoved === "false" ? false : undefined,
    imageUrl: readField("imageUrl"),
    force: readField("force") === "true",
  };
}

class LogoController {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uploadOriginal = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser?.userId || null;
      const input = await extractUploadInput(req);
      if (!input.fileBuffer) {
        throw new BadRequestException({
          message: "No logo image provided",
          description: 'Send multipart "file" or JSON "dataUrl".',
        });
      }

      const result = await logoAssetService.uploadOriginalLogo({
        fileBuffer: input.fileBuffer,
        claimedMime: input.claimedMime,
        fileName: input.fileName,
        userId,
        draftUuid: input.draftUuid,
        guestSecret: input.guestSecret,
      });

      return reply
        .status(201)
        .send(fmt.formatResponse(result.asset, "Original logo uploaded", "S201"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  removeBackground = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser?.userId || null;
      const input = await extractUploadInput(req);

      const result = await logoAssetService.processBackgroundRemoval({
        req,
        logoAssetId: input.logoAssetId,
        fileBuffer: input.fileBuffer,
        claimedMime: input.claimedMime,
        fileName: input.fileName,
        imageUrl: input.imageUrl,
        userId,
        draftUuid: input.draftUuid,
        force: input.force,
      });

      return reply
        .status(200)
        .send(fmt.formatResponse(result, "Background removed using AI"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getMetadata = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const asset = await logoAssetService.getAsset(BigInt(id), req);
      return reply
        .status(200)
        .send(fmt.formatResponse(asset, "Logo asset metadata retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getVariantFile = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const variantRaw = String((req.query as { variant?: string } | undefined)?.variant || "original");
      const variant =
        variantRaw === "processed" || variantRaw === "final" ? variantRaw : "original";
      const file = await logoAssetService.getAuthorizedVariantBuffer(BigInt(id), variant, req);
      reply.header("Content-Type", file.contentType);
      reply.header("Cache-Control", "private, max-age=300");
      return reply.send(file.buffer);
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  saveFinal = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const input = await extractUploadInput(req);
      const updated = await logoAssetService.saveFinalLogo({
        id: BigInt(id),
        req,
        fileBuffer: input.fileBuffer,
        claimedMime: input.claimedMime || "image/png",
        selectedColorId: input.selectedColorId,
        backgroundRemoved: input.backgroundRemoved,
        draftUuid: input.draftUuid,
      });

      return reply
        .status(200)
        .send(fmt.formatResponse(updated, "Final logo saved successfully"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  remove = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { id } = req.params as { id: string };
      const result = await logoAssetService.deleteTemporaryAsset(BigInt(id), req);
      return reply
        .status(200)
        .send(fmt.formatResponse(result, "Temporary logo asset deleted"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new LogoController();
