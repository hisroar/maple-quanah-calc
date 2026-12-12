import type { DetectedTooltip, Rect, RgbaFrame } from './types.ts';

function isDarkTooltipBg(r: number, g: number, b: number): boolean {
  return r <= 56 && g <= 62 && b <= 74;
}

export function computeRegionL1Diff(
  a: RgbaFrame,
  b: RgbaFrame,
  rect?: Rect,
  stride = 3,
): number {
  if (a.width !== b.width || a.height !== b.height) {
    return 255;
  }
  const rx = rect ? Math.max(0, Math.floor(rect.x)) : 0;
  const ry = rect ? Math.max(0, Math.floor(rect.y)) : 0;
  const rw = rect ? Math.min(a.width - rx, Math.floor(rect.width)) : a.width;
  const rh = rect ? Math.min(a.height - ry, Math.floor(rect.height)) : a.height;
  if (rw <= 0 || rh <= 0) return 0;

  let diffSum = 0;
  let samples = 0;
  const da = a.data;
  const db = b.data;
  const w = a.width;

  for (let y = ry; y < ry + rh; y += stride) {
    const rowOff = y * w;
    for (let x = rx; x < rx + rw; x += stride) {
      const idx = (rowOff + x) * 4;
      diffSum +=
        Math.abs(da[idx]! - db[idx]!) +
        Math.abs(da[idx + 1]! - db[idx + 1]!) +
        Math.abs(da[idx + 2]! - db[idx + 2]!);
      samples += 3;
    }
  }
  return samples > 0 ? diffSum / samples : 0;
}

export interface StabilityGateConfig {
  readonly diffThreshold?: number;
  readonly requiredStableFrames?: number;
}

export class StabilityGate {
  readonly #diffThreshold: number;
  readonly #requiredStableFrames: number;
  #prevFrame: RgbaFrame | null = null;
  #stableCount = 0;

  constructor(config: StabilityGateConfig = {}) {
    this.#diffThreshold = config.diffThreshold ?? 3.5;
    this.#requiredStableFrames = config.requiredStableFrames ?? 2;
  }

  push(
    frame: RgbaFrame,
    rect?: Rect,
  ): { readonly stable: boolean; readonly diff: number; readonly stableCount: number } {
    if (!this.#prevFrame) {
      this.#prevFrame = {
        width: frame.width,
        height: frame.height,
        data: new Uint8ClampedArray(frame.data),
      };
      this.#stableCount = 0;
      return { stable: false, diff: 255, stableCount: 0 };
    }

    const diff = computeRegionL1Diff(this.#prevFrame, frame, rect, 4);
    this.#prevFrame = {
      width: frame.width,
      height: frame.height,
      data: new Uint8ClampedArray(frame.data),
    };

    if (diff <= this.#diffThreshold) {
      this.#stableCount++;
    } else {
      this.#stableCount = 0;
    }

    return {
      stable: this.#stableCount >= this.#requiredStableFrames - 1,
      diff,
      stableCount: this.#stableCount,
    };
  }

  reset(): void {
    this.#prevFrame = null;
    this.#stableCount = 0;
  }
}

export class TemporalVoter<T> {
  readonly #history = new Map<string, Array<{ value: T; key: string }>>();
  readonly #windowSize: number;

  constructor(windowSize = 3) {
    this.#windowSize = Math.max(1, windowSize);
  }

  push(slotKey: string, value: T, dedupeKey?: string): void {
    const arr = this.#history.get(slotKey) ?? [];
    arr.push({
      value,
      key: dedupeKey ?? JSON.stringify(value),
    });
    if (arr.length > this.#windowSize) {
      arr.shift();
    }
    this.#history.set(slotKey, arr);
  }

  getConsensus(
    slotKey: string,
  ): { readonly value: T; readonly agreementRatio: number } | null {
    const arr = this.#history.get(slotKey);
    if (!arr || arr.length === 0) return null;

    const counts = new Map<string, { count: number; value: T }>();
    for (const item of arr) {
      const prev = counts.get(item.key);
      if (prev) {
        prev.count++;
      } else {
        counts.set(item.key, { count: 1, value: item.value });
      }
    }

    let best: { count: number; value: T } | null = null;
    for (const c of counts.values()) {
      if (!best || c.count > best.count) {
        best = c;
      }
    }
    if (!best) return null;
    return {
      value: best.value,
      agreementRatio: best.count / arr.length,
    };
  }

  clear(): void {
    this.#history.clear();
  }
}

