import {
  analyzeFrame,
  computeRegionL1Diff,
  detectTooltipRegions,
  generateGoldenStatWindowFrame,
  generateGoldenTooltipFrame,
  type CvFrameResult,
  type Rect,
  type RgbaFrame,
} from '@maple-opt/cv-core';
import CvWorker from './cv.worker.ts?worker&inline';
import type { WorkerOutboundMessage } from './cv.worker.ts';
import {
  getOcrStatus,
  ocrFrameRegion,
  type OcrEngineStatus,
} from './tesseractOcr.ts';

export type { OcrEngineStatus };

export interface CaptureTelemetry {
  readonly result: CvFrameResult;
  readonly stable: boolean;
  readonly diff: number;
  readonly fps: number;
  readonly width: number;
  readonly height: number;
  readonly ocrStatus: OcrEngineStatus;
  readonly ocrError?: string;
  readonly previewImageData?: ImageData;
}

function rectSig(r: Rect): string {
  return `${Math.round(r.x / 8)}:${Math.round(r.y / 8)}:${Math.round(r.width / 8)}:${Math.round(r.height / 8)}`;
}

export class CaptureController {
  #worker: Worker | null = null;
  #workerHealthy = true;
  #stream: MediaStream | null = null;
  #video: HTMLVideoElement | null = null;
  #offscreen: HTMLCanvasElement | null = null;
  #timer: number | null = null;
  #replyTimeout: number | null = null;
  #busy = false;
  #idleTicks = 0;

  #prevLiveFrame: RgbaFrame | null = null;
  #roiStableCount = 0;
  #lastOcrFrame: RgbaFrame | null = null;
  #lastEquipSig = '';
  #lastStatSig = '';
  #forceSnapshot = false;

  #onTelemetry: (t: CaptureTelemetry) => void;
  #onStreamStop?: () => void;

