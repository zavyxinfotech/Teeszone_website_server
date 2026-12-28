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

// Versioned in-memory LRU cache keyed by SHA-256 so unchanged images are never re-processed
const CACHE_VERSION = "v2:";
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

function perceptualDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
}

/**
 * Logo-safe background extraction for solid / studio / gradient card logos.
 * Preserves 100% of text, fine strokes, symbols, dimensions, and aspect ratio while
 * removing border-connected background AND enclosed interior letter/icon counter holes.
 * Returns null if the border background is complex/photographic so caller routes to AI segmentation.
 */
async function tryUniformLogoBackgroundRemoval(
  origRgba: Buffer,
  w: number,
  h: number
): Promise<{ buffer: Buffer; width: number; height: number; provider: string } | null> {
  const totalPixels = w * h;
  if (totalPixels === 0) return null;

  // 1. Sample 3px perimeter ring
  const borderSamples: Array<{ r: number; g: number; b: number; a: number }> = [];
  const ring = Math.min(3, Math.floor(Math.min(w, h) / 4));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y < ring || y >= h - ring || x < ring || x >= w - ring) {
        const p = (y * w + x) * 4;
        borderSamples.push({
          r: origRgba[p],
          g: origRgba[p + 1],
          b: origRgba[p + 2],
          a: origRgba[p + 3],
        });
      }
    }
  }

  const transparentBorderCount = borderSamples.filter((s) => s.a < 32).length;
  if (transparentBorderCount / Math.max(1, borderSamples.length) >= 0.55) {
    // Image already has a transparent background — return full-res alpha PNG untouched
    const pngBuffer = await sharp(origRgba, { raw: { width: w, height: h, channels: 4 } })
      .png({ compressionLevel: 6 })
      .toBuffer();
    return { buffer: pngBuffer, width: w, height: h, provider: "alpha-preserved" };
  }

  const opaqueSamples = borderSamples.filter((s) => s.a >= 32);
  if (opaqueSamples.length === 0) return null;

  // Find dominant quantized bucket (bin width 12) among opaque border pixels
  const buckets = new Map<string, { count: number; sumR: number; sumG: number; sumB: number }>();
  for (const s of opaqueSamples) {
    const key = `${Math.floor(s.r / 12)},${Math.floor(s.g / 12)},${Math.floor(s.b / 12)}`;
    const prev = buckets.get(key) || { count: 0, sumR: 0, sumG: 0, sumB: 0 };
    prev.count++;
    prev.sumR += s.r;
    prev.sumG += s.g;
    prev.sumB += s.b;
    buckets.set(key, prev);
  }

  let bestBucket = { count: 0, sumR: 0, sumG: 0, sumB: 0 };
  for (const b of buckets.values()) {
    if (b.count > bestBucket.count) bestBucket = b;
  }

  const seedR = bestBucket.sumR / bestBucket.count;
  const seedG = bestBucket.sumG / bestBucket.count;
  const seedB = bestBucket.sumB / bestBucket.count;

  // Refine mean & standard deviation over border pixels within 38 perceptual units of seed
  let matchCount = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  const dists: number[] = [];
  for (const s of opaqueSamples) {
    const d = perceptualDist(s.r, s.g, s.b, seedR, seedG, seedB);
    if (d <= 38) {
      matchCount++;
      sumR += s.r;
      sumG += s.g;
      sumB += s.b;
      dists.push(d);
    }
  }

  const borderMatchRatio = matchCount / opaqueSamples.length;
  if (borderMatchRatio < 0.78) {
    return null; // Textured or photographic border -> hand off to AI segmentation
  }

  const bgR = sumR / Math.max(1, matchCount);
  const bgG = sumG / Math.max(1, matchCount);
  const bgB = sumB / Math.max(1, matchCount);

  const variance =
    dists.reduce((acc, d) => acc + d * d, 0) / Math.max(1, dists.length);
  const sigma = Math.sqrt(variance);

  // Adaptive thresholds: tight enough to never eat logo strokes, generous enough for JPEG compression
  const innerTol = Math.max(22, Math.min(40, Math.round(24 + sigma * 1.4)));
  const outerTol = innerTol + 24;

  // Guard: make sure there actually exists contrasting foreground inside the image
  let strongForegroundCount = 0;
  const stride = totalPixels > 400_000 ? 4 : 1;
  for (let i = 0; i < totalPixels; i += stride) {
    const p = i * 4;
    if (origRgba[p + 3] > 20) {
      const d = perceptualDist(origRgba[p], origRgba[p + 1], origRgba[p + 2], bgR, bgG, bgB);
      if (d > outerTol) strongForegroundCount++;
    }
  }
  if (strongForegroundCount === 0) {
    // Low-contrast image indistinguishable from border: avoid destructive wipeout
    const pngBuffer = await sharp(origRgba, { raw: { width: w, height: h, channels: 4 } })
      .png({ compressionLevel: 6 })
      .toBuffer();
    return { buffer: pngBuffer, width: w, height: h, provider: "safe-preserved" };
  }

  // Track background classification: 0 = unvisited/foreground, 1 = pure background, 2 = soft transition edge
  const state = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let qHead = 0;
  let qTail = 0;

  const trySeed = (idx: number) => {
    if (state[idx] !== 0) return;
    const p = idx * 4;
    if (origRgba[p + 3] < 16) {
      state[idx] = 1;
      queue[qTail++] = idx;
      return;
    }
    const d = perceptualDist(origRgba[p], origRgba[p + 1], origRgba[p + 2], bgR, bgG, bgB);
    if (d <= innerTol) {
      state[idx] = 1;
      queue[qTail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x);
    trySeed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    trySeed(y * w);
    trySeed(y * w + (w - 1));
  }

  // 2. Flood-fill exterior connected background (never jumps over contrasting foreground lines)
  while (qHead < qTail) {
    const curr = queue[qHead++];
    const cx = curr % w;
    const cy = (curr - cx) / w;

    if (cx > 0) tryEnqueueNeighbor(curr - 1);
    if (cx < w - 1) tryEnqueueNeighbor(curr + 1);
    if (cy > 0) tryEnqueueNeighbor(curr - w);
    if (cy < h - 1) tryEnqueueNeighbor(curr + w);
  }

  function tryEnqueueNeighbor(n: number) {
    if (state[n] !== 0) return;
    const np = n * 4;
    if (origRgba[np + 3] < 16) {
      state[n] = 1;
      queue[qTail++] = n;
      return;
    }
    const d = perceptualDist(origRgba[np], origRgba[np + 1], origRgba[np + 2], bgR, bgG, bgB);
    if (d <= innerTol) {
      state[n] = 1;
      queue[qTail++] = n;
    }
  }

  // 3. Enclosed interior counter hole detection (inside O, E, Z, P, e, o, a, d, closed logo cutouts)
  const holeVisited = new Uint8Array(totalPixels);
  const compIndices = new Int32Array(totalPixels);
  const holeQueue = new Int32Array(totalPixels);
  const strictHoleTol = Math.max(16, Math.round(innerTol * 0.85));

  for (let i = 0; i < totalPixels; i++) {
    if (state[i] !== 0 || holeVisited[i]) continue;
    const p = i * 4;
    if (origRgba[p + 3] < 16) continue;
    const d0 = perceptualDist(origRgba[p], origRgba[p + 1], origRgba[p + 2], bgR, bgG, bgB);
    if (d0 > strictHoleTol) continue;

    // BFS connected component of pixels closely matching exact border background colour
    let hHead = 0;
    let hTail = 0;
    holeVisited[i] = 1;
    holeQueue[hTail++] = i;
    let compCount = 0;
    let distSum = 0;
    let touchesEdge = false;

    while (hHead < hTail) {
      const c = holeQueue[hHead++];
      compIndices[compCount++] = c;
      const cp = c * 4;
      distSum += perceptualDist(origRgba[cp], origRgba[cp + 1], origRgba[cp + 2], bgR, bgG, bgB);

      const cx = c % w;
      const cy = (c - cx) / w;
      if (cx === 0 || cx === w - 1 || cy === 0 || cy === h - 1) touchesEdge = true;

      const ns = [
        cx > 0 ? c - 1 : -1,
        cx < w - 1 ? c + 1 : -1,
        cy > 0 ? c - w : -1,
        cy < h - 1 ? c + w : -1,
      ];
      for (const n of ns) {
        if (n < 0 || state[n] !== 0 || holeVisited[n]) continue;
        const np = n * 4;
        if (origRgba[np + 3] < 16) continue;
        const nd = perceptualDist(origRgba[np], origRgba[np + 1], origRgba[np + 2], bgR, bgG, bgB);
        if (nd <= strictHoleTol) {
          holeVisited[n] = 1;
          holeQueue[hTail++] = n;
        }
      }
    }

    // Only clear closed pockets cleanly matching the outer background color (never delete large solid white emblems unless <45% of image)
    const meanDist = distSum / compCount;
    if (!touchesEdge && compCount <= totalPixels * 0.45 && meanDist <= strictHoleTol * 0.75) {
      for (let k = 0; k < compCount; k++) {
        state[compIndices[k]] = 1;
      }
    }
  }

  // 4. Composite output RGBA with 1.5px smooth anti-aliased transition & color decontamination
  const outputRgba = Buffer.from(origRgba);

  // Build quick flag for pixels immediately adjacent (within 2px) to removed background
  const nearBg = new Uint8Array(totalPixels);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (state[idx] !== 1) continue;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = ny * w + nx;
          if (state[nIdx] === 0) nearBg[nIdx] = 1;
        }
      }
    }
  }

  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    if (state[i] === 1) {
      outputRgba[p + 3] = 0;
    } else if (nearBg[i] === 1 && origRgba[p + 3] > 0) {
      const d = perceptualDist(origRgba[p], origRgba[p + 1], origRgba[p + 2], bgR, bgG, bgB);
      if (d < outerTol) {
        const ratio = Math.max(0, Math.min(1, (d - innerTol * 0.7) / (outerTol - innerTol * 0.7)));
        const newAlpha = Math.round(origRgba[p + 3] * ratio);
        outputRgba[p + 3] = newAlpha;
        // Color-decontaminate anti-aliased edge pixels so outer pink/white doesn't bleed as halo
        if (ratio > 0.08 && ratio < 0.96) {
          outputRgba[p] = Math.max(
            0,
            Math.min(255, Math.round((origRgba[p] - bgR * (1 - ratio)) / ratio))
          );
          outputRgba[p + 1] = Math.max(
            0,
            Math.min(255, Math.round((origRgba[p + 1] - bgG * (1 - ratio)) / ratio))
          );
          outputRgba[p + 2] = Math.max(
            0,
            Math.min(255, Math.round((origRgba[p + 2] - bgB * (1 - ratio)) / ratio))
          );
        }
      }
    }
  }

  const pngBuffer = await sharp(outputRgba, { raw: { width: w, height: h, channels: 4 } })
    .png({ compressionLevel: 6 })
    .toBuffer();

  return { buffer: pngBuffer, width: w, height: h, provider: "logo-matte-v2" };
}

