import { createWorker, PSM, type Worker as TesseractWorker } from 'tesseract.js';
import type { OcrHint, Rect, RgbaFrame } from '@maple-opt/cv-core';

export type OcrEngineStatus = 'idle' | 'loading' | 'ready' | 'error';

let ocrWorkerPromise: Promise<TesseractWorker> | null = null;
let ocrQueue: Promise<unknown> = Promise.resolve();
let engineStatus: OcrEngineStatus = 'idle';
let engineError: string | undefined;

export function getOcrStatus(): {
  readonly status: OcrEngineStatus;
  readonly error?: string;
} {
  return { status: engineStatus, error: engineError };
}

function resolveSelfOcrBase(): string {
  const { pathname, href } = window.location;
  const dirHref =
    pathname.endsWith('/') || pathname.endsWith('.html')
      ? href
      : `${href}/`;
  return new URL('./ocr/', dirHref).href;
}

async function getOrCreateOcrWorker(): Promise<TesseractWorker> {
  if (!ocrWorkerPromise) {
    engineStatus = 'loading';
    engineError = undefined;
    const ocrBase = resolveSelfOcrBase();
    const assetDir = ocrBase.replace(/\/$/, '');

    ocrWorkerPromise = createWorker('eng', 1, {
      workerPath: `${assetDir}/worker.min.js`,
      corePath: assetDir,
      langPath: assetDir,
      workerBlobURL: false,
    })
      .then((worker) => {
        engineStatus = 'ready';
        return worker;
      })
      .catch((err: unknown) => {
        engineStatus = 'error';
        engineError = err instanceof Error ? err.message : String(err);
        ocrWorkerPromise = null;
        throw err;
      });
  }
  return ocrWorkerPromise;
}

