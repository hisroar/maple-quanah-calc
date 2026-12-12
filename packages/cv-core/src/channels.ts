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

function classifyStarPixel(
  r: number,
  g: number,
  b: number,
): 'gold' | 'blue' | null {
  if (
    r >= 185 &&
    g >= 155 &&
    b <= 70 &&
    r - g <= 60 &&
    g - b >= 100 &&
    r - b >= 120
  ) {
    return 'gold';
  }
  if (b >= 175 && g >= 120 && r <= 115 && b - r >= 65) {
    return 'blue';
  }
  return null;
}

interface StarComponent {
  readonly cx: number;
  readonly cy: number;
  readonly minY: number;
  readonly maxY: number;
  readonly area: number;
  readonly color: 'gold' | 'blue';
}

interface StarRowCluster {
  readonly color: 'gold' | 'blue';
  readonly count: number;
  readonly meanY: number;
  readonly minY: number;
  readonly maxY: number;
  readonly meanX: number;
  readonly medianArea: number;
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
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
      const cls = classifyStarPixel(data[idx]!, data[idx + 1]!, data[idx + 2]!);
      if (cls === 'gold') {
        mask[y * rw + x] = 1;
      } else if (cls === 'blue') {
        mask[y * rw + x] = 2;
      }
    }
  }

  const visited = new Uint8Array(rw * rh);
  const effScale = Math.max(0.45, Math.min(2.2, rw / 310 || dpiScale));
  const minArea = Math.max(5, Math.floor(9 * effScale * effScale));
  const maxArea = Math.max(24, Math.floor(95 * effScale * effScale));
  const maxDim = Math.max(10, Math.round(rw * 0.044));
  const comps: StarComponent[] = [];

  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const start = y * rw + x;
      const colorCode = mask[start]!;
      if (!colorCode || visited[start]) continue;

      const queue: number[] = [start];
      visited[start] = 1;
      let area = 0;
      let sumX = 0;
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
        sumX += cx;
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
          if (nb >= 0 && mask[nb] === colorCode && !visited[nb]) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const aspect = bw / Math.max(1, bh);
      const compCx = sumX / Math.max(1, area);
      if (
        area >= minArea &&
        area <= maxArea &&
        bw <= maxDim &&
        bh <= maxDim &&
        aspect >= 0.4 &&
        aspect <= 2.4 &&
        compCx >= rw * 0.1 &&
        compCx <= rw * 0.9
      ) {
        comps.push({
          cx: compCx,
          cy: sumY / area,
          minY,
          maxY,
          area,
          color: colorCode === 1 ? 'gold' : 'blue',
        });
      }
    }
  }

  if (comps.length === 0) {
    return { stars: 0, rows: 0, confidence: 0.9 };
  }

  const rowGapThreshold = Math.max(4, 7 * effScale);
  const allRows: StarRowCluster[] = [];

  for (const color of ['gold', 'blue'] as const) {
    const colorComps = comps
      .filter((c) => c.color === color)
      .sort((a, b) => a.cy - b.cy);
    if (colorComps.length === 0) continue;

    const rawGroups: StarComponent[][] = [];
    let curGroup: StarComponent[] = [colorComps[0]!];
    let curMeanY = colorComps[0]!.cy;

    for (let i = 1; i < colorComps.length; i++) {
      const c = colorComps[i]!;
      if (c.cy - curMeanY > rowGapThreshold) {
        rawGroups.push(curGroup);
        curGroup = [c];
        curMeanY = c.cy;
      } else {
        curMeanY = (curMeanY * curGroup.length + c.cy) / (curGroup.length + 1);
        curGroup.push(c);
      }
    }
    rawGroups.push(curGroup);

    for (const grp of rawGroups) {
      let kept = grp;
      if (kept.length >= 3) {
        const med = medianOf(kept.map((c) => c.area));
        kept = kept.filter((c) => c.area >= med * 0.35 && c.area <= med * 2.5);
      }
      if (kept.length === 0) continue;
      const medArea = medianOf(kept.map((c) => c.area));
      if (kept.length > 15) {
        kept = [...kept]
          .sort(
            (a, b) =>
              Math.abs(a.area - medArea) - Math.abs(b.area - medArea) ||
              Math.abs(a.cx - rw * 0.5) - Math.abs(b.cx - rw * 0.5),
          )
          .slice(0, 15);
      }
      const meanY = kept.reduce((s, c) => s + c.cy, 0) / kept.length;
      const meanX = kept.reduce((s, c) => s + c.cx, 0) / kept.length;
      const minY = Math.min(...kept.map((c) => c.minY));
      const maxY = Math.max(...kept.map((c) => c.maxY));
      allRows.push({
        color,
        count: kept.length,
        meanY,
        minY,
        maxY,
        meanX,
        medianArea: medArea,
      });
    }
  }

  if (allRows.length === 0) {
    return { stars: 0, rows: 0, confidence: 0.9 };
  }

  interface BlockCandidate {
    readonly color: 'gold' | 'blue';
    readonly total: number;
    readonly rows: number;
    readonly minStarLocalY: number;
    readonly maxStarLocalY: number;
    readonly meanX: number;
  }

  const candidates: BlockCandidate[] = [];
  const minPairDy = Math.max(6, rw * 0.032);
  const maxPairDy = Math.max(18, rw * 0.095);
  const isCenteredRow1 = (row: StarRowCluster) =>
    Math.abs(row.meanX - rw * 0.5) <= rw * 0.18;

  for (const r1 of allRows) {
    if (!isCenteredRow1(r1)) continue;
    candidates.push({
      color: r1.color,
      total: r1.count,
      rows: 1,
      minStarLocalY: r1.minY,
      maxStarLocalY: r1.maxY,
      meanX: r1.meanX,
    });
  }

  for (const color of ['gold', 'blue'] as const) {
    const rows = allRows.filter((r) => r.color === color);
    for (let i = 0; i < rows.length; i++) {
      const r1 = rows[i]!;
      if (!isCenteredRow1(r1) || r1.count < 12 || r1.count > 15) continue;
      for (let j = i + 1; j < rows.length; j++) {
        const r2 = rows[j]!;
        if (r2.meanY <= r1.meanY) continue;
        if (r2.count < 1 || r2.count > r1.count) continue;
        const dy = r2.meanY - r1.meanY;
        if (dy < minPairDy || dy > maxPairDy) continue;
        if (
          r2.medianArea < r1.medianArea * 0.35 ||
          r2.medianArea > r1.medianArea * 2.5
        ) {
          continue;
        }
        candidates.push({
          color,
          total: r1.count + r2.count,
          rows: 2,
          minStarLocalY: r1.minY,
          maxStarLocalY: r2.maxY,
          meanX: (r1.meanX + r2.meanX) / 2,
        });
      }
    }
  }

  candidates.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (a.color !== b.color) return a.color === 'gold' ? -1 : 1;
    const centerDiff =
      Math.abs(a.meanX - rw * 0.5) - Math.abs(b.meanX - rw * 0.5);
    if (Math.abs(centerDiff) > 4) return centerDiff;
    return b.minStarLocalY - a.minStarLocalY;
  });

  const best = candidates[0];
  if (!best || best.total === 0) {
    return { stars: 0, rows: 0, confidence: 0.9 };
  }

  const stars = Math.min(30, best.total);
  return {
    stars,
    rows: best.rows,
    confidence: 0.98,
    minStarY: ry + best.minStarLocalY,
    maxStarY: ry + best.maxStarLocalY,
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

      if (hsv.h >= 66 && hsv.h <= 158) greenCount++;
      else if (hsv.h >= 28 && hsv.h < 66) goldCount++;
      else if (hsv.h >= 258 && hsv.h <= 328) purpleCount++;
      else if (hsv.h >= 190 && hsv.h <= 248) blueCount++;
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

interface BulletCluster {
  y0: number;
  y1: number;
  g: number;
  yld: number;
  pu: number;
  bl: number;
}

export function detectPotentialLineTiers(
  frame: RgbaFrame,
  potRect: Rect,
): readonly PotentialTier[] {
  const rx = Math.max(0, Math.floor(potRect.x));
  const ry = Math.max(0, Math.floor(potRect.y));
  const rw = Math.min(frame.width - rx, Math.floor(potRect.width));
  const rh = Math.min(frame.height - ry, Math.floor(potRect.height));
  if (rw <= 4 || rh <= 8) {
    return [];
  }

  const stripW = Math.min(rw, Math.max(10, Math.round(rw * 0.085)));
  const minRowPx = Math.max(2, Math.round(rw * 0.011));
  const data = frame.data;

  const clusters: BulletCluster[] = [];
  let cur: BulletCluster | null = null;

  for (let y = ry; y < ry + rh; y++) {
    const rowOff = y * frame.width;
    let g = 0;
    let yld = 0;
    let pu = 0;
    let bl = 0;

    for (let x = rx; x < rx + stripW; x++) {
      const idx = (rowOff + x) * 4;
      const r = data[idx]!;
      const gr = data[idx + 1]!;
      const b = data[idx + 2]!;
      if (Math.max(r, gr, b) < 85) continue;
      const hsv = rgbToHsv(r, gr, b);
      if (hsv.s < 0.35 || hsv.v < 0.35) continue;

      if (hsv.h >= 66 && hsv.h <= 158) g++;
      else if (hsv.h >= 28 && hsv.h < 66) yld++;
      else if (hsv.h >= 258 && hsv.h <= 328) pu++;
      else if (hsv.h >= 190 && hsv.h <= 248) bl++;
    }

    const tot = g + yld + pu + bl;
    if (tot >= minRowPx) {
      if (!cur || y - cur.y1 > 2) {
        cur = { y0: y, y1: y, g, yld, pu, bl };
        clusters.push(cur);
      } else {
        cur.y1 = y;
        cur.g += g;
        cur.yld += yld;
        cur.pu += pu;
        cur.bl += bl;
      }
    }
  }

  const minHeaderH = Math.max(4, Math.round(rw * 0.028));
  const headerIdx = clusters.findIndex((c) => c.y1 - c.y0 + 1 >= minHeaderH);
  if (headerIdx < 0) {
    return [];
  }

  const header = clusters[headerIdx]!;
  const headerH = header.y1 - header.y0 + 1;
  const maxBulletH = Math.max(4, Math.round(headerH * 0.85));
  const maxGap = Math.max(24, Math.round(rw * 0.22));

  const lineTiers: PotentialTier[] = [];
  let prev = header;

  for (let i = headerIdx + 1; i < clusters.length && lineTiers.length < 3; i++) {
    const c = clusters[i]!;
    if (c.y0 - prev.y1 > maxGap) {
      break;
    }
    const h = c.y1 - c.y0 + 1;
    if (h <= maxBulletH) {
      const tier: PotentialTier =
        c.g >= c.yld && c.g >= c.pu && c.g >= c.bl
          ? 'legendary'
          : c.yld >= c.pu && c.yld >= c.bl
            ? 'unique'
            : c.pu >= c.bl
              ? 'epic'
              : 'rare';
      lineTiers.push(tier);
      prev = c;
    }
  }

  return lineTiers;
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