  constructor(
    onTelemetry: (t: CaptureTelemetry) => void,
    onStreamStop?: () => void,
  ) {
    this.#onTelemetry = onTelemetry;
    this.#onStreamStop = onStreamStop;

    try {
      const w = new CvWorker();
      w.onmessage = (evt: MessageEvent<WorkerOutboundMessage>) => {
        if (this.#replyTimeout !== null) {
          window.clearTimeout(this.#replyTimeout);
          this.#replyTimeout = null;
        }
        this.#busy = false;
        const msg = evt.data;
        if (msg.type === 'result') {
          if (msg.result.detectedRegions.length > 0) {
            this.#idleTicks = 0;
          } else {
            this.#idleTicks++;
          }
          const previewImageData = msg.previewBuffer
            ? new ImageData(
                new Uint8ClampedArray(msg.previewBuffer),
                msg.width,
                msg.height,
              )
            : undefined;
          const ocr = getOcrStatus();
          this.#onTelemetry({
            result: msg.result,
            stable: msg.stable,
            diff: msg.diff,
            fps: this.#idleTicks > 5 ? 2 : 8,
            width: msg.width,
            height: msg.height,
            ocrStatus: ocr.status,
            ocrError: ocr.error,
            previewImageData,
          });
        }
      };
      w.onerror = () => {
        this.#workerHealthy = false;
        this.#busy = false;
      };
      w.onmessageerror = () => {
        this.#workerHealthy = false;
        this.#busy = false;
      };
      this.#worker = w;
    } catch {
      this.#workerHealthy = false;
    }
  }

  async #runLocalFallbackSample(
    kind: 'hat' | 'hologram' | 'stat_window',
  ): Promise<void> {
    const sampleFrame: RgbaFrame =
      kind === 'stat_window'
        ? generateGoldenStatWindowFrame({
            frameWidth: 1920,
            frameHeight: 1080,
            dpiScale: 1.0,
            className: 'Erel Light',
            level: 265,
            combatPower: 99_420_000,
            str: 43_750,
            dex: 8_200,
            attack: 4_860,
            damagePct: 120,
            bossDamagePct: 330,
            iedPct: 95.8,
            critRatePct: 100,
            critDamagePct: 114,
          })
        : kind === 'hologram'
          ? generateGoldenTooltipFrame({
              frameWidth: 1920,
              frameHeight: 1080,
              dpiScale: 1.0,
              title: '[Hologram] Berserked',
              reqLevel: 160,
              stars: 22,
              statLines: ['STR : +184 (10 +129 +45)'],
              potentialTier: 'legendary',
              potentialLines: ['STR +13%', 'STR +10%', 'STR +10%'],
              jewelSockets: ['blue', 'purple', 'locked'],
              expiryText: 'Available until 2026-12-20',
            })
          : generateGoldenTooltipFrame({
              frameWidth: 1920,
              frameHeight: 1080,
              dpiScale: 1.0,
              title: 'Libae Supercharged Hat',
              reqLevel: 200,
              stars: 22,
              statLines: [
                'STR : +162 (80 +32 +50)',
                'All Stats : +5% (+5%)',
                'Attack Power : +104 (7 +97 +0)',
              ],
              potentialTier: 'legendary',
              potentialLines: ['Cooldown -2s', 'STR +13%', 'STR +10%'],
              equipSkills: ['dimensional_leap', 'hologram_att_matt', 'hologram_dmg'],
              jewelSockets: ['red', 'green', 'prismatic'],
            });

    const result = await analyzeFrame(sampleFrame);
    const previewImageData = new ImageData(
      new Uint8ClampedArray(sampleFrame.data),
      sampleFrame.width,
      sampleFrame.height,
    );
    this.#busy = false;
    const ocr = getOcrStatus();
    this.#onTelemetry({
      result: { ...result, isStable: true },
      stable: true,
      diff: 0,
      fps: 8,
      width: sampleFrame.width,
      height: sampleFrame.height,
      ocrStatus: ocr.status,
      ocrError: ocr.error,
      previewImageData,
    });
  }

  async #processFrameWithRoiAndOcr(
    rgba: RgbaFrame,
    bypassStability: boolean,
    previewImageData?: ImageData,
  ): Promise<void> {
    try {
      const detectedRegions = detectTooltipRegions(rgba);

      if (detectedRegions.length === 0) {
        const diff = this.#prevLiveFrame
          ? computeRegionL1Diff(this.#prevLiveFrame, rgba, undefined, 6)
          : 0;
        this.#prevLiveFrame = {
          width: rgba.width,
          height: rgba.height,
          data: new Uint8ClampedArray(rgba.data),
        };
        this.#roiStableCount = 0;
        this.#idleTicks++;
        this.#forceSnapshot = false;
        const ocr = getOcrStatus();
        this.#onTelemetry({
          result: { detectedRegions: [], elapsedMs: 0, isStable: false },
          stable: false,
          diff,
          fps: this.#idleTicks > 5 ? 2 : 8,
          width: rgba.width,
          height: rgba.height,
          ocrStatus: ocr.status,
          ocrError: ocr.error,
          previewImageData,
        });
        return;
      }

      this.#idleTicks = 0;
      const equipRoi = detectedRegions.find((r) => r.kind === 'equipment');
      const statRoi = detectedRegions.find((r) => r.kind === 'stat_window');
      const focusRoi = equipRoi ?? detectedRegions[0]!;

      const diff = this.#prevLiveFrame
        ? computeRegionL1Diff(this.#prevLiveFrame, rgba, focusRoi.rect, 3)
        : 0;

      const force = bypassStability || this.#forceSnapshot;
      this.#forceSnapshot = false;

      if (!force) {
        if (this.#prevLiveFrame && diff <= 7.5) {
          this.#roiStableCount++;
        } else {
          this.#roiStableCount = 0;
        }
      }

      this.#prevLiveFrame = {
        width: rgba.width,
        height: rgba.height,
        data: new Uint8ClampedArray(rgba.data),
      };

      const isStable = force || this.#roiStableCount >= 1;
      if (!isStable) {
        const ocr = getOcrStatus();
        this.#onTelemetry({
          result: { detectedRegions, elapsedMs: 0, isStable: false },
          stable: false,
          diff,
          fps: 8,
          width: rgba.width,
          height: rgba.height,
          ocrStatus: ocr.status,
          ocrError: ocr.error,
          previewImageData,
        });
        return;
      }

      const curEquipSig = equipRoi ? rectSig(equipRoi.rect) : '';
      const curStatSig = statRoi ? rectSig(statRoi.rect) : '';

      // Avoid repeating heavy WASM OCR on identical hovered tooltips or Stat Window
      if (!force && this.#lastOcrFrame) {
        const sameEquip =
          curEquipSig === this.#lastEquipSig &&
          (!equipRoi ||
            computeRegionL1Diff(this.#lastOcrFrame, rgba, equipRoi.rect, 4) <= 2.8);
        const sameStat =
          curStatSig === this.#lastStatSig &&
          (!statRoi ||
            computeRegionL1Diff(this.#lastOcrFrame, rgba, statRoi.rect, 4) <= 2.8);

        if (sameEquip && sameStat) {
          const ocr = getOcrStatus();
          this.#onTelemetry({
            result: { detectedRegions, elapsedMs: 0, isStable: false },
            stable: false,
            diff,
            fps: 8,
            width: rgba.width,
            height: rgba.height,
            ocrStatus: ocr.status,
            ocrError: ocr.error,
            previewImageData,
          });
          return;
        }
      }

      const needsWasmOcr = detectedRegions.some((r) => r.style === 'gms_v272');
      const result = await analyzeFrame(rgba, {
        ocrFallback: needsWasmOcr
          ? (rect, hint) => ocrFrameRegion(rgba, rect, hint)
          : undefined,
      });

      this.#lastOcrFrame = {
        width: rgba.width,
        height: rgba.height,
        data: new Uint8ClampedArray(rgba.data),
      };
      this.#lastEquipSig = curEquipSig;
      this.#lastStatSig = curStatSig;

      const ocr = getOcrStatus();
      this.#onTelemetry({
        result: { ...result, isStable: true },
        stable: true,
        diff,
        fps: 8,
        width: rgba.width,
        height: rgba.height,
        ocrStatus: ocr.status,
        ocrError: ocr.error,
        previewImageData,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#onTelemetry({
        result: { detectedRegions: [], elapsedMs: 0, isStable: false },
        stable: false,
        diff: 0,
        fps: 2,
        width: rgba.width,
        height: rgba.height,
        ocrStatus: 'error',
        ocrError: msg,
        previewImageData,
      });
    } finally {
      this.#busy = false;
    }
  }

  async startDisplayCapture(): Promise<void> {
    this.stop();
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 10, max: 15 } },
      audio: false,
    });
    await this.#attachStream(stream);
  }

  async startDeviceCapture(deviceId?: string): Promise<void> {
    this.stop();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { deviceId: { exact: deviceId } } : true,
      audio: false,
    });
    await this.#attachStream(stream);
  }

  async listVideoDevices(): Promise<readonly MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devs = await navigator.mediaDevices.enumerateDevices();
    return devs.filter((d) => d.kind === 'videoinput');
  }

  captureSnapshotNow(): void {
    this.#forceSnapshot = true;
    this.#lastOcrFrame = null;
    if (!this.#busy && this.#video && this.#offscreen) {
      const vw = this.#video.videoWidth;
      const vh = this.#video.videoHeight;
      if (vw > 0 && vh > 0) {
        this.#offscreen.width = vw;
        this.#offscreen.height = vh;
        const ctx = this.#offscreen.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(this.#video, 0, 0, vw, vh);
          const img = ctx.getImageData(0, 0, vw, vh);
          this.#busy = true;
          void this.#processFrameWithRoiAndOcr(
            { width: vw, height: vh, data: img.data },
            true,
          );
        }
      }
    }
  }

  async #attachStream(stream: MediaStream): Promise<void> {
    this.#stream = stream;
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    this.#video = video;
    this.#offscreen = document.createElement('canvas');

    const [track] = stream.getVideoTracks();
    if (track) {
      track.onended = () => {
        this.stop();
        this.#onStreamStop?.();
      };
    }

    const tick = () => {
      if (!this.#stream || !this.#video || !this.#offscreen) return;
      const vw = this.#video.videoWidth;
      const vh = this.#video.videoHeight;
      if (vw > 0 && vh > 0 && !this.#busy) {
        this.#offscreen.width = vw;
        this.#offscreen.height = vh;
        const ctx = this.#offscreen.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(this.#video, 0, 0, vw, vh);
          const img = ctx.getImageData(0, 0, vw, vh);
          this.#busy = true;
          void this.#processFrameWithRoiAndOcr(
            { width: vw, height: vh, data: img.data },
            false,
          );
        }
      }
      const nextDelayMs = this.#idleTicks > 5 ? 450 : 160;
      this.#timer = window.setTimeout(tick, nextDelayMs);
    };
    this.#timer = window.setTimeout(tick, 140);
  }

  async analyzeImageFile(file: File): Promise<ImageData> {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const copy = new ImageData(
      new Uint8ClampedArray(img.data),
      img.width,
      img.height,
    );
    bitmap.close();
    this.#busy = true;
    await this.#processFrameWithRoiAndOcr(
      { width: img.width, height: img.height, data: img.data },
      true,
      copy,
    );
    return copy;
  }

  async analyzeVideoFile(file: File, sampleCount = 8): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      const video = document.createElement('video');
      video.src = url;
      video.muted = true;
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('Failed to decode video clip.'));
      });
      const dur = Math.max(0.5, video.duration || 1);
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

      for (let i = 0; i < sampleCount; i++) {
        const t = (dur * (i + 0.5)) / sampleCount;
        video.currentTime = t;
        await new Promise<void>((resolve) => {
          video.onseeked = () => resolve();
        });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const copy = new ImageData(
          new Uint8ClampedArray(img.data),
          img.width,
          img.height,
        );
        this.#busy = true;
        await this.#processFrameWithRoiAndOcr(
          { width: canvas.width, height: canvas.height, data: img.data },
          true,
          copy,
        );
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  runSampleCapture(kind: 'hat' | 'hologram' | 'stat_window'): void {
    this.#busy = true;
    if (this.#worker && this.#workerHealthy) {
      if (this.#replyTimeout !== null) {
        window.clearTimeout(this.#replyTimeout);
      }
      this.#replyTimeout = window.setTimeout(() => {
        this.#workerHealthy = false;
        void this.#runLocalFallbackSample(kind);
      }, 900);
      this.#worker.postMessage({ type: 'sample', kind });
    } else {
      void this.#runLocalFallbackSample(kind);
    }
  }

  getActiveVideoElement(): HTMLVideoElement | null {
    return this.#video;
  }

  stop(): void {
    if (this.#timer !== null) {
      window.clearTimeout(this.#timer);
      this.#timer = null;
    }
    if (this.#replyTimeout !== null) {
      window.clearTimeout(this.#replyTimeout);
      this.#replyTimeout = null;
    }
    if (this.#stream) {
      for (const track of this.#stream.getTracks()) {
        track.stop();
      }
      this.#stream = null;
    }
    if (this.#video) {
      this.#video.srcObject = null;
      this.#video = null;
    }
    this.#busy = false;
    this.#prevLiveFrame = null;
    this.#roiStableCount = 0;
    this.#lastOcrFrame = null;
    this.#lastEquipSig = '';
    this.#lastStatSig = '';
    this.#forceSnapshot = false;
    this.#worker?.postMessage({ type: 'reset_gate' });
  }

  dispose(): void {
    this.stop();
    this.#worker?.terminate();
    this.#worker = null;
  }
}