export function preprocessCropToCanvas(
  frame: RgbaFrame,
  rect: Rect,
  hint?: OcrHint,
): HTMLCanvasElement | null {
  const rx = Math.max(0, Math.floor(rect.x));
  const ry = Math.max(0, Math.floor(rect.y));
  const rw = Math.min(frame.width - rx, Math.floor(rect.width));
  const rh = Math.min(frame.height - ry, Math.floor(rect.height));
  if (rw <= 2 || rh <= 2) return null;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = rw;
  srcCanvas.height = rh;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) return null;

  const cropImg = srcCtx.createImageData(rw, rh);
  const dstData = cropImg.data;
  const srcData = frame.data;
  const fw = frame.width;

  for (let y = 0; y < rh; y++) {
    const srcRow = (ry + y) * fw + rx;
    const dstRow = y * rw;
    for (let x = 0; x < rw; x++) {
      const si = (srcRow + x) * 4;
      const di = (dstRow + x) * 4;
      dstData[di] = srcData[si]!;
      dstData[di + 1] = srcData[si + 1]!;
      dstData[di + 2] = srcData[si + 2]!;
      dstData[di + 3] = 255;
    }
  }
  srcCtx.putImageData(cropImg, 0, 0);

  const scale =
    hint === 'potential' || hint === 'title' ? 4 : frame.width >= 1400 ? 3 : 4;
  const uw = rw * scale;
  const uh = rh * scale;

  const upCanvas = document.createElement('canvas');
  upCanvas.width = uw;
  upCanvas.height = uh;
  const upCtx = upCanvas.getContext('2d', { willReadFrequently: true });
  if (!upCtx) return null;

  upCtx.imageSmoothingEnabled = true;
  upCtx.imageSmoothingQuality = 'high';
  upCtx.drawImage(srcCanvas, 0, 0, uw, uh);

  const upImg = upCtx.getImageData(0, 0, uw, uh);
  const p = upImg.data;
  const n = uw * uh;
  const rawLums = new Uint8Array(n);
  const lumHist = new Uint32Array(256);

  for (let i = 0; i < n; i++) {
    const off = i * 4;
    const lum = Math.round(
      p[off]! * 0.299 + p[off + 1]! * 0.587 + p[off + 2]! * 0.114,
    );
    rawLums[i] = lum;
    lumHist[lum]++;
  }

  let medianLum = 0;
  let medAcc = 0;
  const medTarget = Math.floor(n * 0.5);
  for (let v = 0; v < 256; v++) {
    medAcc += lumHist[v]!;
    if (medAcc >= medTarget) {
      medianLum = v;
      break;
    }
  }

  // Estimate 80th-percentile background brightness for seamless margin padding
  const stretchedHist = new Uint32Array(256);

  if (medianLum < 120) {
    // Dark-slate MapleStory UI: anchor background at p35, preserve thin 1px antialiased curves with gamma 0.72
    const bgTarget = Math.floor(n * 0.35);
    const fgTarget = Math.floor(n * 0.99);
    let bgLum = 0;
    let fgLum = 255;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += lumHist[v]!;
      if (acc >= bgTarget) {
        bgLum = v;
        break;
      }
    }
    acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += lumHist[v]!;
      if (acc >= fgTarget) {
        fgLum = v;
        break;
      }
    }
    const span = Math.max(1, fgLum - bgLum);
    for (let i = 0; i < n; i++) {
      const t = Math.max(0, Math.min(1, (rawLums[i]! - bgLum) / span));
      const ink = Math.pow(t, 0.72);
      const norm = Math.max(0, Math.min(255, Math.round((1 - ink) * 255)));
      const off = i * 4;
      p[off] = norm;
      p[off + 1] = norm;
      p[off + 2] = norm;
      p[off + 3] = 255;
      stretchedHist[norm]++;
    }
  } else {
    const invHist = new Uint32Array(256);
    for (let v = 0; v < 256; v++) {
      invHist[255 - v] = lumHist[v]!;
    }
    const loTarget = Math.floor(n * 0.01);
    const hiTarget = Math.floor(n * 0.99);
    let lo = 0;
    let hi = 255;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += invHist[v]!;
      if (acc >= loTarget) {
        lo = v;
        break;
      }
    }
    acc = n;
    for (let v = 255; v >= 0; v--) {
      acc -= invHist[v]!;
      if (acc <= hiTarget) {
        hi = v;
        break;
      }
    }
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < n; i++) {
      const inv = 255 - rawLums[i]!;
      const norm = Math.max(0, Math.min(255, Math.round(((inv - lo) * 255) / span)));
      const off = i * 4;
      p[off] = norm;
      p[off + 1] = norm;
      p[off + 2] = norm;
      p[off + 3] = 255;
      stretchedHist[norm]++;
    }
  }
  upCtx.putImageData(upImg, 0, 0);

  let bgIntensity = 240;
  let bgAcc = 0;
  for (let v = 0; v < 256; v++) {
    bgAcc += stretchedHist[v]!;
    if (bgAcc >= n * 0.8) {
      bgIntensity = v;
      break;
    }
  }

  const pad = 16;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = uw + pad * 2;
  outCanvas.height = uh + pad * 2;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return upCanvas;

  outCtx.fillStyle = `rgb(${bgIntensity}, ${bgIntensity}, ${bgIntensity})`;
  outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  outCtx.drawImage(upCanvas, pad, pad);
  return outCanvas;
}

export function ocrFrameRegion(
  frame: RgbaFrame,
  rect: Rect,
  hint: OcrHint,
): Promise<readonly string[]> {
  const job = async (): Promise<readonly string[]> => {
    const canvas = preprocessCropToCanvas(frame, rect, hint);
    if (!canvas) return [];

    const worker = await getOrCreateOcrWorker();
    const psm = hint === 'combat_power' ? PSM.SINGLE_LINE : PSM.SINGLE_BLOCK;
    await worker.setParameters({ tessedit_pageseg_mode: psm });
    const res = await worker.recognize(canvas);
    return res.data.text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  };

  const next = ocrQueue.then(job, job);
  ocrQueue = next.catch(() => {});
  return next;
}

export async function disposeOcr(): Promise<void> {
  if (!ocrWorkerPromise) return;
  try {
    const worker = await ocrWorkerPromise;
    await worker.terminate();
  } catch {
    // ignore cleanup failures
  } finally {
    ocrWorkerPromise = null;
    engineStatus = 'idle';
  }
}
