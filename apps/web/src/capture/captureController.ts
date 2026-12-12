import {
  StabilityGate,
  analyzeFrame,
  generateGoldenStatWindowFrame,
  generateGoldenTooltipFrame,
  type CvFrameResult,
  type RgbaFrame,
} from '@maple-opt/cv-core';
import CvWorker from './cv.worker.ts?worker&inline';
import type { WorkerOutboundMessage } from './cv.worker.ts';

export interface CaptureTelemetry {
  readonly result: CvFrameResult;
  readonly stable: boolean;
  readonly diff: number;
  readonly fps: number;
  readonly width: number;
  readonly height: number;
  readonly previewImageData?: ImageData;
}

export class CaptureController {
  #worker: Worker | null = null;
  #workerHealthy = true;
  #fallbackGate = new StabilityGate({ diffThreshold: 4.0, requiredStableFrames: 2 });
  #stream: MediaStream | null = null;
  #video: HTMLVideoElement | null = null;
  #offscreen: HTMLCanvasElement | null = null;
  #timer: number | null = null;
  #replyTimeout: number | null = null;
  #busy = false;
  #idleTicks = 0;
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
          this.#onTelemetry({
            result: msg.result,
            stable: msg.stable,
            diff: msg.diff,
            fps: this.#idleTicks > 5 ? 2 : 8,
            width: msg.width,
            height: msg.height,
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
    this.#onTelemetry({
      result: { ...result, isStable: true },
      stable: true,
      diff: 0,
      fps: 8,
      width: sampleFrame.width,
      height: sampleFrame.height,
      previewImageData,
    });
  }

  async #runLocalFallbackFrame(
    rgba: RgbaFrame,
    bypassStability: boolean,
  ): Promise<void> {
    if (!bypassStability) {
      const status = this.#fallbackGate.push(rgba);
      if (!status.stable) {
        this.#busy = false;
        this.#onTelemetry({
          result: { detectedRegions: [], elapsedMs: 0, isStable: false },
          stable: false,
          diff: status.diff,
          fps: this.#idleTicks > 5 ? 2 : 8,
          width: rgba.width,
          height: rgba.height,
        });
        return;
      }
    }
    const result = await analyzeFrame(rgba);
    this.#busy = false;
    this.#onTelemetry({
      result: { ...result, isStable: true },
      stable: true,
      diff: 0,
      fps: 8,
      width: rgba.width,
      height: rgba.height,
    });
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
          if (this.#worker && this.#workerHealthy) {
            const copyForFallback = new Uint8ClampedArray(img.data);
            const buf = img.data.buffer;
            this.#replyTimeout = window.setTimeout(() => {
              this.#workerHealthy = false;
              void this.#runLocalFallbackFrame(
                { width: vw, height: vh, data: copyForFallback },
                false,
              );
            }, 900);
            this.#worker.postMessage(
              { type: 'frame', width: vw, height: vh, buffer: buf },
              [buf],
            );
          } else {
            void this.#runLocalFallbackFrame(
              { width: vw, height: vh, data: img.data },
              false,
            );
          }
        }
      }
      const nextDelayMs = this.#idleTicks > 5 ? 500 : 125;
      this.#timer = window.setTimeout(tick, nextDelayMs);
    };
    this.#timer = window.setTimeout(tick, 125);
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
    this.#busy = true;
    if (this.#worker && this.#workerHealthy) {
      const buf = img.data.buffer;
      this.#replyTimeout = window.setTimeout(() => {
        this.#workerHealthy = false;
        void this.#runLocalFallbackFrame(
          { width: img.width, height: img.height, data: copy.data },
          true,
        );
      }, 900);
      this.#worker.postMessage(
        {
          type: 'frame',
          width: img.width,
          height: img.height,
          buffer: buf,
          bypassStability: true,
        },
        [buf],
      );
    } else {
      void this.#runLocalFallbackFrame(
        { width: img.width, height: img.height, data: img.data },
        true,
      );
    }
    bitmap.close();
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
        if (this.#worker && this.#workerHealthy) {
          const buf = img.data.buffer;
          this.#worker.postMessage(
            {
              type: 'frame',
              width: canvas.width,
              height: canvas.height,
              buffer: buf,
              bypassStability: true,
            },
            [buf],
          );
        } else {
          await this.#runLocalFallbackFrame(
            { width: canvas.width, height: canvas.height, data: img.data },
            true,
          );
        }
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
    this.#fallbackGate.reset();
    this.#worker?.postMessage({ type: 'reset_gate' });
  }

  dispose(): void {
    this.stop();
    this.#worker?.terminate();
    this.#worker = null;
  }
}
