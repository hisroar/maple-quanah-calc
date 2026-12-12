import type { JewelColor, PotentialTier } from '@maple-opt/rate-data';
import type { JewelSocketRead, Rect, RgbaFrame } from './types.ts';

export function rgbToHsv(
  r: number,
  g: number,
  b: number,
): { readonly h: number; readonly s: number; readonly v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    } else if (max === gn) {
      h = ((bn - rn) / d + 2) * 60;
    } else {
      h = ((rn - gn) / d + 4) * 60;
    }
  }

  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function isStarPixel(r: number, g: number, b: number): boolean {
  const isGold = r >= 185 && g >= 135 && b <= 115 && r - b >= 75;
  const isBlue = b >= 175 && g >= 120 && r <= 115 && b - r >= 65;
  return isGold || isBlue;
}

export function countHeaderStars(
  frame: RgbaFrame,
  headerRect: Rect,
  dpiScale = 1,
): {
  readonly stars: number;
  readonly rows: number;
  readonly confidence: number;
  readonly minStarY?: number;
  readonly maxStarY?: number;
} {
  const rx = Math.max(0, Math.floor(headerRect.x));
  const ry = Math.max(0, Math.floor(headerRect.y));
  const rw = Math.min(frame.width - rx, Math.floor(headerRect.width));
  const rh = Math.min(frame.height - ry, Math.floor(headerRect.height));
  if (rw <= 0 || rh <= 0) {
    return { stars: 0, rows: 0, confidence: 0 };
  }

  const mask = new Uint8Array(rw * rh);
  const data = frame.data;
  for (let y = 0; y < rh; y++) {
    const rowOff = (ry + y) * frame.width;
    for (let x = 0; x < rw; x++) {
      const idx = (rowOff + rx + x) * 4;
      if (isStarPixel(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
        mask[y * rw + x] = 1;
      }
    }
  }

  const visited = new Uint8Array(rw * rh);
  const effScale = Math.max(0.45, Math.min(2.2, rw / 310 || dpiScale));
  const minArea = Math.max(5, Math.floor(9 * effScale * effScale));
  const maxArea = Math.floor(320 * Math.max(1, dpiScale) * Math.max(1, dpiScale));
  const starCentersY: number[] = [];
  let minStarLocalY = Number.POSITIVE_INFINITY;
  let maxStarLocalY = -1;

  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const start = y * rw + x;
      if (!mask[start] || visited[start]) continue;

      const queue: number[] = [start];
      visited[start] = 1;
      let area = 0;
      let sumY = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cx = cur % rw;
        const cy = (cur - cx) / rw;
        area++;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nbs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < rw ? cur + 1 : -1,
          cy > 0 ? cur - rw : -1,
          cy + 1 < rh ? cur + rw : -1,
        ];
        for (const nb of nbs) {
          if (nb >= 0 && mask[nb] && !visited[nb]) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const aspect = bw / Math.max(1, bh);
      if (area >= minArea && area <= maxArea && aspect >= 0.4 && aspect <= 2.4) {
        starCentersY.push(sumY / area);
        if (minY < minStarLocalY) minStarLocalY = minY;
        if (maxY > maxStarLocalY) maxStarLocalY = maxY;
      }
    }
  }

  if (starCentersY.length === 0) {
    return { stars: 0, rows: 0, confidence: 0.9 };
  }

  starCentersY.sort((a, b) => a - b);
  let rows = 1;
  const rowGapThreshold = Math.max(4, 8 * effScale);
  for (let i = 1; i < starCentersY.length; i++) {
    if (starCentersY[i]! - starCentersY[i - 1]! > rowGapThreshold) {
      rows++;
    }
  }

  const stars = Math.min(30, starCentersY.length);
  const confidence = stars > 0 ? 0.98 : 0.9;
  return {
    stars,
    rows,
    confidence,
    minStarY: ry + minStarLocalY,
    maxStarY: ry + maxStarLocalY,
  };
}

