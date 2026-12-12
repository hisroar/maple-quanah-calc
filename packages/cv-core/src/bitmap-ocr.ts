import type {
  JewelColor,
  PotentialTier,
  QuanahEquipSkillId,
} from '@maple-opt/rate-data';
import { QUANAH_EQUIP_SKILLS } from '@maple-opt/rate-data';
import type { Rect, RgbaFrame } from './types.ts';

// 5x7 crisp pixel-font glyph definitions (each string row is 5 chars wide, 7 rows tall)
const FONT_5X7: Readonly<Record<string, readonly string[]>> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],

  a: ['00000', '00000', '01110', '00001', '01111', '10001', '01111'],
  b: ['10000', '10000', '11110', '10001', '10001', '10001', '11110'],
  c: ['00000', '00000', '01110', '10000', '10000', '10000', '01110'],
  d: ['00001', '00001', '01111', '10001', '10001', '10001', '01111'],
  e: ['00000', '00000', '01110', '10001', '11111', '10000', '01110'],
  f: ['00110', '01001', '01000', '11100', '01000', '01000', '01000'],
  g: ['00000', '01111', '10001', '10001', '01111', '00001', '01110'],
  h: ['10000', '10000', '11110', '10001', '10001', '10001', '10001'],
  i: ['00100', '00000', '00100', '00100', '00100', '00100', '00100'],
  j: ['00010', '00000', '00110', '00010', '00010', '10010', '01100'],
  k: ['10000', '10000', '10010', '10100', '11000', '10100', '10010'],
  l: ['01000', '01000', '01000', '01000', '01000', '01000', '00110'],
  m: ['00000', '00000', '11010', '10101', '10101', '10101', '10001'],
  n: ['00000', '00000', '11110', '10001', '10001', '10001', '10001'],
  o: ['00000', '00000', '01110', '10001', '10001', '10001', '01110'],
  p: ['00000', '00000', '11110', '10001', '11110', '10000', '10000'],
  q: ['00000', '00000', '01111', '10001', '01111', '00001', '00001'],
  r: ['00000', '00000', '10110', '11001', '10000', '10000', '10000'],
  s: ['00000', '00000', '01111', '10000', '01110', '00001', '11110'],
  t: ['00100', '00100', '11111', '00100', '00100', '00101', '00010'],
  u: ['00000', '00000', '10001', '10001', '10001', '10011', '01101'],
  v: ['00000', '00000', '10001', '10001', '10001', '01010', '00100'],
  w: ['00000', '00000', '10001', '10001', '10101', '11011', '10001'],
  x: ['00000', '00000', '10001', '01010', '00100', '01010', '10001'],
  y: ['00000', '00000', '10001', '10001', '01111', '00001', '01110'],
  z: ['00000', '00000', '11111', '00010', '00100', '01000', '11111'],

  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],

  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '[': ['01110', '01000', '01000', '01000', '01000', '01000', '01110'],
  ']': ['01110', '00010', '00010', '00010', '00010', '00010', '01110'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  ',': ['00000', '00000', '00000', '00000', '00000', '00100', '01000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '00100', '00100'],
  "'": ['00100', '00100', '01000', '00000', '00000', '00000', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
};

interface GlyphTemplate {
  readonly ch: string;
  readonly vec: Float32Array;
  readonly norm: number;
  readonly colStart: number;
  readonly colEnd: number;
  readonly activeWidth: number;
}

const TEMPLATES: readonly GlyphTemplate[] = Object.entries(FONT_5X7).map(
  ([ch, rows]) => {
    const vec = new Float32Array(35);
    let sq = 0;
    let colStart = 5;
    let colEnd = -1;
    for (let y = 0; y < 7; y++) {
      const r = rows[y]!;
      for (let x = 0; x < 5; x++) {
        const val = r[x] === '1' ? 1 : 0;
        vec[y * 5 + x] = val;
        sq += val;
        if (val === 1) {
          if (x < colStart) colStart = x;
          if (x > colEnd) colEnd = x;
        }
      }
    }
    return {
      ch,
      vec,
      norm: Math.sqrt(Math.max(1, sq)),
      colStart: colStart <= colEnd ? colStart : 0,
      colEnd: colStart <= colEnd ? colEnd : 4,
      activeWidth: colStart <= colEnd ? colEnd - colStart + 1 : 5,
    };
  },
);

function setPixel(
  frame: RgbaFrame,
  x: number,
  y: number,
  rgb: readonly [number, number, number],
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= frame.width || iy < 0 || iy >= frame.height) return;
  const idx = (iy * frame.width + ix) * 4;
  (frame.data as Uint8ClampedArray)[idx] = rgb[0];
  (frame.data as Uint8ClampedArray)[idx + 1] = rgb[1];
  (frame.data as Uint8ClampedArray)[idx + 2] = rgb[2];
  (frame.data as Uint8ClampedArray)[idx + 3] = 255;
}

export function fillRect(
  frame: RgbaFrame,
  rect: Rect,
  rgb: readonly [number, number, number],
): void {
  const x0 = Math.max(0, Math.round(rect.x));
  const y0 = Math.max(0, Math.round(rect.y));
  const x1 = Math.min(frame.width, Math.round(rect.x + rect.width));
  const y1 = Math.min(frame.height, Math.round(rect.y + rect.height));
  const d = frame.data as Uint8ClampedArray;
  for (let y = y0; y < y1; y++) {
    const off = y * frame.width;
    for (let x = x0; x < x1; x++) {
      const idx = (off + x) * 4;
      d[idx] = rgb[0];
      d[idx + 1] = rgb[1];
      d[idx + 2] = rgb[2];
      d[idx + 3] = 255;
    }
  }
}

export function drawBitmapText(
  frame: RgbaFrame,
  text: string,
  startX: number,
  startY: number,
  rgb: readonly [number, number, number],
  scale = 1,
): number {
  let cursorX = startX;
  const pxW = Math.max(1, Math.round(scale));
  const charStep = Math.round(6 * scale);
  const spaceStep = Math.round(4 * scale);

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === ' ') {
      cursorX += spaceStep;
      continue;
    }
    const rows = FONT_5X7[ch] ?? FONT_5X7[ch.toUpperCase()];
    if (!rows) {
      cursorX += spaceStep;
      continue;
    }
    for (let gy = 0; gy < 7; gy++) {
      const row = rows[gy]!;
      const py0 = Math.round(startY + gy * scale);
      const py1 = Math.round(startY + (gy + 1) * scale);
      for (let gx = 0; gx < 5; gx++) {
        if (row[gx] !== '1') continue;
        const px0 = Math.round(cursorX + gx * scale);
        const px1 = Math.round(cursorX + (gx + 1) * scale);
        for (let py = py0; py < Math.max(py0 + 1, py1); py++) {
          for (let px = px0; px < Math.max(px0 + pxW, px1); px++) {
            setPixel(frame, px, py, rgb);
          }
        }
      }
    }
    cursorX += charStep;
  }
  return cursorX;
}

