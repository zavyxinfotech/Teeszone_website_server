import { MultipartFile } from "@fastify/multipart";
import crypto from "crypto";
import { FastifyReply, FastifyRequest } from "fastify";
import { filetypeinfo } from "magic-bytes.js";
import sharp from "sharp";
import { fmt } from "../../config";
import { BadRequestException } from "../../exception/badrequest.exception";
import { CustomException } from "../../exception/custom.exception";
import { NotFoundException } from "../../exception/notfound.exception";
import { UnauthorizedException } from "../../exception/unauthorized.exception";
import { cleanupExpiredDrafts, isS3KeyReferenced } from "../../services/draft-cleanup.service";
import customizationViewService from "../../services/customization-view.service";
import logoAssetService from "../../services/logo-asset.service";
import tippingService from "../../services/tipping.service";
import { removeBackgroundAI } from "../../services/background-removal.service";
import {
  copyS3Object,
  deleteS3ObjectByKey,
  extractS3Key,
  getS3Client,
  isS3Configured,
  s3ObjectExists,
  uploadS3Object,
} from "../../services/s3.service";
import { config } from "../../config";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { captureRequestError } from "../../utils/error-tracking";
import logger from "../../utils/logger";
import client from "../../utils/prisma";

const ALLOWED_RASTER_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/avif",
]);
const ALLOWED_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "heic",
  "heif",
  "avif",
  "svg",
]);
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_PIXELS = 50_000_000;
const MAX_DIMENSION = 8_000;

const GUEST_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const USER_DRAFT_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