function estimateDpiScale(frame: RgbaFrame, rect: Rect, isStatWin: boolean): number {
  const baseWidth = isStatWin ? 430 : 310;
  const ratio = rect.width / baseWidth;
  if (ratio >= 1.375) return 1.5;
  if (ratio >= 1.125) return 1.25;
  if (frame.height >= 1350 && rect.width >= baseWidth * 1.15) return 1.25;
  return 1.0;
}

/**
 * Locates dark-translucent MapleStory tooltip / Stat Window boxes across
 * 1366x768, 1920x1080, and 2560x1440 frames without hard-coded pixel positions.
 */
export function detectTooltipRegions(frame: RgbaFrame): readonly DetectedTooltip[] {
  const { width: w, height: h, data } = frame;
  if (w < 180 || h < 160) return [];

  const gridStep = 8;
  const cols = Math.floor(w / gridStep);
  const rows = Math.floor(h / gridStep);
  const darkGrid = new Uint8Array(cols * rows);

  for (let gy = 0; gy < rows; gy++) {
    const py = gy * gridStep + 2;
    if (py >= h) continue;
    const rowOff = py * w;
    for (let gx = 0; gx < cols; gx++) {
      const px = gx * gridStep + 2;
      if (px >= w) continue;
      const idx = (rowOff + px) * 4;
      if (isDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
        darkGrid[gy * cols + gx] = 1;
      }
    }
  }

  const visited = new Uint8Array(cols * rows);
  const regions: DetectedTooltip[] = [];

  for (let sy = 0; sy < rows; sy++) {
    for (let sx = 0; sx < cols; sx++) {
      const startIdx = sy * cols + sx;
      if (!darkGrid[startIdx] || visited[startIdx]) continue;

      const queue: number[] = [startIdx];
      visited[startIdx] = 1;
      let minGx = sx;
      let maxGx = sx;
      let minGy = sy;
      let maxGy = sy;
      let cellCount = 0;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cx = cur % cols;
        const cy = (cur - cx) / cols;
        cellCount++;
        if (cx < minGx) minGx = cx;
        if (cx > maxGx) maxGx = cx;
        if (cy < minGy) minGy = cy;
        if (cy > maxGy) maxGy = cy;

        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < cols ? cur + 1 : -1,
          cy > 0 ? cur - cols : -1,
          cy + 1 < rows ? cur + cols : -1,
        ];
        for (const nb of neighbors) {
          if (nb >= 0 && darkGrid[nb] && !visited[nb]) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }

      const roughX = minGx * gridStep;
      const roughY = minGy * gridStep;
      const roughW = (maxGx - minGx + 1) * gridStep;
      const roughH = (maxGy - minGy + 1) * gridStep;

      if (roughW < 180 || roughH < 160) continue;
      if (roughW > w * 0.9 && roughH > h * 0.9) continue;

      const bboxCells = (maxGx - minGx + 1) * (maxGy - minGy + 1);
      const fillRatio = cellCount / Math.max(1, bboxCells);
      if (fillRatio < 0.55) continue;

      // Refine exact outer edges pixel-by-pixel inside 8px halo
      const probeY = Math.min(h - 1, Math.floor(roughY + roughH * 0.5));
      const probeX = Math.min(w - 1, Math.floor(roughX + roughW * 0.5));

      let x0 = Math.max(0, roughX - gridStep);
      while (x0 < roughX + gridStep && x0 < w) {
        const idx = (probeY * w + x0) * 4;
        if (isDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        x0++;
      }

      let x1 = Math.min(w - 1, roughX + roughW + gridStep);
      while (x1 > roughX + roughW - gridStep && x1 > x0) {
        const idx = (probeY * w + x1) * 4;
        if (isDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        x1--;
      }

      let y0 = Math.max(0, roughY - gridStep);
      while (y0 < roughY + gridStep && y0 < h) {
        const idx = (y0 * w + probeX) * 4;
        if (isDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        y0++;
      }

      let y1 = Math.min(h - 1, roughY + roughH + gridStep);
      while (y1 > roughY + roughH - gridStep && y1 > y0) {
        const idx = (y1 * w + probeX) * 4;
        if (isDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        y1--;
      }

      const rect: Rect = {
        x: x0,
        y: y0,
        width: Math.max(1, x1 - x0 + 1),
        height: Math.max(1, y1 - y0 + 1),
      };

      if (rect.width < 180 || rect.height < 160) continue;

      const isStatWin = rect.width >= rect.height * 0.92;
      const dpiScale = estimateDpiScale(frame, rect, isStatWin);
      regions.push({
        rect,
        dpiScale,
        kind: isStatWin ? 'stat_window' : 'equipment',
      });
    }
  }

  regions.sort(
    (a, b) =>
      b.rect.width * b.rect.height - a.rect.width * a.rect.height,
  );
  return regions;
}
