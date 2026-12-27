import { filetypeinfo } from "magic-bytes.js";
import sharp from "sharp";
import { BadRequestException } from "../exception/badrequest.exception";

export const ALLOWED_LOGO_RASTER_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/avif",
]);

export const ALLOWED_LOGO_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "heic",
  "heif",
  "avif",
  "svg",
]);

export const MAX_LOGO_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_LOGO_PIXELS = 50_000_000;
export const MAX_LOGO_DIMENSION = 8_000;

export interface ValidatedLogoImage {
  buffer: Buffer;
  contentType: string;
  ext: string;
  width: number;
  height: number;
  isSvg: boolean;
}

export function parseImageDataUrl(dataUrl: string): { mime: string; buffer: Buffer } {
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

export function sanitizeSvgBuffer(buf: Buffer): Buffer {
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

export async function validateLogoImageBuffer(
  fileBuffer: Buffer,
  claimedMime = "",
  originalName = "logo.png"
): Promise<ValidatedLogoImage> {
  if (!fileBuffer || fileBuffer.length === 0 || fileBuffer.length > MAX_LOGO_FILE_BYTES) {
    throw new BadRequestException({
      message: "Invalid logo size",
      description: "Logo file must be between 1 byte and 25 MB.",
    });
  }

  const extFromName = originalName.toLowerCase().split(".").pop() || "";
  if (extFromName && originalName.includes(".") && !ALLOWED_LOGO_EXTENSIONS.has(extFromName)) {
    throw new BadRequestException({
      message: "Unsupported file format",
      description: "Allowed formats: PNG, JPG, JPEG, WEBP, HEIC, AVIF, SVG.",
    });
  }

  const normalizedMime = claimedMime.toLowerCase();
  const isSvg = normalizedMime === "image/svg+xml" || extFromName === "svg";

  if (isSvg) {
    const sanitized = sanitizeSvgBuffer(fileBuffer);
    let width = 0;
    let height = 0;
    try {
      const meta = await sharp(sanitized, { limitInputPixels: MAX_LOGO_PIXELS, failOn: "none" }).metadata();
      width = meta.width || 512;
      height = meta.height || 512;
    } catch {
      width = 512;
      height = 512;
    }
    return {
      buffer: sanitized,
      contentType: "image/svg+xml",
      ext: "svg",
      width,
      height,
      isSvg: true,
    };
  }

  if (normalizedMime && !ALLOWED_LOGO_RASTER_MIMES.has(normalizedMime)) {
    throw new BadRequestException({
      message: "Unsupported image format",
      description: "Allowed formats: PNG, JPG, JPEG, WEBP, HEIC, AVIF, SVG.",
    });
  }

  const detected = filetypeinfo(fileBuffer);
  const detectedMimes = detected.map((d) => d.mime).filter(Boolean) as string[];
  const magicOk =
    detectedMimes.length > 0
      ? detectedMimes.some((m) => ALLOWED_LOGO_RASTER_MIMES.has(m))
      : true;

  if (!magicOk) {
    throw new BadRequestException({
      message: "File content does not match a supported image.",
    });
  }

  let meta: sharp.Metadata;
  try {
    meta = await sharp(fileBuffer, { limitInputPixels: MAX_LOGO_PIXELS, failOn: "none" }).metadata();
  } catch {
    throw new BadRequestException({ message: "Invalid or corrupted image file." });
  }

  if (
    !meta.width ||
    !meta.height ||
    meta.width > MAX_LOGO_DIMENSION ||
    meta.height > MAX_LOGO_DIMENSION ||
    meta.width * meta.height > MAX_LOGO_PIXELS
  ) {
    throw new BadRequestException({
      message: "Image dimensions too large",
      description: `Maximum ${MAX_LOGO_DIMENSION}px per side.`,
    });
  }

  const detectedMime = detectedMimes[0] || normalizedMime || `image/${meta.format || "png"}`;
  const contentType = ALLOWED_LOGO_RASTER_MIMES.has(detectedMime)
    ? detectedMime
    : meta.format === "jpeg"
      ? "image/jpeg"
      : "image/png";
  const ext =
    meta.format === "jpeg"
      ? "jpg"
      : meta.format === "png"
        ? "png"
        : meta.format === "webp"
          ? "webp"
          : extFromName || "png";

  return {
    buffer: fileBuffer,
    contentType,
    ext,
    width: meta.width,
    height: meta.height,
    isSvg: false,
  };
}

export async function rasterizeSvgForAiRemoval(svgBuffer: Buffer): Promise<Buffer> {
  const sanitized = sanitizeSvgBuffer(svgBuffer);
  return sharp(sanitized, { density: 200 })
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: false })
    .png()
    .toBuffer();
}