export type PixelMaskPredicate = (r: number, g: number, b: number) => boolean;

export const DEFAULT_TEXT_MASK: PixelMaskPredicate = (r, g, b) =>
  Math.max(r, g, b) >= 120;

export const PURPLE_TEXT_MASK: PixelMaskPredicate = (r, g, b) =>
  r >= 145 && b >= 180 && g <= 165 && b - g >= 35;

export function recognizeBitmapTextLines(
  frame: RgbaFrame,
  rect: Rect,
  maskFn: PixelMaskPredicate = DEFAULT_TEXT_MASK,
  dpiScale = 1,
): readonly string[] {
  const rx = Math.max(0, Math.floor(rect.x));
  const ry = Math.max(0, Math.floor(rect.y));
  const rw = Math.min(frame.width - rx, Math.floor(rect.width));
  const rh = Math.min(frame.height - ry, Math.floor(rect.height));
  if (rw <= 2 || rh <= 2) return [];

  const data = frame.data;
  const rowCounts = new Int32Array(rh);

  for (let y = 0; y < rh; y++) {
    let cnt = 0;
    const rowOff = (ry + y) * frame.width;
    for (let x = 0; x < rw; x++) {
      const idx = (rowOff + rx + x) * 4;
      if (maskFn(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
        cnt++;
      }
    }
    rowCounts[y] = cnt;
  }

  // Segment horizontal text line bands
  const bands: Array<{ y0: number; y1: number }> = [];
  let inBand = false;
  let bandStart = 0;
  for (let y = 0; y < rh; y++) {
    const active = rowCounts[y]! >= 2;
    if (active && !inBand) {
      inBand = true;
      bandStart = y;
    } else if (!active && inBand) {
      inBand = false;
      if (y - bandStart >= Math.max(4, Math.floor(5 * dpiScale))) {
        bands.push({ y0: bandStart, y1: y - 1 });
      }
    }
  }
  if (inBand && rh - bandStart >= Math.max(4, Math.floor(5 * dpiScale))) {
    bands.push({ y0: bandStart, y1: rh - 1 });
  }

  const lines: string[] = [];
  const expectedGlyphHeight = 7 * dpiScale;

  for (const band of bands) {
    // Reject tall jewel tiles or banner decorations
    if (band.y1 - band.y0 + 1 > expectedGlyphHeight * 2.2) continue;

    // Extend to full 7-row height when top/bottom rows of lowercase/punctuation are blank
    const bandH = band.y1 - band.y0 + 1;
    const padY0 = band.y0;
    const padY1 = Math.max(band.y1, band.y0 + Math.round(expectedGlyphHeight) - 1);
    const fullH = Math.min(rh - padY0, Math.max(bandH, padY1 - padY0 + 1));

    const colActive = new Uint8Array(rw);
    for (let x = 0; x < rw; x++) {
      for (let y = band.y0; y <= band.y1; y++) {
        const idx = ((ry + y) * frame.width + rx + x) * 4;
        if (maskFn(data[idx]!, data[idx + 1]!, data[idx + 2]!)) {
          colActive[x] = 1;
          break;
        }
      }
    }

    const blobs: Array<{ x0: number; x1: number }> = [];
    let inBlob = false;
    let bStart = 0;
    for (let x = 0; x < rw; x++) {
      if (colActive[x] && !inBlob) {
        inBlob = true;
        bStart = x;
      } else if (!colActive[x] && inBlob) {
        inBlob = false;
        blobs.push({ x0: bStart, x1: x - 1 });
      }
    }
    if (inBlob) blobs.push({ x0: bStart, x1: rw - 1 });
    if (blobs.length === 0) continue;

    let lineStr = '';
    const spaceGapThreshold = Math.max(5, Math.round(4.1 * dpiScale));

    for (let bi = 0; bi < blobs.length; bi++) {
      const b = blobs[bi]!;
      if (bi > 0) {
        const prev = blobs[bi - 1]!;
        const gap = b.x0 - prev.x1 - 1;
        if (gap >= spaceGapThreshold) {
          lineStr += ' ';
        }
      }

      const bw = b.x1 - b.x0 + 1;
      const sample = new Float32Array(35);
      let sampleSq = 0;

      // Project blob's active span onto 5x7 matrix while keeping line vertical alignment intact
      for (let ty = 0; ty < 7; ty++) {
        const sy = Math.min(
          rh - 1,
          Math.floor(padY0 + ((ty + 0.5) / 7) * fullH),
        );
        const rowOff = (ry + sy) * frame.width;
        for (let tx = 0; tx < 5; tx++) {
          const sx = Math.min(
            b.x1,
            Math.max(b.x0, Math.floor(b.x0 + ((tx + 0.5) / 5) * bw)),
          );
          const idx = (rowOff + rx + sx) * 4;
          const v = maskFn(data[idx]!, data[idx + 1]!, data[idx + 2]!) ? 1 : 0;
          sample[ty * 5 + tx] = v;
          sampleSq += v;
        }
      }

      if (sampleSq === 0) continue;
      const sampleNorm = Math.sqrt(sampleSq);
      let bestCh = '?';
      let bestScore = -1;

      for (const tmpl of TEMPLATES) {
        let dot = 0;
        let tSq = 0;
        for (let ty = 0; ty < 7; ty++) {
          for (let tx = 0; tx < 5; tx++) {
            const gx = Math.min(
              tmpl.colEnd,
              Math.max(
                tmpl.colStart,
                Math.floor(tmpl.colStart + ((tx + 0.5) / 5) * tmpl.activeWidth),
              ),
            );
            const tv = tmpl.vec[ty * 5 + gx]!;
            tSq += tv;
            dot += sample[ty * 5 + tx]! * tv;
          }
        }
        const tNorm = Math.sqrt(Math.max(1, tSq));
        let score = dot / (sampleNorm * tNorm);
        const expectedW = tmpl.activeWidth * dpiScale;
        const widthDiff = Math.abs(bw - expectedW) / Math.max(1, expectedW);
        score -= widthDiff * 0.22;
        if (score > bestScore) {
          bestScore = score;
          bestCh = tmpl.ch;
        }
      }

      lineStr += bestCh;
    }

    const trimmed = lineStr.trim();
    if (trimmed.length > 0) {
      lines.push(trimmed);
    }
  }

  return lines;
}

export interface GoldenTooltipSpec {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly dpiScale: number;
  readonly tooltipX?: number;
  readonly tooltipY?: number;
  readonly title: string;
  readonly reqLevel: number;
  readonly stars: number;
  readonly statLines: readonly string[];
  readonly potentialTier: PotentialTier | 'none';
  readonly potentialLines: readonly string[];
  readonly equipSkills?: readonly QuanahEquipSkillId[];
  readonly jewelSockets?: readonly (JewelColor | 'locked')[];
  readonly expiryText?: string;
}

function drawGoldStar(frame: RgbaFrame, cx: number, cy: number, scale: number): void {
  const half = Math.max(2, Math.round(3 * scale));
  const gold: readonly [number, number, number] = [245, 200, 56];
  for (let dy = -half; dy <= half; dy++) {
    for (let dx = -half; dx <= half; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= half + 1) {
        setPixel(frame, cx + dx, cy + dy, gold);
      }
    }
  }
}

