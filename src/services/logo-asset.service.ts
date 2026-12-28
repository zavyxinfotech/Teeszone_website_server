import crypto from "crypto";
import { FastifyRequest } from "fastify";
import { BadRequestException } from "../exception/badrequest.exception";
import { CustomException } from "../exception/custom.exception";
import { NotFoundException } from "../exception/notfound.exception";
import { UnauthorizedException } from "../exception/unauthorized.exception";
import logger from "../utils/logger";
import client from "../utils/prisma";
import { removeBackgroundAI } from "./background-removal.service";
import { isS3KeyReferenced } from "./draft-cleanup.service";
import {
  rasterizeSvgForAiRemoval,
  validateLogoImageBuffer,
} from "./image-processing.service";
import {
  buildLogoS3Key,
  deleteS3ObjectByKey,
  extractS3Key,
  getPresignedLogoUrl,
  getS3ObjectBuffer,
  isS3Configured,
  uploadPrivateS3Object,
} from "./s3.service";

export interface LogoAssetDTO {
  id: number;
  user_id: string | null;
  draft_uuid: string | null;
  original_file_name: string;
  file_type: string;
  original_width: number;
  original_height: number;
  processing_status: string;
  background_removed: boolean;
  selected_color_id: number | null;
  original_url: string | null;
  processed_url: string | null;
  final_url: string | null;
  stored_in_s3: boolean;
  guest_secret?: string;
  created_at: Date;
  updated_at: Date;
}

