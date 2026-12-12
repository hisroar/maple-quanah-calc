import { countHeaderStars } from './channels.ts';
import type { DetectedTooltip, Rect, RgbaFrame } from './types.ts';

function isSyntheticDarkTooltipBg(r: number, g: number, b: number): boolean {
  // Synthetic golden tooltips use [18, 22, 32]; exclude near-black game map tiles (sum < 24)
  return r <= 40 && g <= 44 && b <= 56 && r + g + b >= 24;
}

function isGmsDarkSlate(r: number, g: number, b: number): boolean {
  return (
    r >= 24 &&
    r <= 84 &&
    g >= 28 &&
    g <= 92 &&
    b >= 34 &&
    b <= 104 &&
    b - r >= 2 &&
    b - r <= 32
  );
}

function isGmsCpTealBar(r: number, g: number, b: number): boolean {
  return (
    r >= 46 &&
    r <= 86 &&
    g >= 80 &&
    g <= 120 &&
    b >= 100 &&
    b <= 146 &&
    b - r >= 22
  );
}

function isGmsStatSlate(r: number, g: number, b: number): boolean {
  return (
    r >= 88 &&
    r <= 162 &&
    g >= 98 &&
    g <= 172 &&
    b >= 110 &&
    b <= 184 &&
    b >= r
  );
}

function isGmsGoldStar(r: number, g: number, b: number): boolean {
  return (
    r >= 185 &&
    g >= 155 &&
    b <= 70 &&
    r - g <= 60 &&
    g - b >= 100 &&
    r - b >= 120
  );
}

function rectsOverlap(a: Rect, b: Rect, minIou = 0.25): boolean {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);
  if (x1 <= x0 || y1 <= y0) return false;
  const inter = (x1 - x0) * (y1 - y0);
  const union = a.width * a.height + b.width * b.height - inter;
  return inter / Math.max(1, union) >= minIou;
}

function pointInsideRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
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
 * Detects the GMS v.272+ Character Stat Window anchored by its distinctive
 * teal Combat Power bar sitting directly above the Stat & Combat panels.
 */