function drawJewelSocketTile(
  frame: RgbaFrame,
  rect: Rect,
  color: JewelColor | 'locked',
): void {
  fillRect(frame, rect, [32, 36, 46]);
  const ix = rect.x + 2;
  const iy = rect.y + 2;
  const iw = Math.max(4, rect.width - 4);
  const ih = Math.max(4, rect.height - 4);

  if (color === 'locked') {
    fillRect(frame, { x: ix, y: iy, width: iw, height: ih }, [22, 25, 32]);
    // Dark locked padlock center bar
    fillRect(
      frame,
      {
        x: ix + Math.floor(iw * 0.35),
        y: iy + Math.floor(ih * 0.45),
        width: Math.max(2, Math.floor(iw * 0.3)),
        height: Math.max(2, Math.floor(ih * 0.35)),
      },
      [95, 100, 110],
    );
    return;
  }

  if (color === 'prismatic') {
    const t3 = Math.max(1, Math.floor(iw / 3));
    fillRect(frame, { x: ix, y: iy, width: t3, height: ih }, [230, 55, 65]);
    fillRect(frame, { x: ix + t3, y: iy, width: t3, height: ih }, [60, 215, 110]);
    fillRect(
      frame,
      { x: ix + 2 * t3, y: iy, width: Math.max(1, iw - 2 * t3), height: ih },
      [60, 145, 240],
    );
    return;
  }

  const rgbMap: Record<Exclude<JewelColor, 'prismatic'>, readonly [number, number, number]> = {
    red: [228, 54, 58],
    green: [58, 212, 104],
    blue: [54, 138, 238],
    purple: [182, 72, 228],
    gray: [195, 202, 212],
  };
  fillRect(frame, { x: ix, y: iy, width: iw, height: ih }, rgbMap[color]);
}