export function classifyPotentialTier(
  frame: RgbaFrame,
  potRect: Rect,
): { readonly tier: PotentialTier | 'none'; readonly confidence: number } {
  const rx = Math.max(0, Math.floor(potRect.x));
  const ry = Math.max(0, Math.floor(potRect.y));
  const rw = Math.min(frame.width - rx, Math.floor(potRect.width));
  const rh = Math.min(frame.height - ry, Math.floor(potRect.height));
  if (rw <= 0 || rh <= 0) {
    return { tier: 'none', confidence: 0 };
  }

  let greenCount = 0;
  let goldCount = 0;
  let purpleCount = 0;
  let blueCount = 0;
  const data = frame.data;

  for (let y = ry; y < ry + rh; y++) {
    const rowOff = y * frame.width;
    for (let x = rx; x < rx + rw; x++) {
      const idx = (rowOff + x) * 4;
      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      if (Math.max(r, g, b) < 85) continue;
      const hsv = rgbToHsv(r, g, b);
      if (hsv.s < 0.35 || hsv.v < 0.35) continue;

      if (hsv.h >= 78 && hsv.h <= 158) greenCount++;
      else if (hsv.h >= 30 && hsv.h <= 62) goldCount++;
      else if (hsv.h >= 260 && hsv.h <= 325) purpleCount++;
      else if (hsv.h >= 190 && hsv.h <= 245) blueCount++;
    }
  }

  const candidates: Array<{ tier: PotentialTier; count: number }> = [
    { tier: 'legendary', count: greenCount },
    { tier: 'unique', count: goldCount },
    { tier: 'epic', count: purpleCount },
    { tier: 'rare', count: blueCount },
  ];
  candidates.sort((a, b) => b.count - a.count);

  const top = candidates[0]!;
  const second = candidates[1]!;
  if (top.count < 4) {
    return { tier: 'none', confidence: 0.75 };
  }
  const margin = top.count / Math.max(1, top.count + second.count);
  return {
    tier: top.tier,
    confidence: Math.min(0.99, 0.65 + margin * 0.34),
  };
}