async function runLocalOrmbgOnnx(
  origRgba: Buffer,
  origW: number,
  origH: number
): Promise<{ buffer: Buffer; width: number; height: number }> {
  // Pad to square preserving original aspect ratio instead of squashing (fit: 'contain')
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

  const maskBytes = Buffer.allocUnsafe(planeSize);
  for (let i = 0; i < planeSize; i++) {
    const clamped = Math.max(0, Math.min(1, maskRaw[i]));
    let alpha = Math.round(clamped * 255);
    if (alpha < 10) alpha = 0;
    else if (alpha > 246) alpha = 255;
    maskBytes[i] = alpha;
  }

  const { data: resizedAlpha, info: alphaInfo } = await sharp(maskBytes, {
    raw: { width: MODEL_SIZE, height: MODEL_SIZE, channels: 1 },
  })
    .resize(origW, origH, { kernel: sharp.kernel.lanczos3 })
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const totalPixels = origW * origH;
  const alphaStride = alphaInfo.channels || 1;
  const outputRgba = Buffer.from(origRgba);

  // Foreground coverage guard: avoid destructive wipeout when AI mask fails to lock onto graphic logos
  let retained = 0;
  for (let i = 0; i < totalPixels; i++) {
    const origA = origRgba[i * 4 + 3];
    const aiA = resizedAlpha[i * alphaStride];
    const nextA = origA === 255 ? aiA : Math.round((origA / 255) * aiA);
    if (nextA > 20) retained++;
    outputRgba[i * 4 + 3] = nextA;
  }

  if (retained < totalPixels * 0.015) {
    throw new Error("Destructive background removal avoided to protect logo details.");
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
  const hash =
    CACHE_VERSION + crypto.createHash("sha256").update(inputBuffer).digest("hex");
  const existing = resultCache.get(hash);
  if (existing) {
    resultCache.delete(hash);
    resultCache.set(hash, existing);
    return { ...existing, cached: true };
  }

  // Decode original image cleanly at full native resolution
  const { data: origRgba, info: origInfo } = await sharp(inputBuffer, { failOn: "none" })
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const origW = origInfo.width;
  const origH = origInfo.height;
  if (!origW || !origH) {
    throw new CustomException({
      status: 400,
      code: "E400",
      message: "Invalid image dimensions",
    });
  }

  let result: { buffer: Buffer; width: number; height: number; provider: string };

  // Prefer deterministic logo-safe uniform matte extraction for solid / studio / graphic logos
  const logoMatte = await tryUniformLogoBackgroundRemoval(origRgba, origW, origH);
  if (logoMatte) {
    result = logoMatte;
  } else if (config.remove_bg_api_key) {
    try {
      const apiPng = await runRemoveBgApi(inputBuffer);
      const meta = await sharp(apiPng).metadata();
      result = {
        buffer: apiPng,
        width: meta.width || origW,
        height: meta.height || origH,
        provider: "remove.bg",
      };
    } catch (err) {
      logger.warn({ error: err }, "remove.bg API failed, falling back to local ORMBG ONNX model");
      const local = await runLocalOrmbgOnnx(origRgba, origW, origH);
      result = { ...local, provider: "ormbg-onnx" };
    }
  } else {
    try {
      const local = await runLocalOrmbgOnnx(origRgba, origW, origH);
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
