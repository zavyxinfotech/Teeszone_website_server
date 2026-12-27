import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "crypto";
import { config } from "../config";
import logger from "../utils/logger";

export const LOGO_S3_PREFIXES = {
  original: "teeszone-assets/logo-uploads/original",
  processed: "teeszone-assets/logo-processed/background-removed",
  final: "teeszone-assets/logo-final/customized",
} as const;

export const TSHIRT_COLOR_S3_PREFIX = "teeszone-assets/tshirt-colors";
export const TIPPING_MASK_S3_PREFIX = "teeszone-assets/tipping-masks";

let cachedS3Client: S3Client | null = null;

export function isS3Configured(): boolean {
  return Boolean(
    config.s3_bucket_name &&
      config.aws_access_key_id &&
      config.aws_secret_access_key &&
      config.aws_region
  );
}

export function getS3Client(): S3Client | null {
  if (!isS3Configured()) {
    return null;
  }
  if (!cachedS3Client) {
    cachedS3Client = new S3Client({
      region: config.aws_region,
      endpoint: config.s3_endpoint || undefined,
      credentials: {
        accessKeyId: config.aws_access_key_id,
        secretAccessKey: config.aws_secret_access_key,
      },
    });
  }
  return cachedS3Client;
}

/**
 * Extracts S3 Key from an image URL if it belongs to our S3 bucket or media proxy.
 * Example: https://teeszone-catalogue-images-2026.s3.ap-southeast-2.amazonaws.com/teeszone/abcd.webp
 * or /shop/api/upload/media/teeszone/tmp-custom-logos/abcd.png
 * Returns key: "teeszone/abcd.webp"
 */