export function classifyJewelSockets(
  frame: RgbaFrame,
  socketRects: readonly Rect[],
): readonly JewelSocketRead[] {
  const data = frame.data;
  const results: JewelSocketRead[] = [];

  for (let i = 0; i < socketRects.length; i++) {
    const sr = socketRects[i]!;
    const rx = Math.max(0, Math.floor(sr.x));
    const ry = Math.max(0, Math.floor(sr.y));
    const rw = Math.min(frame.width - rx, Math.floor(sr.width));
    const rh = Math.min(frame.height - ry, Math.floor(sr.height));

    if (rw <= 0 || rh <= 0) {
      results.push({ index: i, color: 'locked', confidence: 0.5 });
      continue;
    }

    const hueBuckets = new Uint8Array(12); // 30-deg buckets
    let redCnt = 0;
    let greenCnt = 0;
    let blueCnt = 0;
    let purpleCnt = 0;
    let graySilverCnt = 0;
    let darkVoidCnt = 0;
    let totalSamples = 0;

    for (let y = ry; y < ry + rh; y++) {
      const rowOff = y * frame.width;
      for (let x = rx; x < rx + rw; x++) {
        const idx = (rowOff + x) * 4;
        const r = data[idx]!;
        const g = data[idx + 1]!;
        const b = data[idx + 2]!;
        const hsv = rgbToHsv(r, g, b);
        totalSamples++;

        if (hsv.s >= 0.28 && hsv.v >= 0.35) {
          const bucket = Math.min(11, Math.floor(hsv.h / 30));
          hueBuckets[bucket] = 1;
          if (hsv.h < 28 || hsv.h >= 332) redCnt++;
          else if (hsv.h >= 82 && hsv.h <= 170) greenCnt++;
          else if (hsv.h >= 180 && hsv.h <= 255) blueCnt++;
          else if (hsv.h >= 260 && hsv.h <= 331) purpleCnt++;
        } else if (hsv.s < 0.22 && hsv.v >= 0.42) {
          graySilverCnt++;
        } else if (hsv.v < 0.32) {
          darkVoidCnt++;
        }
      }
    }

    let distinctHues = 0;
    for (let b = 0; b < 12; b++) {
      if (hueBuckets[b]) distinctHues++;
    }

    const maxChromatic = Math.max(redCnt, greenCnt, blueCnt, purpleCnt);
    const minPrismRatio = Math.max(1, totalSamples * 0.03);

    // Classic RGB rainbow OR GMS iridescent cyan + pink/magenta Prismatic pip
    const isRainbowPrism =
      distinctHues >= 3 &&
      redCnt >= minPrismRatio &&
      greenCnt >= minPrismRatio &&
      blueCnt >= minPrismRatio;
    const isIridescentPrism =
      blueCnt >= minPrismRatio && purpleCnt + redCnt >= minPrismRatio;

    if (isRainbowPrism || isIridescentPrism) {
      results.push({ index: i, color: 'prismatic', confidence: 0.98 });
      continue;
    }

    if (maxChromatic >= Math.max(3, totalSamples * 0.1)) {
      let color: JewelColor = 'red';
      if (greenCnt === maxChromatic) color = 'green';
      else if (blueCnt === maxChromatic) color = 'blue';
      else if (purpleCnt === maxChromatic) color = 'purple';
      results.push({ index: i, color, confidence: 0.97 });
      continue;
    }

    if (graySilverCnt >= darkVoidCnt * 0.65 && graySilverCnt >= 4) {
      results.push({ index: i, color: 'gray', confidence: 0.94 });
    } else {
      results.push({ index: i, color: 'locked', confidence: 0.94 });
    }
  }

  return results;
}

/**
 * Classifies the 3 small circular jewel pips arranged along the top strip of
 * a GMS v.272 equipment tooltip's silver item icon box.
 */
export function detectIconBoxJewelSockets(
  frame: RgbaFrame,
  iconBoxRect: Rect,
): readonly JewelSocketRead[] {
  const pipSize = Math.max(5, Math.round(iconBoxRect.width * 0.19));
  const pipY = iconBoxRect.y + Math.round(iconBoxRect.height * 0.05);
  const centerFracs = [0.24, 0.49, 0.74] as const;
  const pipRects: Rect[] = centerFracs.map((f) => ({
    x: Math.round(iconBoxRect.x + iconBoxRect.width * f - pipSize / 2),
    y: pipY,
    width: pipSize,
    height: pipSize,
  }));
  return classifyJewelSockets(frame, pipRects);
}

export function detectExpiryBanner(
  frame: RgbaFrame,
  footerRect: Rect,
): { readonly hasExpiryWarning: boolean; readonly redPixelCount: number } {
  const rx = Math.max(0, Math.floor(footerRect.x));
  const ry = Math.max(0, Math.floor(footerRect.y));
  const rw = Math.min(frame.width - rx, Math.floor(footerRect.width));
  const rh = Math.min(frame.height - ry, Math.floor(footerRect.height));
  if (rw <= 0 || rh <= 0) {
    return { hasExpiryWarning: false, redPixelCount: 0 };
  }

  let redPixelCount = 0;
  const data = frame.data;
  for (let y = ry; y < ry + rh; y++) {
    const rowOff = y * frame.width;
    for (let x = rx; x < rx + rw; x++) {
      const idx = (rowOff + x) * 4;
      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      if (r >= 185 && g <= 110 && b <= 100 && r - g >= 85) {
        redPixelCount++;
      }
    }
  }

  return {
    hasExpiryWarning: redPixelCount >= 18,
    redPixelCount,
  };
}