function detectGmsStatWindow(frame: RgbaFrame): DetectedTooltip | null {
  const { width: w, height: h, data } = frame;
  const step = Math.max(2, Math.floor(w / 640));
  const cols = Math.floor(w / step);
  const rows = Math.floor(h / step);
  const mask = new Uint8Array(cols * rows);

  for (let gy = 0; gy < rows; gy++) {
    const py = gy * step;
    const rowOff = py * w;
    for (let gx = 0; gx < cols; gx++) {
      const px = gx * step;
      const idx = (rowOff + px) * 4;
      if (isGmsCpTealBar(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
        mask[gy * cols + gx] = 1;
      }
    }
  }

  const visited = new Uint8Array(cols * rows);
  let bestBar: { rect: Rect; score: number } | null = null;

  for (let sy = 0; sy < rows; sy++) {
    for (let sx = 0; sx < cols; sx++) {
      const start = sy * cols + sx;
      if (!mask[start] || visited[start]) continue;

      const queue: number[] = [start];
      visited[start] = 1;
      let minGx = sx;
      let maxGx = sx;
      let minGy = sy;
      let maxGy = sy;
      let cnt = 0;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cx = cur % cols;
        const cy = (cur - cx) / cols;
        cnt++;
        if (cx < minGx) minGx = cx;
        if (cx > maxGx) maxGx = cx;
        if (cy < minGy) minGy = cy;
        if (cy > maxGy) maxGy = cy;

        const nbs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < cols ? cur + 1 : -1,
          cy > 0 ? cur - cols : -1,
          cy + 1 < rows ? cur + cols : -1,
        ];
        for (const nb of nbs) {
          if (nb >= 0 && mask[nb] && !visited[nb]) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }

      const bw = (maxGx - minGx + 1) * step;
      const bh = (maxGy - minGy + 1) * step;
      if (bw < w * 0.16 || bw > w * 0.38) continue;
      const aspect = bw / Math.max(1, bh);
      if (aspect < 6.0 || aspect > 22.0) continue;
      const bboxCells = (maxGx - minGx + 1) * (maxGy - minGy + 1);
      const fill = cnt / Math.max(1, bboxCells);
      if (fill < 0.45) continue;

      // Pixel-refine Combat Power teal bar bounds
      const roughX = minGx * step;
      const roughY = minGy * step;
      const midY = Math.min(h - 1, Math.floor(roughY + bh * 0.5));
      const midX = Math.min(w - 1, Math.floor(roughX + bw * 0.5));

      let x0 = roughX;
      while (x0 > Math.max(0, roughX - step * 2)) {
        const idx = (midY * w + (x0 - 1)) * 4;
        if (!isGmsCpTealBar(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        x0--;
      }
      let x1 = roughX + bw - 1;
      while (x1 < Math.min(w - 1, roughX + bw + step * 2)) {
        const idx = (midY * w + (x1 + 1)) * 4;
        if (!isGmsCpTealBar(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        x1++;
      }
      let y0 = roughY;
      while (y0 > Math.max(0, roughY - step * 2)) {
        const idx = ((y0 - 1) * w + midX) * 4;
        if (!isGmsCpTealBar(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        y0--;
      }
      let y1 = roughY + bh - 1;
      while (y1 < Math.min(h - 1, roughY + bh + step * 2)) {
        const idx = ((y1 + 1) * w + midX) * 4;
        if (!isGmsCpTealBar(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        y1++;
      }

      const refW = x1 - x0 + 1;
      const refH = y1 - y0 + 1;

      // Verify Stat slate panel exists directly below Combat Power bar
      const probeBelowY = Math.min(h - 1, y1 + Math.max(8, Math.round(refH * 2.5)));
      let slateHits = 0;
      let slateTot = 0;
      for (let px = x0 + 10; px <= x1 - 10; px += Math.max(4, Math.floor(refW / 18))) {
        const idx = (probeBelowY * w + px) * 4;
        slateTot++;
        if (isGmsStatSlate(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
          slateHits++;
        }
      }
      if (slateTot === 0 || slateHits / slateTot < 0.45) continue;

      if (!bestBar || cnt > bestBar.score) {
        bestBar = {
          rect: { x: x0, y: y0, width: refW, height: refH },
          score: cnt,
        };
      }
    }
  }

  if (!bestBar) return null;
  const cp = bestBar.rect;
  const statX = Math.max(0, cp.x - Math.round(cp.width * 0.03));
  const statW = Math.min(w - statX, Math.round(cp.width * 1.06));
  const statY = Math.max(0, cp.y - Math.round(cp.width * 0.105));
  const statH = Math.min(h - statY, Math.round(cp.width * 1.02));

  const ciY = Math.max(0, statY - Math.round(cp.width * 0.515));
  const ciH = Math.max(20, statY - ciY);

  return {
    rect: { x: statX, y: statY, width: statW, height: statH },
    dpiScale: Math.max(0.85, statW / 445),
    kind: 'stat_window',
    style: 'gms_v272',
    auxRects: {
      cpBarRect: cp,
      charInfoRect: { x: statX, y: ciY, width: statW, height: ciH },
    },
  };
}

function findVerticalTooltipSeam(
  frame: RgbaFrame,
  searchMinX: number,
  searchMaxX: number,
  yStart: number,
  yEnd: number,
  isLeftSide: boolean,
): number | null {
  const { width: w, height: h, data } = frame;
  const xMin = Math.max(3, Math.floor(searchMinX));
  const xMax = Math.min(w - 4, Math.ceil(searchMaxX));
  const ys = Math.max(0, Math.floor(yStart));
  const ye = Math.min(h - 1, Math.ceil(yEnd));
  if (xMax <= xMin || ye <= ys + 20) return null;

  let bestX = -1;
  let bestScore = -1;
  const stepY = Math.max(2, Math.floor((ye - ys) / 90));

  for (let x = xMin; x <= xMax; x++) {
    let score = 0;
    let total = 0;
    for (let y = ys; y <= ye; y += stepY) {
      total++;
      const cIdx = (y * w + x) * 4;
      const inX = isLeftSide ? x + 4 : x - 4;
      const outX = isLeftSide ? x - 3 : x + 3;
      const iIdx = (y * w + inX) * 4;
      const oIdx = (y * w + outX) * 4;

      const r = data[cIdx]!;
      const g = data[cIdx + 1]!;
      const b = data[cIdx + 2]!;
      const ir = data[iIdx]!;
      const ig = data[iIdx + 1]!;
      const ib = data[iIdx + 2]!;
      const or = data[oIdx]!;
      const og = data[oIdx + 1]!;
      const ob = data[oIdx + 2]!;

      const cLum = r + g + b;
      const iLum = ir + ig + ib;
      const oLum = or + og + ob;
      const insideSlate = isGmsDarkSlate(ir, ig, ib);
      if (!insideSlate) continue;

      const neutralBorder =
        r >= 52 && r <= 170 && Math.abs(r - g) <= 22 && Math.abs(b - g) <= 28;
      if (neutralBorder && (cLum - iLum >= 16 || cLum - oLum >= 16)) {
        score += 2;
      } else if (!isGmsDarkSlate(or, og, ob)) {
        score += 1;
      }
    }

    if (total > 0 && score >= total * 0.45 && score > bestScore) {
      bestScore = score;
      bestX = x;
    }
  }

  return bestX >= 0 ? bestX : null;
}

function locateIconBoxInTooltip(
  frame: RgbaFrame,
  tooltipRect: Rect,
): Rect | undefined {
  const { width: w, height: h, data } = frame;
  const tw = tooltipRect.width;
  const ibX = tooltipRect.x + Math.round(tw * 0.048);
  const ibSize = Math.max(16, Math.round(tw * 0.238));
  const ySearchStart = Math.max(0, tooltipRect.y + Math.round(tw * 0.14));
  const ySearchEnd = Math.min(
    h - 1,
    tooltipRect.y + Math.round(tw * 0.68),
  );

  // Look for bottom horizontal bright silver border of icon box spanning [ibX..ibX+ibSize]
  const silverRows: number[] = [];
  for (let y = ySearchStart; y <= ySearchEnd; y++) {
    let brightNeutral = 0;
    let span = 0;
    const rowOff = y * w;
    for (let x = ibX + 2; x < Math.min(w, ibX + ibSize - 2); x++) {
      span++;
      const idx = (rowOff + x) * 4;
      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      if (r >= 135 && g >= 135 && b >= 135 && Math.abs(r - b) <= 26) {
        brightNeutral++;
      }
    }
    if (span > 0 && brightNeutral / span >= 0.65) {
      silverRows.push(y);
    }
  }

  if (silverRows.length >= 2) {
    const bottomEdge = silverRows[silverRows.length - 1]!;
    const topEdge = Math.max(tooltipRect.y + 4, bottomEdge - ibSize + 1);
    return {
      x: ibX,
      y: topEdge,
      width: ibSize,
      height: ibSize,
    };
  }

  return undefined;
}

function buildTooltipFromCenterAnchor(
  frame: RgbaFrame,
  cx: number,
  anchorY: number,
  isStarAnchor: boolean,
  blockedRects: readonly Rect[],
  expectedIconLeftX?: number,
): { readonly tooltip: DetectedTooltip; readonly stars: number } | null {
  const { width: w, height: h, data } = frame;
  const nomW = Math.round(w * 0.169);

  const probeY0 = isStarAnchor
    ? anchorY + Math.max(12, Math.round(nomW * 0.08))
    : Math.max(0, anchorY - Math.round(nomW * 0.28));
  const probeY1 = isStarAnchor
    ? Math.min(h - 8, anchorY + Math.round(nomW * 1.45))
    : Math.min(h - 8, anchorY + Math.round(nomW * 0.72));

  const seamL = findVerticalTooltipSeam(
    frame,
    cx - nomW * 0.65,
    cx - nomW * 0.22,
    probeY0,
    probeY1,
    true,
  );
  const seamR = findVerticalTooltipSeam(
    frame,
    cx + nomW * 0.22,
    cx + nomW * 0.65,
    probeY0,
    probeY1,
    false,
  );

  let x0: number;
  let x1: number;
  if (seamL !== null && seamR !== null) {
    x0 = seamL;
    x1 = seamR;
  } else if (seamL !== null) {
    x0 = seamL;
    x1 = Math.min(w - 1, seamL + nomW);
  } else if (seamR !== null) {
    x1 = seamR;
    x0 = Math.max(0, seamR - nomW);
  } else {
    return null;
  }

  const tw = x1 - x0 + 1;
  if (tw < w * 0.145 || tw > w * 0.205) return null;

  // Verify the anchor band itself rests on dark-slate interior (rejects white inventory portrait)
  const starBandTop = Math.max(0, anchorY - 4);
  const starBandBot = Math.min(h - 1, anchorY + Math.max(8, Math.round(tw * 0.06)));
  let anchorSlate = 0;
  let anchorNonGold = 0;
  for (let y = starBandTop; y <= starBandBot; y += 2) {
    for (
      let x = x0 + Math.round(tw * 0.12);
      x <= x1 - Math.round(tw * 0.12);
      x += Math.max(3, Math.floor(tw / 24))
    ) {
      const idx = (y * w + x) * 4;
      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      if (isGmsGoldStar(r, g, b)) continue;
      anchorNonGold++;
      if (isGmsDarkSlate(r, g, b)) {
        anchorSlate++;
      }
    }
  }
  if (anchorNonGold > 0 && anchorSlate / anchorNonGold < 0.35) {
    return null;
  }

  // Refine top edge y0
  let y0 = anchorY;
  const maxUp = isStarAnchor ? Math.round(tw * 0.12) : Math.round(tw * 0.58);
  const scanLeft = x0 + Math.round(tw * 0.1);
  const scanRight = x1 - Math.round(tw * 0.1);
  const gapLeft = x0 + Math.round(tw * 0.3);
  const gapRight = x0 + Math.round(tw * 0.46);
  const marginW = Math.max(6, Math.round(tw * 0.045));
  const nonSlateLimit = isStarAnchor ? 2 : 3;
  const slateFracThresh = isStarAnchor ? 0.35 : 0.26;
  let nonSlateStreak = 0;

  for (let y = anchorY; y >= Math.max(0, anchorY - maxUp); y--) {
    let slateCnt = 0;
    let tot = 0;
    for (let x = scanLeft; x <= scanRight; x += Math.max(4, Math.floor(tw / 16))) {
      tot++;
      const idx = (y * w + x) * 4;
      if (isGmsDarkSlate(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
        slateCnt++;
      }
    }
    let insideRow = tot > 0 && slateCnt / tot >= slateFracThresh;

    if (!insideRow && !isStarAnchor) {
      if (anchorY - y <= Math.round(tw * 0.28)) {
        let gapSlate = 0;
        let gapTot = 0;
        for (let x = gapLeft; x <= gapRight; x += 2) {
          gapTot++;
          const idx = (y * w + x) * 4;
          if (isGmsDarkSlate(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
            gapSlate++;
          }
        }
        if (gapTot > 0 && gapSlate / gapTot >= 0.5) {
          insideRow = true;
        }
      }

      if (!insideRow) {
        let leftMSlate = 0;
        let leftMTot = 0;
        let rightMSlate = 0;
        let rightMTot = 0;
        for (let x = x0 + 3; x <= x0 + marginW; x += 2) {
          leftMTot++;
          const idx = (y * w + x) * 4;
          if (isGmsDarkSlate(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
            leftMSlate++;
          }
        }
        for (let x = x1 - marginW; x <= x1 - 3; x += 2) {
          rightMTot++;
          const idx = (y * w + x) * 4;
          if (isGmsDarkSlate(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
            rightMSlate++;
          }
        }
        if (
          leftMTot > 0 &&
          rightMTot > 0 &&
          leftMSlate / leftMTot >= 0.55 &&
          rightMSlate / rightMTot >= 0.55
        ) {
          insideRow = true;
        }
      }
    }

    if (!insideRow) {
      nonSlateStreak++;
      if (nonSlateStreak >= nonSlateLimit) {
        y0 = y + nonSlateLimit;
        break;
      }
    } else {
      nonSlateStreak = 0;
      y0 = y;
    }
  }

  // Clamp top edge cleanly so inventory panels above stars never pull y0 way up
  if (isStarAnchor) {
    y0 = Math.max(y0, anchorY - Math.round(tw * 0.085));
  }

  // Refine bottom edge y1 by scanning dark-slate rows downward
  const startDown = Math.min(h - 1, y0 + Math.round(tw * 0.72));
  let y1 = startDown;
  let endStreak = 0;
  for (let y = startDown; y < h; y++) {
    let slateCnt = 0;
    let tot = 0;
    for (let x = scanLeft; x <= scanRight; x += Math.max(4, Math.floor(tw / 18))) {
      tot++;
      const idx = (y * w + x) * 4;
      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      if (
        isGmsDarkSlate(r, g, b) ||
        (r >= 40 && r <= 125 && Math.abs(r - g) <= 20 && b >= g)
      ) {
        slateCnt++;
      }
    }
    const frac = tot > 0 ? slateCnt / tot : 0;
    if (frac >= 0.4) {
      endStreak = 0;
      y1 = y;
    } else {
      endStreak++;
      if (endStreak >= 4) break;
    }
  }

  let th = y1 - y0 + 1;
  if (th < tw * 1.1 || th > h * 0.92) return null;

  let rect: Rect = { x: x0, y: y0, width: tw, height: th };
  if (blockedRects.some((br) => rectsOverlap(rect, br, 0.25))) {
    return null;
  }

  // Verify substantial dark-slate interior in BOTH left and right halves
  const stepY = Math.max(6, Math.floor(th / 24));
  const stepX = Math.max(4, Math.floor(tw / 24));
  let leftSlate = 0;
  let leftTot = 0;
  for (let y = y0 + Math.round(tw * 0.46); y < y1 - 8; y += stepY) {
    for (let x = x0 + Math.round(tw * 0.06); x < x0 + Math.round(tw * 0.44); x += stepX) {
      leftTot++;
      const idx = (y * w + x) * 4;
      if (isGmsDarkSlate(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
        leftSlate++;
      }
    }
  }
  let rightSlate = 0;
  let rightTot = 0;
  for (let y = y0 + Math.round(tw * 0.28); y < y1 - 8; y += stepY) {
    for (let x = x0 + Math.round(tw * 0.44); x < x1 - 8; x += stepX) {
      rightTot++;
      const idx = (y * w + x) * 4;
      if (isGmsDarkSlate(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
        rightSlate++;
      }
    }
  }
  if (
    leftTot === 0 ||
    leftSlate / leftTot < 0.42 ||
    rightTot === 0 ||
    rightSlate / rightTot < 0.42
  ) {
    return null;
  }

  // Reject regions whose upper header band sits on Equipment Inventory tabs/white portraits
  let headerSlate = 0;
  let headerTot = 0;
  const hStepY = Math.max(2, Math.floor(tw / 36));
  const hStepX = Math.max(4, Math.floor(tw / 24));
  for (
    let y = y0 + Math.round(tw * 0.14);
    y <= Math.min(y1 - 8, y0 + Math.round(tw * 0.36));
    y += hStepY
  ) {
    for (
      let x = x0 + Math.round(tw * 0.1);
      x <= x1 - Math.round(tw * 0.1);
      x += hStepX
    ) {
      headerTot++;
      const idx = (y * w + x) * 4;
      if (isGmsDarkSlate(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
        headerSlate++;
      }
    }
  }
  if (headerTot === 0 || headerSlate / headerTot < 0.38) {
    return null;
  }

  const dpiScale = Math.max(0.55, tw / 320);
  let countedStars = 0;
  if (isStarAnchor) {
    const preStarY = Math.max(0, Math.min(y0, anchorY - Math.round(tw * 0.08)));
    const starRes = countHeaderStars(
      frame,
      { x: x0, y: preStarY, width: tw, height: Math.max(20, Math.round(tw * 0.22)) },
      dpiScale,
    );
    countedStars = starRes.stars;
    if (countedStars < 5) {
      return null;
    }
    if (starRes.minStarY !== undefined) {
      y0 = Math.max(0, starRes.minStarY - Math.max(3, Math.round(tw * 0.028)));
      th = y1 - y0 + 1;
      if (th < tw * 1.1) return null;
      rect = { x: x0, y: y0, width: tw, height: th };
      if (blockedRects.some((br) => rectsOverlap(rect, br, 0.25))) {
        return null;
      }
      const recount = countHeaderStars(
        frame,
        { x: x0, y: y0, width: tw, height: Math.max(16, Math.round(tw * 0.145)) },
        dpiScale,
      );
      if (recount.stars >= 5) {
        countedStars = recount.stars;
      }
    }
  }

  const iconBoxRect = locateIconBoxInTooltip(frame, rect);
  if (!isStarAnchor) {
    if (!iconBoxRect) return null;
    if (
      anchorY < iconBoxRect.y - 6 ||
      anchorY > iconBoxRect.y + iconBoxRect.height + 6
    ) {
      return null;
    }
    if (
      expectedIconLeftX !== undefined &&
      Math.abs(iconBoxRect.x - expectedIconLeftX) > Math.max(10, Math.round(tw * 0.08))
    ) {
      return null;
    }
  }

  return {
    tooltip: {
      rect,
      dpiScale,
      kind: 'equipment',
      style: 'gms_v272',
      auxRects: iconBoxRect ? { iconBoxRect } : undefined,
    },
    stars: countedStars,
  };
}

function detectGmsEquipmentTooltips(
  frame: RgbaFrame,
  blockedRects: readonly Rect[],
): DetectedTooltip[] {
  const { width: w, height: h, data } = frame;
  const binH = Math.max(5, Math.round(h * 0.01));
  const yBins = new Map<number, number[]>();

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const idx = (rowOff + x) * 4;
      if (isGmsGoldStar(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
        const by = Math.floor(y / binH);
        let arr = yBins.get(by);
        if (!arr) {
          arr = [];
          yBins.set(by, arr);
        }
        arr.push(x);
      }
    }
  }

  interface StarAnchor {
    readonly cx: number;
    readonly cy: number;
    readonly minX: number;
    readonly maxX: number;
  }

  const anchors: StarAnchor[] = [];
  const xGap = Math.max(16, Math.round(w * 0.025));

  for (const [by, xsRaw] of yBins.entries()) {
    if (xsRaw.length < 10) continue;
    const xs = [...xsRaw].sort((a, b) => a - b);
    let clStart = xs[0]!;
    let clEnd = xs[0]!;
    let clCount = 1;

    const flushCluster = () => {
      const span = clEnd - clStart;
      if (span >= w * 0.032 && span <= w * 0.21 && clCount >= 10) {
        const cy = by * binH + Math.floor(binH / 2);
        const cx = Math.floor((clStart + clEnd) / 2);
        anchors.push({ cx, cy, minX: clStart, maxX: clEnd });
      }
    };

    for (let i = 1; i < xs.length; i++) {
      const xv = xs[i]!;
      if (xv - clEnd <= xGap) {
        clEnd = xv;
        clCount++;
      } else {
        flushCluster();
        clStart = xv;
        clEnd = xv;
        clCount = 1;
      }
    }
    flushCluster();
  }

  // Evaluate candidates first, preferring highest real star counts and top positions
  anchors.sort((a, b) => a.cy - b.cy);
  const candidates: Array<{ readonly tooltip: DetectedTooltip; readonly stars: number }> = [];
  for (const anc of anchors) {
    if (blockedRects.some((br) => pointInsideRect(anc.cx, anc.cy, br))) {
      continue;
    }
    const built = buildTooltipFromCenterAnchor(
      frame,
      anc.cx,
      anc.cy,
      true,
      blockedRects,
    );
    if (built) {
      candidates.push(built);
    }
  }

  const nomW = Math.round(w * 0.169);
  candidates.sort(
    (a, b) =>
      b.stars - a.stars ||
      Math.abs(a.tooltip.rect.width - nomW) - Math.abs(b.tooltip.rect.width - nomW) ||
      a.tooltip.rect.y - b.tooltip.rect.y,
  );
  const results: DetectedTooltip[] = [];
  for (const c of candidates) {
    if (!results.some((r) => rectsOverlap(r.rect, c.tooltip.rect, 0.2))) {
      results.push(c.tooltip);
    }
  }

  // Fallback 0-star silver-icon-box scan when no starred tooltip overlaps it
  if (results.length === 0) {
    const minBar = Math.round(w * 0.032);
    const maxBar = Math.round(w * 0.052);
    const zeroStarCandidates: Array<{
      readonly built: { readonly tooltip: DetectedTooltip; readonly stars: number };
      readonly anchorX: number;
      readonly anchorY: number;
    }> = [];

    for (let y = Math.round(h * 0.08); y < h - Math.round(h * 0.12); y += 1) {
      const rowOff = y * w;
      let runStart = -1;
      for (let x = 0; x < w - Math.round(nomW * 0.7); x += 2) {
        const idx = (rowOff + x) * 4;
        const r = data[idx]!;
        const g = data[idx + 1]!;
        const b = data[idx + 2]!;
        const silver = r >= 150 && g >= 150 && b >= 150 && Math.abs(r - b) <= 22;
        if (silver) {
          if (runStart < 0) runStart = x;
        } else if (runStart >= 0) {
          const runLen = x - runStart;
          if (runLen >= minBar && runLen <= maxBar) {
            const estCx = runStart + Math.round(nomW * 0.44);
            const dupNearby = zeroStarCandidates.some(
              (c) => Math.abs(c.anchorX - estCx) <= 8 && Math.abs(c.anchorY - y) <= 8,
            );
            if (
              !dupNearby &&
              !blockedRects.some((br) => pointInsideRect(estCx, y, br))
            ) {
              const built = buildTooltipFromCenterAnchor(
                frame,
                estCx,
                y,
                false,
                blockedRects,
                runStart,
              );
              if (built) {
                zeroStarCandidates.push({
                  built,
                  anchorX: estCx,
                  anchorY: y,
                });
              }
            }
          }
          runStart = -1;
        }
      }
    }

    zeroStarCandidates.sort(
      (a, b) =>
        Math.abs(a.built.tooltip.rect.width - nomW) -
        Math.abs(b.built.tooltip.rect.width - nomW),
    );
    for (const c of zeroStarCandidates) {
      if (!results.some((reg) => rectsOverlap(reg.rect, c.built.tooltip.rect, 0.2))) {
        results.push(c.built.tooltip);
      }
    }
  }

  return results;
}

function detectSyntheticRegions(frame: RgbaFrame): readonly DetectedTooltip[] {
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
      if (isSyntheticDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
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

      const probeY = Math.min(h - 1, Math.floor(roughY + roughH * 0.5));
      const probeX = Math.min(w - 1, Math.floor(roughX + roughW * 0.5));

      let x0 = Math.max(0, roughX - gridStep);
      while (x0 < roughX + gridStep && x0 < w) {
        const idx = (probeY * w + x0) * 4;
        if (isSyntheticDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        x0++;
      }

      let x1 = Math.min(w - 1, roughX + roughW + gridStep);
      while (x1 > roughX + roughW - gridStep && x1 > x0) {
        const idx = (probeY * w + x1) * 4;
        if (isSyntheticDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        x1--;
      }

      let y0 = Math.max(0, roughY - gridStep);
      while (y0 < roughY + gridStep && y0 < h) {
        const idx = (y0 * w + probeX) * 4;
        if (isSyntheticDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
        y0++;
      }

      let y1 = Math.min(h - 1, roughY + roughH + gridStep);
      while (y1 > roughY + roughH - gridStep && y1 > y0) {
        const idx = (y1 * w + probeX) * 4;
        if (isSyntheticDarkTooltipBg(data[idx]!, data[idx + 1]!, data[idx + 2]!)) break;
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
        style: 'synthetic',
      });
    }
  }

  return regions;
}

/**
 * Locates both real GMS v.272 tooltips / Stat Windows and synthetic golden
 * frames across arbitrary resolutions (1024x575, 1366x768, 1920x1080, 2560x1440).
 */
export function detectTooltipRegions(frame: RgbaFrame): readonly DetectedTooltip[] {
  const { width: w, height: h } = frame;
  if (w < 180 || h < 160) return [];

  const regions: DetectedTooltip[] = [];

  const blockedRects: Rect[] = [];
  const statWin = detectGmsStatWindow(frame);
  if (statWin) {
    regions.push(statWin);
    blockedRects.push(statWin.rect);
    if (statWin.auxRects?.charInfoRect) {
      blockedRects.push(statWin.auxRects.charInfoRect);
    }
  }

  const tooltips = detectGmsEquipmentTooltips(frame, blockedRects);
  for (const tt of tooltips) {
    regions.push(tt);
  }

  for (const syn of detectSyntheticRegions(frame)) {
    if (!regions.some((r) => rectsOverlap(r.rect, syn.rect, 0.25))) {
      regions.push(syn);
    }
  }

  regions.sort(
    (a, b) =>
      b.rect.width * b.rect.height - a.rect.width * a.rect.height,
  );
  return regions;
}