export function generateGoldenTooltipFrame(spec: GoldenTooltipSpec): RgbaFrame {
  const w = spec.frameWidth;
  const h = spec.frameHeight;
  const k = spec.dpiScale;
  const data = new Uint8ClampedArray(w * h * 4);

  // Fill neutral brighter game backdrop (so tooltip rect stands out clearly)
  for (let i = 0; i < w * h; i++) {
    const off = i * 4;
    data[off] = 92;
    data[off + 1] = 98;
    data[off + 2] = 112;
    data[off + 3] = 255;
  }
  const frame: RgbaFrame = { width: w, height: h, data };

  const tw = Math.round(310 * k);
  const th = Math.round(455 * k);
  const tx = spec.tooltipX ?? Math.round((w - tw) / 2);
  const ty = spec.tooltipY ?? Math.round((h - th) / 2);

  // Outer frame highlight + dark translucent tooltip body
  fillRect(frame, { x: tx - 2, y: ty - 2, width: tw + 4, height: th + 4 }, [180, 190, 205]);
  fillRect(frame, { x: tx, y: ty, width: tw, height: th }, [18, 22, 32]);

  // 1. Stars header (up to 15 on row 1, 16..30 on row 2)
  const starsRow1 = Math.min(15, spec.stars);
  const starsRow2 = Math.max(0, spec.stars - 15);
  const starStep = Math.round(14 * k);
  const r1Start = tx + Math.round((tw - starsRow1 * starStep) / 2) + Math.round(6 * k);
  for (let i = 0; i < starsRow1; i++) {
    drawGoldStar(frame, r1Start + i * starStep, ty + Math.round(16 * k), k);
  }
  if (starsRow2 > 0) {
    const r2Start = tx + Math.round((tw - starsRow2 * starStep) / 2) + Math.round(6 * k);
    for (let i = 0; i < starsRow2; i++) {
      drawGoldStar(frame, r2Start + i * starStep, ty + Math.round(32 * k), k);
    }
  }

  // 2. Title & Level
  const padL = tx + Math.round(14 * k);
  drawBitmapText(frame, spec.title, padL, ty + Math.round(52 * k), [245, 248, 255], k * 1.15);
  drawBitmapText(
    frame,
    `Req Lev : ${spec.reqLevel}`,
    padL,
    ty + Math.round(74 * k),
    [220, 226, 236],
    k,
  );

  // 3. Stat lines (rendered white/cyan semantic colors)
  let curY = ty + Math.round(104 * k);
  const lineStep = Math.round(16 * k);
  for (const sLine of spec.statLines) {
    drawBitmapText(frame, sLine, padL, curY, [235, 240, 250], k);
    curY += lineStep;
  }

  // 4. Potential section
  if (spec.potentialTier !== 'none') {
    const potColorMap: Record<PotentialTier, readonly [number, number, number]> = {
      legendary: [56, 224, 118],
      unique: [242, 198, 54],
      epic: [188, 92, 238],
      rare: [82, 168, 245],
    };
    const pCol = potColorMap[spec.potentialTier];
    const potY = ty + Math.round(238 * k);
    fillRect(
      frame,
      {
        x: padL,
        y: potY,
        width: Math.round(16 * k),
        height: Math.round(14 * k),
      },
      pCol,
    );
    const tierTitle =
      spec.potentialTier.charAt(0).toUpperCase() + spec.potentialTier.slice(1);
    drawBitmapText(
      frame,
      `[${tierTitle} Potential]`,
      padL + Math.round(22 * k),
      potY + Math.round(2 * k),
      pCol,
      k,
    );

    let pLineY = potY + Math.round(20 * k);
    for (const pLine of spec.potentialLines) {
      drawBitmapText(frame, pLine, padL, pLineY, [235, 240, 248], k);
      pLineY += lineStep;
    }
  }

  // 5. Purple Quanah Equipment Skills + Jewel sockets
  if (spec.equipSkills && spec.equipSkills.length > 0) {
    let skY = ty + Math.round(320 * k);
    for (const skId of spec.equipSkills) {
      const skName = QUANAH_EQUIP_SKILLS[skId].name;
      drawBitmapText(frame, skName, padL, skY, [196, 132, 252], k);
      skY += lineStep;
    }
  }

  if (spec.jewelSockets && spec.jewelSockets.length > 0) {
    const tileY = ty + Math.round(380 * k);
    const tileSize = Math.round(26 * k);
    for (let i = 0; i < spec.jewelSockets.length; i++) {
      drawJewelSocketTile(
        frame,
        {
          x: padL + i * Math.round(36 * k),
          y: tileY,
          width: tileSize,
          height: tileSize,
        },
        spec.jewelSockets[i]!,
      );
    }
  }

  // 6. Expiry warning banner (red text at footer)
  if (spec.expiryText) {
    drawBitmapText(
      frame,
      spec.expiryText,
      padL,
      ty + Math.round(424 * k),
      [238, 72, 68],
      k,
    );
  }

  return frame;
}

