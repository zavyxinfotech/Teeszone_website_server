import crypto from "crypto";
import fs from "fs";
import path from "path";
import * as ort from "onnxruntime-node";
import sharp from "sharp";
import { config } from "../config";
import { CustomException } from "../exception/custom.exception";
import logger from "../utils/logger";

const MODEL_SIZE = 1024;
const MODEL_DIR = path.join(process.cwd(), "models");
const MODEL_PATH = path.join(MODEL_DIR, "ormbg_quantized.onnx");
const MODEL_URL =
  "https://huggingface.co/onnx-community/ormbg-ONNX/resolve/main/onnx/model_quantized.onnx";

const INFERENCE_TIMEOUT_MS = 45_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const MAX_CACHE_ENTRIES = 25;

// In-memory LRU cache keyed by SHA-256 of input buffer so unchanged images are never re-processed
const resultCache = new Map<
  string,
  { buffer: Buffer; width: number; height: number; provider: string }
>();

let sessionPromise: Promise<ort.InferenceSession> | null = null;
let modelDownloadPromise: Promise<void> | null = null;

async function ensureModelFile(): Promise<string> {
  if (fs.existsSync(MODEL_PATH)) {
    return MODEL_PATH;
  }

  if (!modelDownloadPromise) {
    modelDownloadPromise = (async () => {
      fs.mkdirSync(MODEL_DIR, { recursive: true });
      const tmpPath = `${MODEL_PATH}.downloading`;
      logger.info({ modelUrl: MODEL_URL }, "Downloading Apache-2.0 ORMBG ONNX model (one-time setup)");

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
      try {
        const res = await fetch(MODEL_URL, { signal: controller.signal });
        if (!res.ok) {
          throw new Error(`Model download failed with HTTP ${res.status}`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(tmpPath, buf);
        fs.renameSync(tmpPath, MODEL_PATH);
        logger.info({ bytes: buf.length, path: MODEL_PATH }, "ORMBG ONNX model cached on disk");
      } catch (err) {
        if (fs.existsSync(tmpPath)) {
          try {
            fs.unlinkSync(tmpPath);
          } catch {}
        }
        throw err;
      } finally {
        clearTimeout(timeout);
      }
    })().finally(() => {
      modelDownloadPromise = null;
    });
  }

  await modelDownloadPromise;
  return MODEL_PATH;
}

async function getSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const modelPath = await ensureModelFile();
      return ort.InferenceSession.create(modelPath, {
        executionProviders: ["cpu"],
        graphOptimizationLevel: "all",
      });
    })().catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