export function extractS3Key(url: string): string | null {
  if (!url || typeof url !== "string") return null;
  if (url.startsWith("data:") || url.startsWith("blob:")) return null;

  if (url.includes("/upload/media/")) {
    const parts = url.split("/upload/media/");
    if (parts[1]) return parts[1].split("?")[0].replace(/^\//, "");
  }

  if (config.s3_bucket_name && url.includes(config.s3_bucket_name)) {
    try {
      const parsed = new URL(url);
      const key = parsed.pathname.replace(/^\//, "");
      return key || null;
    } catch {
      // Ignore URL parse error
    }
  }

  if (url.includes("/teeszone-assets/")) {
    const index = url.indexOf("teeszone-assets/");
    if (index !== -1) return url.substring(index).split("?")[0];
  }

  if (url.startsWith("/teeszone-assets/") || url.startsWith("teeszone-assets/")) {
    return url.replace(/^\//, "").split("?")[0];
  }

  if (url.includes("/teeszone/")) {
    const index = url.indexOf("teeszone/");
    if (index !== -1) return url.substring(index).split("?")[0];
  }

  if (url.startsWith("/teeszone/") || url.startsWith("teeszone/")) {
    return url.replace(/^\//, "").split("?")[0];
  }

  return null;
}

export async function s3ObjectExists(key: string): Promise<boolean> {
  const s3 = getS3Client();
  if (!s3 || !key) return false;
  try {
    await s3.send(
      new HeadObjectCommand({
        Bucket: config.s3_bucket_name,
        Key: key,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export async function uploadS3Object(
  key: string,
  body: Buffer,
  contentType: string,
  cacheControl = "public, max-age=31536000, immutable"
): Promise<string | null> {
  const s3 = getS3Client();
  if (!s3) return null;

  await s3.send(
    new PutObjectCommand({
      Bucket: config.s3_bucket_name,
      Key: key,
      Body: body,
      ContentType: contentType,
      ContentDisposition: "inline",
      CacheControl: cacheControl,
    })
  );

  return `/api/upload/media/${key}`;
}

export async function copyS3Object(sourceKey: string, destKey: string): Promise<boolean> {
  if (!sourceKey || !destKey || sourceKey === destKey) return sourceKey === destKey;
  const s3 = getS3Client();
  if (!s3) return false;

  try {
    const encodedSource = `${config.s3_bucket_name}/${sourceKey
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/")}`;
    await s3.send(
      new CopyObjectCommand({
        Bucket: config.s3_bucket_name,
        CopySource: encodedSource,
        Key: destKey,
        MetadataDirective: "COPY",
      })
    );
    logger.info({ sourceKey, destKey }, "Copied customization object in S3");
    return true;
  } catch (err) {
    logger.error({ sourceKey, destKey, error: err }, "Failed to copy object in S3");
    return false;
  }
}

export async function deleteS3ObjectByKey(key: string): Promise<boolean> {
  if (!key) return false;
  const s3 = getS3Client();
  if (!s3) return false;

  try {
    await s3.send(
      new DeleteObjectCommand({
        Bucket: config.s3_bucket_name,
        Key: key,
      })
    );
    logger.info({ key }, "Deleted object from S3");
    return true;
  } catch (err) {
    logger.error({ key, error: err }, "Failed to delete object from S3");
    return false;
  }
}

export async function deleteS3Object(url: string): Promise<boolean> {
  const key = extractS3Key(url);
  if (!key) return false;
  return deleteS3ObjectByKey(key);
}

export async function deleteS3Objects(urls: string[]): Promise<void> {
  const validUrls = urls.filter(Boolean);
  await Promise.all(validUrls.map((url) => deleteS3Object(url)));
}

export function buildLogoS3Key(
  stage: keyof typeof LOGO_S3_PREFIXES,
  ext: string,
  ownerScope = "guest"
): string {
  const safeExt = ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "png";
  const safeScope = ownerScope.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "guest";
  return `${LOGO_S3_PREFIXES[stage]}/${safeScope}/${Date.now()}-${crypto.randomUUID()}.${safeExt}`;
}

export async function uploadPrivateS3Object(
  key: string,
  body: Buffer,
  contentType: string,
  cacheControl = "private, max-age=3600"
): Promise<{ key: string } | null> {
  const s3 = getS3Client();
  if (!s3) return null;

  await s3.send(
    new PutObjectCommand({
      Bucket: config.s3_bucket_name,
      Key: key,
      Body: body,
      ContentType: contentType,
      ContentDisposition: "inline",
      CacheControl: cacheControl,
    })
  );

  return { key };
}

export async function getPresignedLogoUrl(
  key: string,
  expiresInSeconds = 900
): Promise<string | null> {
  if (!key) return null;
  const s3 = getS3Client();
  if (!s3) return null;

  try {
    const cmd = new GetObjectCommand({
      Bucket: config.s3_bucket_name,
      Key: key,
    });
    return await getSignedUrl(s3, cmd, { expiresIn: expiresInSeconds });
  } catch (err) {
    logger.warn({ key, err }, "Failed to sign S3 logo URL");
    return null;
  }
}

export function buildTshirtColorS3Key(
  slug: string,
  view: "front" | "back" | "left" | "right",
  versioned = false
): string {
  const safeSlug = slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "color";
  const suffix = versioned ? `-${Date.now()}` : "";
  return `${TSHIRT_COLOR_S3_PREFIX}/${safeSlug}/${view}${suffix}.png`;
}

export function buildTippingMaskS3Key(
  productSlug: string,
  assetType: string
): string {
  const safeSlug = productSlug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "product";
  const safeType = assetType.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
  return `${TIPPING_MASK_S3_PREFIX}/${safeSlug}/${safeType}-${Date.now()}.png`;
}

export async function getS3ObjectBuffer(
  key: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!key) return null;
  const s3 = getS3Client();
  if (!s3) return null;

  const res = await s3.send(
    new GetObjectCommand({
      Bucket: config.s3_bucket_name,
      Key: key,
    })
  );
  if (!res.Body) return null;

  const chunks: Uint8Array[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for await (const chunk of res.Body as any) {
    chunks.push(chunk);
  }
  return {
    buffer: Buffer.concat(chunks),
    contentType: res.ContentType || "image/png",
  };
}