export interface GoldenStatWindowSpec {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly dpiScale: number;
  readonly className: string;
  readonly level: number;
  readonly combatPower: number;
  readonly str: number;
  readonly dex: number;
  readonly attack: number;
  readonly damagePct: number;
  readonly bossDamagePct: number;
  readonly iedPct: number;
  readonly critRatePct: number;
  readonly critDamagePct: number;
}

export function generateGoldenStatWindowFrame(
  spec: GoldenStatWindowSpec,
): RgbaFrame {
  const w = spec.frameWidth;
  const h = spec.frameHeight;
  const k = spec.dpiScale;
  const data = new Uint8ClampedArray(w * h * 4);

  for (let i = 0; i < w * h; i++) {
    const off = i * 4;
    data[off] = 92;
    data[off + 1] = 98;
    data[off + 2] = 112;
    data[off + 3] = 255;
  }
  const frame: RgbaFrame = { width: w, height: h, data };

  const sw = Math.round(430 * k);
  const sh = Math.round(340 * k);
  const sx = Math.round((w - sw) / 2);
  const sy = Math.round((h - sh) / 2);

  fillRect(frame, { x: sx - 2, y: sy - 2, width: sw + 4, height: sh + 4 }, [180, 190, 205]);
  fillRect(frame, { x: sx, y: sy, width: sw, height: sh }, [18, 22, 32]);

  const padL = sx + Math.round(18 * k);
  const colR = sx + Math.round(225 * k);
  const step = Math.round(22 * k);

  drawBitmapText(frame, 'CHARACTER STAT', padL, sy + Math.round(16 * k), [245, 205, 86], k * 1.15);
  drawBitmapText(frame, `Class : ${spec.className}`, padL, sy + Math.round(44 * k), [235, 240, 250], k);
  drawBitmapText(frame, `Level : ${spec.level}`, colR, sy + Math.round(44 * k), [235, 240, 250], k);
  drawBitmapText(frame, `Combat Power : ${spec.combatPower}`, padL, sy + Math.round(70 * k), [245, 205, 86], k * 1.05);

  const leftRows = [
    `STR : ${spec.str}`,
    `DEX : ${spec.dex}`,
    `ATT : ${spec.attack}`,
    `Damage : ${spec.damagePct}%`,
  ];
  const rightRows = [
    `Boss Damage : ${spec.bossDamagePct}%`,
    `Ignore DEF : ${spec.iedPct}%`,
    `Critical Rate : ${spec.critRatePct}%`,
    `Critical Damage : ${spec.critDamagePct}%`,
  ];

  for (let i = 0; i < leftRows.length; i++) {
    drawBitmapText(frame, leftRows[i]!, padL, sy + Math.round(114 * k) + i * step, [235, 240, 250], k);
    drawBitmapText(frame, rightRows[i]!, colR, sy + Math.round(114 * k) + i * step, [235, 240, 250], k);
  }

  return frame;
}