async function runRemoveBgApi(inputBuffer: Buffer): Promise<Buffer> {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(inputBuffer)], { type: "image/png" });
  form.append("image_file", blob, "logo.png");
  form.append("size", "auto");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), INFERENCE_TIMEOUT_MS);

  try {
    const res = await fetch("https://api.remove.bg/v1.0/removebg", {
      method: "POST",
      headers: { "X-Api-Key": config.remove_bg_api_key },
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`remove.bg HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timeout);
  }
}

async function runLocalOrmbgOnnx(
  inputBuffer: Buffer
): Promise<{ buffer: Buffer; width: number; height: number }> {
  // 1. Read original image at full resolution with RGBA channels
  const { data: origRgba, info: origInfo } = await sharp(inputBuffer, { failOn: "none" })
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const origW = origInfo.width;
  const origH = origInfo.height;
  if (!origW || !origH) {
    throw new Error("Unable to read image dimensions.");
  }

  // 2. Prepare 1024x1024 RGB float32 NCHW tensor for ORMBG (rescale 1/255, no mean/std normalization)
  const { data: resizedRgb } = await sharp(origRgba, {
    raw: { width: origW, height: origH, channels: 4 },
  })
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .removeAlpha()
    .resize(MODEL_SIZE, MODEL_SIZE, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const planeSize = MODEL_SIZE * MODEL_SIZE;
  const floatData = new Float32Array(3 * planeSize);
  const scale = 1 / 255;
  for (let i = 0; i < planeSize; i++) {
    floatData[i] = resizedRgb[i * 3] * scale;
    floatData[planeSize + i] = resizedRgb[i * 3 + 1] * scale;
    floatData[2 * planeSize + i] = resizedRgb[i * 3 + 2] * scale;
  }

  const session = await getSession();
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  const inputTensor = new ort.Tensor("float32", floatData, [1, 3, MODEL_SIZE, MODEL_SIZE]);

  const inferencePromise = session.run({ [inputName]: inputTensor });
  const timeoutPromise = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error("AI background removal timed out")), INFERENCE_TIMEOUT_MS)
  );

  const outputs = await Promise.race([inferencePromise, timeoutPromise]);
  const outTensor = outputs[outputName];
  const maskRaw = outTensor.data as Float32Array;

  // 3. Convert float mask [0, 1] -> 8-bit grayscale mask buffer at 1024x1024
  const maskBytes = Buffer.allocUnsafe(planeSize);
  for (let i = 0; i < planeSize; i++) {
    const clamped = Math.max(0, Math.min(1, maskRaw[i]));
    let alpha = Math.round(clamped * 255);
    // Clean near-zero background haze & snap solid interior foreground
    if (alpha < 10) alpha = 0;
    else if (alpha > 246) alpha = 255;
    maskBytes[i] = alpha;
  }

  // 4. Resize the single-channel AI alpha mask smoothly back to exact original resolution
  // Explicitly preserve single-channel grayscale ('b-w') so sharp does not expand to 3-channel sRGB
  const { data: resizedAlpha, info: alphaInfo } = await sharp(maskBytes, {
    raw: { width: MODEL_SIZE, height: MODEL_SIZE, channels: 1 },
  })
    .resize(origW, origH, { kernel: sharp.kernel.lanczos3 })
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });

  // 5. Composite AI alpha mask with original RGB and preserve any existing alpha transparency
  const totalPixels = origW * origH;
  const alphaStride = alphaInfo.channels || 1;
  const outputRgba = Buffer.from(origRgba);
  for (let i = 0; i < totalPixels; i++) {
    const origA = origRgba[i * 4 + 3];
    const aiA = resizedAlpha[i * alphaStride];
    outputRgba[i * 4 + 3] = origA === 255 ? aiA : Math.round((origA / 255) * aiA);
  }

  const pngBuffer = await sharp(outputRgba, {
    raw: { width: origW, height: origH, channels: 4 },
  })
    .png({ compressionLevel: 6 })
    .toBuffer();

  return { buffer: pngBuffer, width: origW, height: origH };
}

export async function removeBackgroundAI(inputBuffer: Buffer): Promise<{
  buffer: Buffer;
  width: number;
  height: number;
  provider: string;
  cached: boolean;
}> {
  const hash = crypto.createHash("sha256").update(inputBuffer).digest("hex");
  const existing = resultCache.get(hash);
  if (existing) {
    // Refresh LRU order
    resultCache.delete(hash);
    resultCache.set(hash, existing);
    return { ...existing, cached: true };
  }

  let result: { buffer: Buffer; width: number; height: number; provider: string };

  if (config.remove_bg_api_key) {
    try {
      const apiPng = await runRemoveBgApi(inputBuffer);
      const meta = await sharp(apiPng).metadata();
      result = {
        buffer: apiPng,
        width: meta.width || 0,
        height: meta.height || 0,
        provider: "remove.bg",
      };
    } catch (err) {
      logger.warn({ error: err }, "remove.bg API failed, falling back to local ORMBG ONNX model");
      const local = await runLocalOrmbgOnnx(inputBuffer);
      result = { ...local, provider: "ormbg-onnx" };
    }
  } else {
    try {
      const local = await runLocalOrmbgOnnx(inputBuffer);
      result = { ...local, provider: "ormbg-onnx" };
    } catch (err) {
      logger.error({ error: err }, "Local AI background removal failed");
      throw new CustomException({
        status: 500,
        code: "E500",
        message: "AI background removal failed",
        description:
          err instanceof Error
            ? err.message
            : "Could not process the uploaded image for background removal.",
      });
    }
  }

  if (resultCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = resultCache.keys().next().value;
    if (oldestKey) resultCache.delete(oldestKey);
  }
  resultCache.set(hash, result);

  return { ...result, cached: false };
}