function safeEqual(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function extractLogoSecret(req: FastifyRequest<any>): string | null {
  const h = req.headers["x-logo-secret"] || req.headers["x-draft-secret"];
  if (typeof h === "string" && h.trim()) return h.trim();
  const q = (req.query as Record<string, unknown> | undefined)?.secret;
  if (typeof q === "string" && q.trim()) return q.trim();
  const b = (req.body as Record<string, unknown> | undefined)?.guestSecret;
  if (typeof b === "string" && b.trim()) return b.trim();
  return null;
}

export async function assertLogoAssetAccess(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  asset: any,
  req: FastifyRequest<any>
): Promise<void> {
  const authUserId = req.authUser?.userId;
  if (authUserId) {
    if (asset.userId === authUserId) return;
    const adminCheck = await client.user.findUnique({
      where: { id: authUserId },
      select: { role: true },
    });
    if (adminCheck?.role === "ADMIN") return;
  }

  if (asset.userId) {
    if (!authUserId) {
      throw new UnauthorizedException({
        message: "Authentication required",
        description: "Sign in to access this logo asset.",
      });
    }
    throw new CustomException({
      status: 403,
      code: "E403",
      message: "Access denied",
      description: "You do not have permission to access this logo asset.",
    });
  }

  if (asset.guestSessionToken) {
    const provided = extractLogoSecret(req);
    if (!safeEqual(provided, asset.guestSessionToken)) {
      throw new CustomException({
        status: 403,
        code: "E403",
        message: "Invalid asset token",
        description: "Cannot access this guest logo asset.",
      });
    }
  }
}

async function resolveLogoAccessUrl(
  assetId: bigint,
  s3Key: string | null | undefined,
  variant: "original" | "processed" | "final",
  guestSecret?: string | null
): Promise<string | null> {
  if (!s3Key || s3Key.startsWith("local-pending/")) return null;
  const presigned = await getPresignedLogoUrl(s3Key, 900);
  if (presigned) return presigned;
  const suffix = guestSecret ? `&secret=${encodeURIComponent(guestSecret)}` : "";
  return `/api/logo/${Number(assetId)}/file?variant=${variant}${suffix}`;
}

async function serializeLogoAsset(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  row: any,
  includeGuestSecret = false
): Promise<LogoAssetDTO> {
  const secretForUrl = row.guestSessionToken || null;
  const [originalUrl, processedUrl, finalUrl] = await Promise.all([
    resolveLogoAccessUrl(row.id, row.originalS3Key, "original", secretForUrl),
    resolveLogoAccessUrl(row.id, row.processedS3Key, "processed", secretForUrl),
    resolveLogoAccessUrl(row.id, row.finalS3Key, "final", secretForUrl),
  ]);

  const storedInS3 = Boolean(
    isS3Configured() && row.originalS3Key && !row.originalS3Key.startsWith("local-pending/")
  );

  return {
    id: Number(row.id),
    user_id: row.userId || null,
    draft_uuid: row.draftUuid || null,
    original_file_name: row.originalFileName,
    file_type: row.fileType,
    original_width: row.originalWidth,
    original_height: row.originalHeight,
    processing_status: row.processingStatus,
    background_removed: Boolean(row.backgroundRemoved),
    selected_color_id: row.selectedColorId ? Number(row.selectedColorId) : null,
    original_url: originalUrl,
    processed_url: processedUrl,
    final_url: finalUrl,
    stored_in_s3: storedInS3,
    ...(includeGuestSecret && row.guestSessionToken
      ? { guest_secret: row.guestSessionToken }
      : {}),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

class LogoAssetService {
  async uploadOriginalLogo(params: {
    fileBuffer: Buffer;
    claimedMime?: string;
    fileName?: string;
    userId?: string | null;
    draftUuid?: string | null;
    guestSecret?: string | null;
  }): Promise<{ asset: LogoAssetDTO }> {
    const validated = await validateLogoImageBuffer(
      params.fileBuffer,
      params.claimedMime || "",
      params.fileName || "logo.png"
    );

    const ownerScope = params.userId || params.draftUuid || "guest";
    const s3Key = buildLogoS3Key("original", validated.ext, ownerScope);

    let storedKey = `local-pending/${s3Key}`;
    if (isS3Configured()) {
      try {
        const uploaded = await uploadPrivateS3Object(
          s3Key,
          validated.buffer,
          validated.contentType
        );
        if (uploaded?.key) storedKey = uploaded.key;
      } catch (err) {
        logger.warn({ err, s3Key }, "S3 original logo upload failed; retaining metadata locally");
      }
    }

    const guestSessionToken = params.userId
      ? null
      : params.guestSecret || crypto.randomBytes(24).toString("hex");

    const created = await client.logoAsset.create({
      data: {
        userId: params.userId || null,
        draftUuid: params.draftUuid || null,
        guestSessionToken,
        originalS3Key: storedKey,
        originalFileName: (params.fileName || `logo.${validated.ext}`).slice(0, 255),
        fileType: validated.contentType,
        originalWidth: validated.width,
        originalHeight: validated.height,
        processingStatus: "UPLOADED",
        backgroundRemoved: false,
      },
    });

    return { asset: await serializeLogoAsset(created, !params.userId) };
  }

  async processBackgroundRemoval(params: {
    req?: FastifyRequest<any>;
    logoAssetId?: bigint | null;
    fileBuffer?: Buffer | null;
    claimedMime?: string;
    fileName?: string;
    imageUrl?: string;
    userId?: string | null;
    draftUuid?: string | null;
    force?: boolean;
  }): Promise<{
    imageDataUrl: string;
    width: number;
    height: number;
    provider: string;
    cached: boolean;
    logoAsset: LogoAssetDTO | null;
  }> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let assetRecord: any = null;
    if (params.logoAssetId) {
      assetRecord = await client.logoAsset.findFirst({
        where: { id: params.logoAssetId, isDeleted: false },
      });
      if (!assetRecord) {
        throw new NotFoundException({ message: "Logo asset not found" });
      }
      if (params.req) {
        await assertLogoAssetAccess(assetRecord, params.req);
      }

      // Avoid duplicate AI processing when already processed and available in S3
      if (
        !params.force &&
        assetRecord.backgroundRemoved &&
        assetRecord.processingStatus === "BACKGROUND_REMOVED_V2" &&
        assetRecord.processedS3Key &&
        !assetRecord.processedS3Key.startsWith("local-pending/") &&
        isS3Configured()
      ) {
        try {
          const existingObj = await getS3ObjectBuffer(assetRecord.processedS3Key);
          if (existingObj?.buffer) {
            return {
              imageDataUrl: `data:image/png;base64,${existingObj.buffer.toString("base64")}`,
              width: assetRecord.originalWidth || 0,
              height: assetRecord.originalHeight || 0,
              provider: "s3-cached",
              cached: true,
              logoAsset: await serializeLogoAsset(assetRecord, false),
            };
          }
        } catch (err) {
          logger.warn({ err, key: assetRecord.processedS3Key }, "Failed to read cached processed S3 object");
        }
      }
    }

    let sourceBuffer = params.fileBuffer || null;
    let sourceMime = params.claimedMime || "";
    let sourceName = params.fileName || assetRecord?.originalFileName || "logo.png";

    if (!sourceBuffer && assetRecord?.originalS3Key && !assetRecord.originalS3Key.startsWith("local-pending/")) {
      const s3Obj = await getS3ObjectBuffer(assetRecord.originalS3Key);
      if (s3Obj?.buffer) {
        sourceBuffer = s3Obj.buffer;
        sourceMime = s3Obj.contentType;
      }
    }

    if (!sourceBuffer && params.imageUrl) {
      const key = extractS3Key(params.imageUrl);
      if (key && isS3Configured()) {
        const s3Obj = await getS3ObjectBuffer(key);
        if (s3Obj?.buffer) {
          sourceBuffer = s3Obj.buffer;
          sourceMime = s3Obj.contentType;
        }
      }
    }

    if (!sourceBuffer || sourceBuffer.length === 0) {
      throw new BadRequestException({
        message: "No logo image provided",
        description: 'Send multipart "file", JSON "dataUrl", or a valid "logoAssetId".',
      });
    }

    const validated = await validateLogoImageBuffer(sourceBuffer, sourceMime, sourceName);
    const aiInputBuffer = validated.isSvg
      ? await rasterizeSvgForAiRemoval(validated.buffer)
      : validated.buffer;

    const result = await removeBackgroundAI(aiInputBuffer);
    const imageDataUrl = `data:image/png;base64,${result.buffer.toString("base64")}`;

    if (assetRecord) {
      let processedS3Key: string | null = assetRecord.processedS3Key;
      const ownerScope = assetRecord.userId || assetRecord.draftUuid || params.userId || "guest";
      if (isS3Configured()) {
        const nextKey = buildLogoS3Key("processed", "png", ownerScope);
        try {
          const uploaded = await uploadPrivateS3Object(nextKey, result.buffer, "image/png");
          if (uploaded?.key) {
            processedS3Key = uploaded.key;
          }
        } catch (err) {
          logger.warn({ err, nextKey }, "S3 processed logo upload failed; returning inline PNG");
        }
      }

      assetRecord = await client.logoAsset.update({
        where: { id: assetRecord.id },
        data: {
          processedS3Key,
          backgroundRemoved: true,
          processingStatus: "BACKGROUND_REMOVED_V2",
        },
      });
    }

    return {
      imageDataUrl,
      width: result.width,
      height: result.height,
      provider: result.provider,
      cached: result.cached,
      logoAsset: assetRecord ? await serializeLogoAsset(assetRecord, false) : null,
    };
  }

  async getAsset(id: bigint, req: FastifyRequest<any>): Promise<LogoAssetDTO> {
    const asset = await client.logoAsset.findFirst({
      where: { id, isDeleted: false },
    });
    if (!asset) {
      throw new NotFoundException({ message: "Logo asset not found" });
    }
    await assertLogoAssetAccess(asset, req);
    return serializeLogoAsset(asset, false);
  }

  async getAuthorizedVariantBuffer(
    id: bigint,
    variant: "original" | "processed" | "final",
    req: FastifyRequest<any>
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const asset = await client.logoAsset.findFirst({
      where: { id, isDeleted: false },
    });
    if (!asset) {
      throw new NotFoundException({ message: "Logo asset not found" });
    }
    await assertLogoAssetAccess(asset, req);

    const key =
      variant === "processed"
        ? asset.processedS3Key
        : variant === "final"
          ? asset.finalS3Key
          : asset.originalS3Key;

    if (!key || key.startsWith("local-pending/") || !isS3Configured()) {
      throw new NotFoundException({ message: "Asset file is not stored in S3" });
    }
    const obj = await getS3ObjectBuffer(key);
    if (!obj) {
      throw new NotFoundException({ message: "Asset file not found in S3" });
    }
    return obj;
  }

  async saveFinalLogo(params: {
    id: bigint;
    req: FastifyRequest<any>;
    fileBuffer?: Buffer | null;
    claimedMime?: string;
    selectedColorId?: number | null;
    backgroundRemoved?: boolean;
    draftUuid?: string | null;
  }): Promise<LogoAssetDTO> {
    const existing = await client.logoAsset.findFirst({
      where: { id: params.id, isDeleted: false },
    });
    if (!existing) {
      throw new NotFoundException({ message: "Logo asset not found" });
    }
    await assertLogoAssetAccess(existing, params.req);

    if (params.selectedColorId !== undefined && params.selectedColorId !== null) {
      const color = await client.logoColor.findFirst({
        where: { id: BigInt(params.selectedColorId), isDeleted: false },
      });
      if (!color) {
        throw new BadRequestException({
          message: "Selected logo colour does not exist",
        });
      }
    }

    let finalS3Key = existing.finalS3Key;
    if (params.fileBuffer && params.fileBuffer.length > 0) {
      const validated = await validateLogoImageBuffer(
        params.fileBuffer,
        params.claimedMime || "image/png",
        existing.originalFileName || "final-logo.png"
      );
      if (isS3Configured()) {
        const ownerScope =
          params.req.authUser?.userId || existing.userId || params.draftUuid || existing.draftUuid || "guest";
        const candidateKey = buildLogoS3Key("final", validated.ext, ownerScope);
        try {
          const uploaded = await uploadPrivateS3Object(
            candidateKey,
            validated.buffer,
            validated.contentType
          );
          if (uploaded?.key) finalS3Key = uploaded.key;
        } catch (err) {
          logger.warn({ err, candidateKey }, "Failed to upload final logo to S3");
        }
      }
    }

    const updated = await client.logoAsset.update({
      where: { id: existing.id },
      data: {
        ...(finalS3Key ? { finalS3Key } : {}),
        ...(params.selectedColorId !== undefined
          ? { selectedColorId: params.selectedColorId !== null ? BigInt(params.selectedColorId) : null }
          : {}),
        ...(params.backgroundRemoved !== undefined
          ? { backgroundRemoved: params.backgroundRemoved }
          : {}),
        ...(params.draftUuid !== undefined ? { draftUuid: params.draftUuid } : {}),
        ...(params.req.authUser?.userId && !existing.userId
          ? { userId: params.req.authUser.userId }
          : {}),
        processingStatus: "FINALIZED",
      },
    });

    return serializeLogoAsset(updated, false);
  }

  async deleteTemporaryAsset(id: bigint, req: FastifyRequest<any>): Promise<{ deleted: boolean }> {
    const asset = await client.logoAsset.findFirst({
      where: { id, isDeleted: false },
    });
    if (!asset) {
      return { deleted: true };
    }
    await assertLogoAssetAccess(asset, req);

    // Do not destroy S3 keys if finalized or referenced in drafts/orders
    if (asset.processingStatus !== "FINALIZED") {
      const candidateKeys = [asset.originalS3Key, asset.processedS3Key].filter(
        (k): k is string => Boolean(k && !k.startsWith("local-pending/"))
      );
      for (const key of candidateKeys) {
        const stillUsed = await isS3KeyReferenced(key);
        if (!stillUsed) {
          void deleteS3ObjectByKey(key);
        }
      }
    }

    await client.logoAsset.update({
      where: { id: asset.id },
      data: { isDeleted: true },
    });

    return { deleted: true };
  }

  async claimAssetsForDraft(draftUuid: string, userId: string): Promise<void> {
    if (!draftUuid || !userId) return;
    await client.logoAsset.updateMany({
      where: { draftUuid, userId: null, isDeleted: false },
      data: { userId },
    });
  }
}

export default new LogoAssetService();