function safeEqual(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function getGuestSecretFromReq(req: FastifyRequest<any>): string | null {
  const h = req.headers["x-draft-secret"];
  if (typeof h === "string" && h.trim()) return h.trim();
  const q = (req.query as Record<string, unknown> | undefined)?.secret;
  if (typeof q === "string" && q.trim()) return q.trim();
  const b = (req.body as Record<string, unknown> | undefined)?.guestSecret;
  if (typeof b === "string" && b.trim()) return b.trim();
  return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function serializeDraft(draft: any, includeGuestSecret = false) {
  return {
    id: draft.id,
    draftUuid: draft.draftUuid,
    userId: draft.userId || null,
    productId: draft.productId || null,
    productSlug: draft.productSlug,
    productName: draft.productName,
    productVariantId: draft.productVariantId || null,
    colorName: draft.colorName || null,
    colorHex: draft.colorHex || null,
    selectedColors: draft.selectedColors || draft.customizationData?.selectedColors || null,
    printType: draft.printType || draft.customizationData?.printType || null,
    customizationData: draft.customizationData,
    originalLogoUrl: draft.originalLogoUrl || null,
    originalLogoKey: draft.originalLogoKey || null,
    bgRemovedLogoUrl: draft.bgRemovedLogoUrl || draft.customizationData?.bgRemovedLogoUrl || null,
    bgRemovedLogoKey: draft.bgRemovedLogoKey || null,
    croppedLogoUrl: draft.croppedLogoUrl || null,
    croppedLogoKey: draft.croppedLogoKey || null,
    frontPreviewUrl: draft.frontPreviewUrl || null,
    frontPreviewKey: draft.frontPreviewKey || null,
    backPreviewUrl: draft.backPreviewUrl || null,
    backPreviewKey: draft.backPreviewKey || null,
    leftPreviewUrl: draft.leftPreviewUrl || draft.customizationData?.leftPreviewUrl || null,
    leftPreviewKey: draft.leftPreviewKey || null,
    rightPreviewUrl: draft.rightPreviewUrl || draft.customizationData?.rightPreviewUrl || null,
    rightPreviewKey: draft.rightPreviewKey || null,
    generatedMockupUrl: draft.generatedMockupUrl || null,
    generatedMockupKey: draft.generatedMockupKey || null,
    requiredMockupViews: draft.requiredMockupViews || null,
    isCompleted: Boolean(draft.isCompleted),
    status: draft.status,
    downloadCount: Number(draft.downloadCount || 0),
    lastDownloadedAt: draft.lastDownloadedAt || null,
    ...(includeGuestSecret && draft.guestSessionToken
      ? { guestSecret: draft.guestSessionToken }
      : {}),
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    expiresAt: draft.expiresAt,
  };
}

function assertDraftAccess(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  draft: any,
  req: FastifyRequest<any>
) {
  const authUserId = req.authUser?.userId;
  if (draft.userId) {
    if (!authUserId) {
      throw new UnauthorizedException({
        message: "Authentication required",
        description: "Sign in to access this customization draft.",
      });
    }
    if (draft.userId !== authUserId) {
      throw new CustomException({
        status: 403,
        code: "E403",
        message: "Access denied",
        description: "You do not have permission to access this customization draft.",
      });
    }
    return;
  }

  // Guest draft: verify guest session token when present
  if (draft.guestSessionToken) {
    const provided = getGuestSecretFromReq(req);
    if (!safeEqual(provided, draft.guestSessionToken)) {
      throw new CustomException({
        status: 403,
        code: "E403",
        message: "Invalid draft token",
        description: "Cannot access this guest customization draft.",
      });
    }
  }
}

function sanitizeSvgBuffer(buf: Buffer): Buffer {
  const text = buf.toString("utf8");
  if (!text.includes("<svg")) {
    throw new BadRequestException({ message: "Invalid SVG file." });
  }
  const lowered = text.toLowerCase();
  if (
    lowered.includes("<script") ||
    lowered.includes("javascript:") ||
    /\son[a-z]+\s*=/.test(lowered) ||
    lowered.includes("<foreignobject")
  ) {
    throw new BadRequestException({
      message: "Unsafe SVG content detected",
      description: "Scripts and event handlers are not allowed in uploaded logos.",
    });
  }
  return buf;
}

function parseDataUrl(dataUrl: string): { mime: string; buffer: Buffer } {
  const match = /^data:([^;,]+)(?:;charset=[^;,]+)?(;base64)?,([\s\S]+)$/i.exec(dataUrl);
  if (!match) {
    throw new BadRequestException({ message: "Invalid image data format." });
  }
  const mime = match[1].toLowerCase();
  const isBase64 = Boolean(match[2]);
  const payload = match[3];
  const buffer = isBase64
    ? Buffer.from(payload, "base64")
    : Buffer.from(decodeURIComponent(payload), "utf8");
  return { mime, buffer };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function replaceUrlMappingsInJson(value: any, replacements: Map<string, string>): any {
  if (!value || replacements.size === 0) return value;
  if (typeof value === "string") {
    let out = value;
    for (const [oldPart, newPart] of replacements.entries()) {
      if (out.includes(oldPart)) {
        out = out.split(oldPart).join(newPart);
      }
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceUrlMappingsInJson(item, replacements));
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const updated: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      updated[k] = replaceUrlMappingsInJson(v, replacements);
    }
    return updated;
  }
  return value;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function syncUserCustomDesignFromDraft(userId: string, draft: any) {
  const data = (draft.customizationData || {}) as Record<string, any>;
  const existing = await (client as any).userCustomDesign.findFirst({
    where: { userId, productSlug: draft.productSlug },
  });

  const payload = {
    draftUuid: draft.draftUuid,
    productId: draft.productId || null,
    productSlug: draft.productSlug,
    productName: draft.productName,
    colorName: draft.colorName || data.colorName || "Black",
    colorHex: draft.colorHex || data.colorHex || null,
    companyName: data.companyName || null,
    logoUrl:
      draft.croppedLogoUrl ||
      draft.originalLogoUrl ||
      data.frontLogoUrl ||
      data.backLogoUrl ||
      null,
    logoName: data.originalLogoName || data.logoName || null,
    originalLogoUrl: draft.originalLogoUrl || data.originalLogoUrl || null,
    bgRemovedLogoUrl: draft.bgRemovedLogoUrl || data.bgRemovedLogoUrl || null,
    croppedLogoUrl: draft.croppedLogoUrl || data.croppedLogoUrl || null,
    frontLogoUrl: data.frontLogoUrl || draft.croppedLogoUrl || draft.originalLogoUrl || null,
    backLogoUrl: data.backLogoUrl || null,
    leftLogoUrl: data.leftLogoUrl || null,
    rightLogoUrl: data.rightLogoUrl || null,
    frontPreviewUrl: draft.frontPreviewUrl || data.frontPreviewUrl || null,
    backPreviewUrl: draft.backPreviewUrl || data.backPreviewUrl || null,
    leftPreviewUrl: draft.leftPreviewUrl || data.leftPreviewUrl || null,
    rightPreviewUrl: draft.rightPreviewUrl || data.rightPreviewUrl || null,
    generatedMockupUrl: draft.generatedMockupUrl || data.generatedMockupUrl || null,
    frontPositionPreset: data.frontPositionPreset || null,
    backPositionPreset: data.backPositionPreset || null,
    printLocation:
      data.frontPositionPreset || data.backPositionPreset
        ? `${data.frontPositionPreset || "Left Chest"} + ${data.backPositionPreset || "Upper Back"}`
        : null,
    printType: draft.printType || data.printType || null,
    selectedColors: draft.selectedColors || data.selectedColors || null,
    frontElements: data.frontElements || null,
    backElements: data.backElements || null,
    leftElements: data.leftElements || data.customization?.views?.left?.layers || null,
    rightElements: data.rightElements || data.customization?.views?.right?.layers || null,
    tippingConfig: data.tipping || null,
    customizationData: data,
    embroideryNotes: data.printText || data.embroideryNotes || data.companyName || null,
  };

  if (existing) {
    await (client as any).userCustomDesign.update({
      where: { id: existing.id },
      data: payload,
    });
  } else {
    await (client as any).userCustomDesign.create({
      data: {
        id: crypto.randomUUID(),
        userId,
        ...payload,
      },
    });
  }
}

class CustomizationDraftsController {
  uploadLogo = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser?.userId || null;
      const body = (req.body || {}) as Record<string, any>;

      let fileBuffer: Buffer;
      let claimedMime = "";
      let originalName = "logo.png";
      let kind = "original";
      let draftUuid: string = crypto.randomUUID();

      const multipartFile = body?.file as MultipartFile | undefined;
      if (multipartFile && typeof multipartFile.toBuffer === "function") {
        claimedMime = (multipartFile.mimetype || "").toLowerCase();
        originalName = multipartFile.filename || "logo.png";
        kind = String(body?.kind?.value || body?.kind || "original").replace(/[^a-z0-9_-]/gi, "");
        const rawDraft = body?.draftUuid?.value || body?.draftUuid;
        if (typeof rawDraft === "string" && rawDraft.trim()) {
          draftUuid = rawDraft.trim().replace(/[^a-z0-9_-]/gi, "");
        }
        fileBuffer = await multipartFile.toBuffer();
      } else if (typeof body?.dataUrl === "string") {
        const parsed = parseDataUrl(body.dataUrl);
        claimedMime = parsed.mime;
        fileBuffer = parsed.buffer;
        originalName = String(body?.fileName || "logo.png");
        kind = String(body?.kind || "original").replace(/[^a-z0-9_-]/gi, "");
        if (typeof body?.draftUuid === "string" && body.draftUuid.trim()) {
          draftUuid = body.draftUuid.trim().replace(/[^a-z0-9_-]/gi, "");
        }
      } else {
        throw new BadRequestException({
          message: "No logo image provided",
          description: 'Send multipart "file" or JSON "dataUrl".',
        });
      }

      if (fileBuffer.length === 0 || fileBuffer.length > MAX_FILE_BYTES) {
        throw new BadRequestException({
          message: "Invalid logo size",
          description: "Logo file must be between 1 byte and 25 MB.",
        });
      }

      const extFromName = originalName.toLowerCase().split(".").pop() || "";
      if (extFromName && originalName.includes(".") && !ALLOWED_EXTENSIONS.has(extFromName)) {
        throw new BadRequestException({
          message: "Unsupported file format",
          description: "Allowed formats: PNG, JPG, JPEG, WEBP, HEIC, AVIF, SVG.",
        });
      }

      const isSvg = claimedMime === "image/svg+xml" || extFromName === "svg";
      let uploadBuffer: Buffer;
      let contentType: string;
      let finalExt: string;

      if (isSvg) {
        uploadBuffer = sanitizeSvgBuffer(fileBuffer);
        contentType = "image/svg+xml";
        finalExt = "svg";
      } else {
        if (claimedMime && !ALLOWED_RASTER_MIMES.has(claimedMime)) {
          throw new BadRequestException({
            message: "Unsupported image MIME type",
            description: "Only PNG, JPG, JPEG, WEBP, HEIC, AVIF, and SVG logos are allowed.",
          });
        }
        const detected = filetypeinfo(fileBuffer);
        const detectedMimes = detected.map((d) => d.mime).filter(Boolean) as string[];
        const magicOk =
          detectedMimes.length > 0
            ? detectedMimes.some((m) => ALLOWED_RASTER_MIMES.has(m))
            : true;
        if (!magicOk) {
          throw new BadRequestException({ message: "File content does not match an image." });
        }

        let meta: sharp.Metadata;
        try {
          meta = await sharp(fileBuffer, { limitInputPixels: MAX_PIXELS, failOn: "none" }).metadata();
        } catch {
          throw new BadRequestException({ message: "Invalid or corrupted image file." });
        }
        if (
          !meta.width ||
          !meta.height ||
          meta.width > MAX_DIMENSION ||
          meta.height > MAX_DIMENSION ||
          meta.width * meta.height > MAX_PIXELS
        ) {
          throw new BadRequestException({
            message: "Image dimensions too large",
            description: `Maximum ${MAX_DIMENSION}px per side.`,
          });
        }

        // Preserve PNG transparency cleanly; keep JPEG/WebP optimized
        if (meta.format === "jpeg" || claimedMime === "image/jpeg") {
          uploadBuffer = await sharp(fileBuffer, { limitInputPixels: MAX_PIXELS, failOn: "none" })
            .rotate()
            .resize({ width: 2500, height: 2500, fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 90 })
            .toBuffer();
          contentType = "image/jpeg";
          finalExt = "jpg";
        } else {
          uploadBuffer = await sharp(fileBuffer, { limitInputPixels: MAX_PIXELS, failOn: "none" })
            .rotate()
            .resize({ width: 2500, height: 2500, fit: "inside", withoutEnlargement: true })
            .png({ compressionLevel: 6 })
            .toBuffer();
          contentType = "image/png";
          finalExt = "png";
        }
      }

      if (!isS3Configured()) {
        return reply.status(200).send(
          fmt.formatResponse(
            { url: null, key: null, storedInS3: false, draftUuid },
            "S3 not configured; using client draft fallback"
          )
        );
      }

      const hash = crypto.createHash("sha256").update(uploadBuffer).digest("hex").slice(0, 16);
      const rawProductScope = String(
        body?.productSlug?.value ||
          body?.productSlug ||
          body?.productId?.value ||
          body?.productId ||
          "general"
      )
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-");
      const productScope = rawProductScope || "general";
      const folder = userId
        ? `teeszone/customers/${userId}/products/${productScope}/customizations/${draftUuid}`
        : `teeszone/tmp-custom-logos/${draftUuid}`;
      const key = `${folder}/${kind}-${hash}.${finalExt}`;

      try {
        // Deduplicate: reuse existing S3 object if exact same hash already uploaded for this draft
        const exists = await s3ObjectExists(key);
        const url = exists
          ? `/api/upload/media/${key}`
          : await uploadS3Object(key, uploadBuffer, contentType);

        if (!url) {
          return reply.status(200).send(
            fmt.formatResponse(
              { url: null, key: null, storedInS3: false, draftUuid },
              "S3 unavailable; using client draft fallback"
            )
          );
        }

        logger.info(
          { userId, draftUuid, kind, key, deduplicated: exists },
          "Customization asset stored in S3"
        );
        return reply.status(201).send(
          fmt.formatResponse(
            { url, key, hash, storedInS3: true, draftUuid },
            "Logo uploaded securely"
          )
        );
      } catch (s3Err) {
        logger.warn({ error: s3Err, draftUuid, kind }, "S3 upload failed, falling back safely");
        return reply.status(200).send(
          fmt.formatResponse(
            { url: null, key: null, storedInS3: false, draftUuid },
            "S3 unreachable; using fallback storage"
          )
        );
      }
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  removeBackground = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const body = (req.body || {}) as Record<string, any>;
      let fileBuffer: Buffer | null = null;
      let claimedMime = "";
      let originalName = "logo.png";

      const multipartFile = body?.file as MultipartFile | undefined;
      if (multipartFile && typeof multipartFile.toBuffer === "function") {
        claimedMime = (multipartFile.mimetype || "").toLowerCase();
        originalName = multipartFile.filename || "logo.png";
        fileBuffer = await multipartFile.toBuffer();
      } else if (typeof body?.dataUrl === "string" && body.dataUrl.startsWith("data:")) {
        const parsed = parseDataUrl(body.dataUrl);
        claimedMime = parsed.mime;
        fileBuffer = parsed.buffer;
        originalName = String(body?.fileName || "logo.png");
      } else if (typeof body?.imageUrl === "string" && body.imageUrl.trim()) {
        // Only allow loading objects from our own S3 bucket key (never arbitrary external URLs / SSRF)
        const s3Key = extractS3Key(body.imageUrl.trim());
        if (s3Key && isS3Configured()) {
          const s3 = getS3Client();
          if (s3) {
            const obj = await s3.send(
              new GetObjectCommand({ Bucket: config.s3_bucket_name, Key: s3Key })
            );
            if (obj.Body) {
              const chunks: Uint8Array[] = [];
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              for await (const c of obj.Body as any) chunks.push(c);
              fileBuffer = Buffer.concat(chunks);
              claimedMime = (obj.ContentType || "").toLowerCase();
            }
          }
        }
      }

      if (!fileBuffer || fileBuffer.length === 0) {
        throw new BadRequestException({
          message: "No logo image provided",
          description: 'Send multipart "file", JSON "dataUrl", or a valid stored media reference.',
        });
      }
      if (fileBuffer.length > MAX_FILE_BYTES) {
        throw new BadRequestException({
          message: "Image too large",
          description: "Maximum image size for background removal is 25 MB.",
        });
      }

      const extFromName = originalName.toLowerCase().split(".").pop() || "";
      const isSvg = claimedMime === "image/svg+xml" || extFromName === "svg";

      if (isSvg) {
        const sanitized = sanitizeSvgBuffer(fileBuffer);
        // Rasterize SVG at high resolution (1200px density) before running AI removal
        fileBuffer = await sharp(sanitized, { density: 200 })
          .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: false })
          .png()
          .toBuffer();
      } else {
        if (claimedMime && !ALLOWED_RASTER_MIMES.has(claimedMime)) {
          throw new BadRequestException({
            message: "Unsupported image format",
            description: "Allowed formats: PNG, JPG, JPEG, WEBP, HEIC, AVIF, SVG.",
          });
        }
        const detected = filetypeinfo(fileBuffer);
        const detectedMimes = detected.map((d) => d.mime).filter(Boolean) as string[];
        const magicOk =
          detectedMimes.length > 0
            ? detectedMimes.some((m) => ALLOWED_RASTER_MIMES.has(m))
            : true;
        if (!magicOk) {
          throw new BadRequestException({ message: "File content does not match a supported image." });
        }

        let meta: sharp.Metadata;
        try {
          meta = await sharp(fileBuffer, { limitInputPixels: MAX_PIXELS, failOn: "none" }).metadata();
        } catch {
          throw new BadRequestException({ message: "Invalid or corrupted image file." });
        }
        if (
          !meta.width ||
          !meta.height ||
          meta.width > MAX_DIMENSION ||
          meta.height > MAX_DIMENSION ||
          meta.width * meta.height > MAX_PIXELS
        ) {
          throw new BadRequestException({
            message: "Image dimensions too large",
            description: `Maximum ${MAX_DIMENSION}px per side.`,
          });
        }
      }

      const result = await removeBackgroundAI(fileBuffer);
      const imageDataUrl = `data:image/png;base64,${result.buffer.toString("base64")}`;

      return reply.status(200).send(
        fmt.formatResponse(
          {
            imageDataUrl,
            width: result.width,
            height: result.height,
            provider: result.provider,
            cached: result.cached,
          },
          "Background removed using AI"
        )
      );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  upsertDraft = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser?.userId || null;
      const b = (req.body || {}) as Record<string, any>;
      if (b.customizationData?.tipping) {
        await tippingService.validateCustomerTippingPayload(
          b.customizationData.tipping,
          b.productId || b.productSlug
        );
      }
      if (b.customizationData) {
        await tippingService.validateEmbroiderySelection(
          b.productId || b.productSlug,
          b.customizationData
        );
      }
      const draftUuid = (b.draftUuid && String(b.draftUuid).trim()) || crypto.randomUUID();

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const existing = await (client as any).customizationDraft.findUnique({
        where: { draftUuid },
      });

      const now = new Date();
      const expiresAt = new Date(
        now.getTime() + (userId ? USER_DRAFT_TTL_MS : GUEST_DRAFT_TTL_MS)
      );

      if (existing) {
        assertDraftAccess(existing, req);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const updated = await (client as any).customizationDraft.update({
          where: { id: existing.id },
          data: {
            productId: b.productId !== undefined ? b.productId : existing.productId,
            productSlug: b.productSlug || existing.productSlug,
            productName: b.productName || existing.productName,
            productVariantId:
              b.productVariantId !== undefined ? b.productVariantId : existing.productVariantId,
            colorName: b.colorName !== undefined ? b.colorName : existing.colorName,
            colorHex: b.colorHex !== undefined ? b.colorHex : existing.colorHex,
            selectedColors:
              b.selectedColors !== undefined
                ? b.selectedColors
                : b.customizationData?.selectedColors !== undefined
                  ? b.customizationData.selectedColors
                  : existing.selectedColors,
            printType:
              b.printType !== undefined
                ? b.printType
                : b.customizationData?.printType !== undefined
                  ? b.customizationData.printType
                  : existing.printType,
            customizationData: b.customizationData || existing.customizationData,
            originalLogoUrl:
              b.originalLogoUrl !== undefined ? b.originalLogoUrl : existing.originalLogoUrl,
            originalLogoKey:
              b.originalLogoKey !== undefined ? b.originalLogoKey : existing.originalLogoKey,
            bgRemovedLogoUrl:
              b.bgRemovedLogoUrl !== undefined
                ? b.bgRemovedLogoUrl
                : b.customizationData?.bgRemovedLogoUrl !== undefined
                  ? b.customizationData.bgRemovedLogoUrl
                  : existing.bgRemovedLogoUrl,
            bgRemovedLogoKey:
              b.bgRemovedLogoKey !== undefined ? b.bgRemovedLogoKey : existing.bgRemovedLogoKey,
            croppedLogoUrl:
              b.croppedLogoUrl !== undefined ? b.croppedLogoUrl : existing.croppedLogoUrl,
            croppedLogoKey:
              b.croppedLogoKey !== undefined ? b.croppedLogoKey : existing.croppedLogoKey,
            frontPreviewUrl:
              b.frontPreviewUrl !== undefined ? b.frontPreviewUrl : existing.frontPreviewUrl,
            frontPreviewKey:
              b.frontPreviewKey !== undefined ? b.frontPreviewKey : existing.frontPreviewKey,
            backPreviewUrl:
              b.backPreviewUrl !== undefined ? b.backPreviewUrl : existing.backPreviewUrl,
            backPreviewKey:
              b.backPreviewKey !== undefined ? b.backPreviewKey : existing.backPreviewKey,
            leftPreviewUrl:
              b.leftPreviewUrl !== undefined
                ? b.leftPreviewUrl
                : b.customizationData?.leftPreviewUrl !== undefined
                  ? b.customizationData.leftPreviewUrl
                  : existing.leftPreviewUrl,
            leftPreviewKey:
              b.leftPreviewKey !== undefined
                ? b.leftPreviewKey
                : b.customizationData?.leftPreviewKey !== undefined
                  ? b.customizationData.leftPreviewKey
                  : existing.leftPreviewKey,
            rightPreviewUrl:
              b.rightPreviewUrl !== undefined
                ? b.rightPreviewUrl
                : b.customizationData?.rightPreviewUrl !== undefined
                  ? b.customizationData.rightPreviewUrl
                  : existing.rightPreviewUrl,
            rightPreviewKey:
              b.rightPreviewKey !== undefined
                ? b.rightPreviewKey
                : b.customizationData?.rightPreviewKey !== undefined
                  ? b.customizationData.rightPreviewKey
                  : existing.rightPreviewKey,
            generatedMockupUrl:
              b.generatedMockupUrl !== undefined ? b.generatedMockupUrl : existing.generatedMockupUrl,
            generatedMockupKey:
              b.generatedMockupKey !== undefined ? b.generatedMockupKey : existing.generatedMockupKey,
            requiredMockupViews:
              b.requiredMockupViews !== undefined ? b.requiredMockupViews : existing.requiredMockupViews,
            isCompleted:
              Boolean(existing.isCompleted) ||
              (b.isCompleted !== undefined ? Boolean(b.isCompleted) : false) ||
              Boolean(b.customizationData?.isCompleted),
            status: b.status || (userId ? "SAVED" : existing.status),
            expiresAt,
          },
        });

        await customizationViewService
          .saveViewsForCustomization(updated.draftUuid, updated.customizationData || {})
          .catch((err) => {
            logger.warn({ err, draftUuid: updated.draftUuid }, "Failed to save customization_view_data");
          });

        if (userId && updated.isCompleted) {
          await syncUserCustomDesignFromDraft(userId, updated);
        }

        return reply
          .status(200)
          .send(
            fmt.formatResponse(
              { draft: serializeDraft(updated, !userId) },
              "Customization draft updated"
            )
          );
      }

      const guestSessionToken = userId ? null : crypto.randomBytes(24).toString("hex");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const created = await (client as any).customizationDraft.create({
        data: {
          id: crypto.randomUUID(),
          draftUuid,
          userId,
          productId: b.productId || null,
          productSlug: b.productSlug,
          productName: b.productName,
          productVariantId: b.productVariantId || null,
          colorName: b.colorName || null,
          colorHex: b.colorHex || null,
          selectedColors: b.selectedColors ?? b.customizationData?.selectedColors ?? null,
          printType: b.printType ?? b.customizationData?.printType ?? null,
          customizationData: b.customizationData || {},
          originalLogoUrl: b.originalLogoUrl || null,
          originalLogoKey: b.originalLogoKey || extractS3Key(b.originalLogoUrl || "") || null,
          bgRemovedLogoUrl: b.bgRemovedLogoUrl ?? b.customizationData?.bgRemovedLogoUrl ?? null,
          bgRemovedLogoKey:
            b.bgRemovedLogoKey ||
            extractS3Key(b.bgRemovedLogoUrl || b.customizationData?.bgRemovedLogoUrl || "") ||
            null,
          croppedLogoUrl: b.croppedLogoUrl || null,
          croppedLogoKey: b.croppedLogoKey || extractS3Key(b.croppedLogoUrl || "") || null,
          frontPreviewUrl: b.frontPreviewUrl || null,
          frontPreviewKey: b.frontPreviewKey || extractS3Key(b.frontPreviewUrl || "") || null,
          backPreviewUrl: b.backPreviewUrl || null,
          backPreviewKey: b.backPreviewKey || extractS3Key(b.backPreviewUrl || "") || null,
          leftPreviewUrl: b.leftPreviewUrl ?? b.customizationData?.leftPreviewUrl ?? null,
          leftPreviewKey:
            b.leftPreviewKey ||
            b.customizationData?.leftPreviewKey ||
            extractS3Key(b.leftPreviewUrl || b.customizationData?.leftPreviewUrl || "") ||
            null,
          rightPreviewUrl: b.rightPreviewUrl ?? b.customizationData?.rightPreviewUrl ?? null,
          rightPreviewKey:
            b.rightPreviewKey ||
            b.customizationData?.rightPreviewKey ||
            extractS3Key(b.rightPreviewUrl || b.customizationData?.rightPreviewUrl || "") ||
            null,
          generatedMockupUrl: b.generatedMockupUrl || null,
          generatedMockupKey:
            b.generatedMockupKey || extractS3Key(b.generatedMockupUrl || "") || null,
          requiredMockupViews: b.requiredMockupViews || null,
          isCompleted: Boolean(b.isCompleted ?? b.customizationData?.isCompleted),
          status: b.status || (userId ? "SAVED" : "GUEST_DRAFT"),
          guestSessionToken,
          expiresAt,
        },
      });

      await customizationViewService
        .saveViewsForCustomization(created.draftUuid, created.customizationData || {})
        .catch((err) => {
          logger.warn({ err, draftUuid: created.draftUuid }, "Failed to save customization_view_data");
        });

      if (userId && created.isCompleted) {
        await syncUserCustomDesignFromDraft(userId, created);
      }

      return reply
        .status(201)
        .send(
          fmt.formatResponse(
            { draft: serializeDraft(created, !userId) },
            "Customization draft saved"
          )
        );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  updateDraft = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { draftUuid } = (req.params || {}) as { draftUuid: string };
      const b = (req.body || {}) as Record<string, any>;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const existing = await (client as any).customizationDraft.findUnique({
        where: { draftUuid },
      });
      if (!existing) {
        throw new NotFoundException({ message: "Customization draft not found" });
      }
      assertDraftAccess(existing, req);
      if (b.customizationData?.tipping) {
        await tippingService.validateCustomerTippingPayload(
          b.customizationData.tipping,
          b.productId || b.productSlug || existing.productId || existing.productSlug
        );
      }
      if (b.customizationData) {
        await tippingService.validateEmbroiderySelection(
          b.productId || b.productSlug || existing.productId || existing.productSlug,
          b.customizationData
        );
      }

      const userId = req.authUser?.userId || existing.userId;
      const expiresAt = new Date(
        Date.now() + (userId ? USER_DRAFT_TTL_MS : GUEST_DRAFT_TTL_MS)
      );

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const updated = await (client as any).customizationDraft.update({
        where: { id: existing.id },
        data: {
          ...(b.productId !== undefined ? { productId: b.productId } : {}),
          ...(b.productSlug !== undefined ? { productSlug: b.productSlug } : {}),
          ...(b.productName !== undefined ? { productName: b.productName } : {}),
          ...(b.productVariantId !== undefined ? { productVariantId: b.productVariantId } : {}),
          ...(b.colorName !== undefined ? { colorName: b.colorName } : {}),
          ...(b.colorHex !== undefined ? { colorHex: b.colorHex } : {}),
          ...(b.selectedColors !== undefined
            ? { selectedColors: b.selectedColors }
            : b.customizationData?.selectedColors !== undefined
              ? { selectedColors: b.customizationData.selectedColors }
              : {}),
          ...(b.printType !== undefined
            ? { printType: b.printType }
            : b.customizationData?.printType !== undefined
              ? { printType: b.customizationData.printType }
              : {}),
          ...(b.customizationData !== undefined ? { customizationData: b.customizationData } : {}),
          ...(b.originalLogoUrl !== undefined ? { originalLogoUrl: b.originalLogoUrl } : {}),
          ...(b.originalLogoKey !== undefined ? { originalLogoKey: b.originalLogoKey } : {}),
          ...(b.bgRemovedLogoUrl !== undefined ? { bgRemovedLogoUrl: b.bgRemovedLogoUrl } : {}),
          ...(b.bgRemovedLogoKey !== undefined ? { bgRemovedLogoKey: b.bgRemovedLogoKey } : {}),
          ...(b.croppedLogoUrl !== undefined ? { croppedLogoUrl: b.croppedLogoUrl } : {}),
          ...(b.croppedLogoKey !== undefined ? { croppedLogoKey: b.croppedLogoKey } : {}),
          ...(b.frontPreviewUrl !== undefined ? { frontPreviewUrl: b.frontPreviewUrl } : {}),
          ...(b.frontPreviewKey !== undefined ? { frontPreviewKey: b.frontPreviewKey } : {}),
          ...(b.backPreviewUrl !== undefined ? { backPreviewUrl: b.backPreviewUrl } : {}),
          ...(b.backPreviewKey !== undefined ? { backPreviewKey: b.backPreviewKey } : {}),
          ...(b.leftPreviewUrl !== undefined ? { leftPreviewUrl: b.leftPreviewUrl } : {}),
          ...(b.leftPreviewKey !== undefined ? { leftPreviewKey: b.leftPreviewKey } : {}),
          ...(b.rightPreviewUrl !== undefined ? { rightPreviewUrl: b.rightPreviewUrl } : {}),
          ...(b.rightPreviewKey !== undefined ? { rightPreviewKey: b.rightPreviewKey } : {}),
          ...(b.generatedMockupUrl !== undefined ? { generatedMockupUrl: b.generatedMockupUrl } : {}),
          ...(b.generatedMockupKey !== undefined ? { generatedMockupKey: b.generatedMockupKey } : {}),
          ...(b.requiredMockupViews !== undefined ? { requiredMockupViews: b.requiredMockupViews } : {}),
          ...(b.isCompleted !== undefined || existing.isCompleted
            ? { isCompleted: Boolean(existing.isCompleted) || Boolean(b.isCompleted) }
            : {}),
          ...(b.status !== undefined ? { status: b.status } : {}),
          expiresAt,
        },
      });

      await customizationViewService
        .saveViewsForCustomization(updated.draftUuid, updated.customizationData || {})
        .catch((err) => {
          logger.warn({ err, draftUuid: updated.draftUuid }, "Failed to save customization_view_data");
        });

      if (userId && updated.isCompleted) {
        await syncUserCustomDesignFromDraft(userId, updated);
      }

      return reply
        .status(200)
        .send(fmt.formatResponse({ draft: serializeDraft(updated) }, "Customization draft updated"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  getDraft = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { draftUuid } = (req.params || {}) as { draftUuid: string };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const draft = await (client as any).customizationDraft.findUnique({
        where: { draftUuid },
      });

      if (!draft) {
        throw new NotFoundException({ message: "Customization draft not found" });
      }
      assertDraftAccess(draft, req);

      if (draft.status === "GUEST_DRAFT" && draft.expiresAt && new Date(draft.expiresAt) < new Date()) {
        throw new NotFoundException({ message: "Customization draft has expired" });
      }

      return reply
        .status(200)
        .send(fmt.formatResponse({ draft: serializeDraft(draft) }, "Customization draft retrieved"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  listMyDrafts = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const drafts = await (client as any).customizationDraft.findMany({
        where: { userId, status: { not: "EXPIRED" } },
        orderBy: { updatedAt: "desc" },
        take: 50,
      });

      return reply.status(200).send(
        fmt.formatResponse(
          { drafts: drafts.map((d: unknown) => serializeDraft(d)) },
          "Customer customization drafts retrieved"
        )
      );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  getLatestByProduct = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const { productSlug } = (req.params || {}) as { productSlug: string };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const draft = await (client as any).customizationDraft.findFirst({
        where: {
          userId,
          productSlug,
          status: { in: ["SAVED", "GUEST_DRAFT", "CART"] },
        },
        orderBy: { updatedAt: "desc" },
      });

      return reply
        .status(200)
        .send(
          fmt.formatResponse(
            { draft: draft ? serializeDraft(draft) : null },
            "Latest customization draft retrieved"
          )
        );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  claimDrafts = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const { drafts: items } = (req.body || {}) as {
        drafts: Array<{ draftUuid: string; guestSecret?: string | null }>;
      };

      const claimed = [];
      const seenUuids = new Set<string>();

      for (const item of items) {
        if (!item?.draftUuid || seenUuids.has(item.draftUuid)) continue;
        seenUuids.add(item.draftUuid);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const draft = await (client as any).customizationDraft.findUnique({
          where: { draftUuid: item.draftUuid },
        });
        if (!draft) continue;

        // If already owned by another user, do not allow hijacking
        if (draft.userId && draft.userId !== userId) {
          logger.warn(
            { draftUuid: item.draftUuid, attemptedBy: userId },
            "Blocked attempt to claim another user's customization draft"
          );
          continue;
        }

        // If already owned by this user, return idempotently without duplicating
        if (draft.userId === userId) {
          claimed.push(serializeDraft(draft));
          continue;
        }

        // Verify guest secret if set on the guest draft
        if (draft.guestSessionToken && !safeEqual(item.guestSecret, draft.guestSessionToken)) {
          logger.warn(
            { draftUuid: item.draftUuid, attemptedBy: userId },
            "Guest secret mismatch when claiming customization draft"
          );
          continue;
        }

        // Move temporary S3 assets to permanent customer location organized by customer/product/customization
        const keyFields = [
          ["originalLogoKey", "originalLogoUrl"],
          ["bgRemovedLogoKey", "bgRemovedLogoUrl"],
          ["croppedLogoKey", "croppedLogoUrl"],
          ["frontPreviewKey", "frontPreviewUrl"],
          ["backPreviewKey", "backPreviewUrl"],
          ["leftPreviewKey", "leftPreviewUrl"],
          ["rightPreviewKey", "rightPreviewUrl"],
          ["generatedMockupKey", "generatedMockupUrl"],
        ] as const;

        const replacements = new Map<string, string>();
        const tempKeysToDelete: string[] = [];
        const productScope = String(draft.productSlug || draft.productId || "general")
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, "-");
        const updates: Record<string, any> = {
          userId,
          status: draft.status === "ORDERED" ? "ORDERED" : "SAVED",
          guestSessionToken: null,
          expiresAt: new Date(Date.now() + USER_DRAFT_TTL_MS),
        };

        for (const [keyField, urlField] of keyFields) {
          const currentKey =
            (draft[keyField] as string | null) || extractS3Key(draft[urlField] || "");
          if (currentKey && currentKey.startsWith("teeszone/tmp-custom-logos/")) {
            const filePart = currentKey.split("/").pop() || `${keyField}.png`;
            const permanentKey = `teeszone/customers/${userId}/products/${productScope}/customizations/${draft.draftUuid}/${filePart}`;
            const copied = await copyS3Object(currentKey, permanentKey);
            if (copied) {
              updates[keyField] = permanentKey;
              if (typeof draft[urlField] === "string") {
                updates[urlField] = draft[urlField].split(currentKey).join(permanentKey);
              } else {
                updates[urlField] = `/api/upload/media/${permanentKey}`;
              }
              replacements.set(currentKey, permanentKey);
              tempKeysToDelete.push(currentKey);
            }
          }
        }

        if (replacements.size > 0 && draft.customizationData) {
          updates.customizationData = replaceUrlMappingsInJson(
            draft.customizationData,
            replacements
          );
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const updatedDraft = await (client as any).customizationDraft.update({
          where: { id: draft.id },
          data: updates,
        });

        await syncUserCustomDesignFromDraft(userId, updatedDraft);
        await logoAssetService.claimAssetsForDraft(draft.draftUuid, userId).catch((err) => {
          logger.warn({ err, draftUuid: draft.draftUuid }, "Failed to claim logo assets for draft");
        });

        // Clean up moved temp S3 objects only if nothing else references them
        for (const oldKey of tempKeysToDelete) {
          const stillUsed = await isS3KeyReferenced(oldKey, updatedDraft.id);
          if (!stillUsed) {
            void deleteS3ObjectByKey(oldKey);
          }
        }

        claimed.push(serializeDraft(updatedDraft));
      }

      return reply.status(200).send(
        fmt.formatResponse({ drafts: claimed }, "Guest customization drafts associated with account")
      );
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  attachToCart = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const userId = req.authUser!.userId;
      const { draftUuid } = (req.params || {}) as { draftUuid: string };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const draft = await (client as any).customizationDraft.findUnique({
        where: { draftUuid },
      });
      if (!draft) {
        throw new NotFoundException({ message: "Customization draft not found" });
      }
      assertDraftAccess(draft, req);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const updated = await (client as any).customizationDraft.update({
        where: { id: draft.id },
        data: {
          userId,
          status: draft.status === "ORDERED" ? "ORDERED" : "CART",
          expiresAt: new Date(Date.now() + USER_DRAFT_TTL_MS),
        },
      });

      return reply
        .status(200)
        .send(fmt.formatResponse({ draft: serializeDraft(updated) }, "Draft attached to cart"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  deleteDraft = async (req: FastifyRequest<any>, reply: FastifyReply) => {
    try {
      const { draftUuid } = (req.params || {}) as { draftUuid: string };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const draft = await (client as any).customizationDraft.findUnique({
        where: { draftUuid },
      });
      if (!draft) {
        return reply
          .status(200)
          .send(fmt.formatResponse({ deleted: true }, "Customization draft already removed"));
      }
      assertDraftAccess(draft, req);

      // Do not delete S3 assets if draft is attached to an order
      if (draft.status !== "ORDERED") {
        const candidateKeys = Array.from(
          new Set(
            [
              draft.originalLogoKey,
              draft.croppedLogoKey,
              draft.frontPreviewKey,
              draft.backPreviewKey,
            ].filter(Boolean) as string[]
          )
        );
        for (const key of candidateKeys) {
          const stillUsed = await isS3KeyReferenced(key, draft.id);
          if (!stillUsed) {
            void deleteS3ObjectByKey(key);
          }
        }
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client as any).customizationDraft.delete({ where: { id: draft.id } });

      return reply
        .status(200)
        .send(fmt.formatResponse({ deleted: true }, "Customization draft deleted"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };

  cleanupExpired = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const result = await cleanupExpiredDrafts();
      return reply
        .status(200)
        .send(fmt.formatResponse(result, "Expired guest customization drafts cleaned up"));
    } catch (error) {
      captureRequestError(error, req);
      sendError(reply, error);
    }
  };
}

export default new CustomizationDraftsController();
