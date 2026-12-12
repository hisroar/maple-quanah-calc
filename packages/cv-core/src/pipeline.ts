import {
  DEFAULT_TEXT_MASK,
  PURPLE_TEXT_MASK,
  recognizeBitmapTextLines,
} from './bitmap-ocr.ts';
import {
  classifyJewelSockets,
  classifyPotentialTier,
  countHeaderStars,
  detectExpiryBanner,
  detectIconBoxJewelSockets,
} from './channels.ts';
import {
  parseStatWindowFromLines,
  parseTooltipFromLines,
} from './parser.ts';
import { detectTooltipRegions } from './roi.ts';
import type {
  CvFrameResult,
  DetectedTooltip,
  OcrTextCallback,
  ParsedStatWindow,
  ParsedTooltipItem,
  Rect,
  RgbaFrame,
} from './types.ts';

export interface AnalyzeFrameOptions {
  readonly ocrFallback?: OcrTextCallback;
  readonly knownDpiScale?: number;
}

function findPotentialStartY(frame: RgbaFrame, r: Rect): number {
  const { width: w, data } = frame;
  const x0 = r.x + Math.round(r.width * 0.03);
  const x1 = r.x + Math.round(r.width * 0.14);
  const yStart = r.y + Math.floor(r.height * 0.48);
  const yEnd = r.y + r.height - 6;

  // Look for bright colored L/U/E/R potential cube badge on the left edge
  for (let y = yStart; y < yEnd; y++) {
    let badgeHits = 0;
    const rowOff = y * w;
    for (let x = x0; x <= x1; x++) {
      const idx = (rowOff + x) * 4;
      const red = data[idx]!;
      const green = data[idx + 1]!;
      const blue = data[idx + 2]!;
      const isLegGreen = green >= 175 && green - red >= 40 && blue <= 120;
      const isUniqGold = red >= 190 && green >= 150 && blue <= 95 && red - blue >= 95;
      const isEpicPurp = red >= 130 && blue >= 170 && green <= 110;
      const isRareBlue = blue >= 180 && green >= 120 && red <= 100;
      if (isLegGreen || isUniqGold || isEpicPurp || isRareBlue) {
        badgeHits++;
      }
    }
    if (badgeHits >= 3) {
      return Math.max(yStart, y - 5);
    }
  }

  return r.y + Math.floor(r.height * 0.72);
}

async function analyzeStatWindowRegion(
  frame: RgbaFrame,
  region: DetectedTooltip,
  options: AnalyzeFrameOptions,
): Promise<ParsedStatWindow> {
  const r = region.rect;
  const k = options.knownDpiScale ?? region.dpiScale;

  if (region.style === 'gms_v272' && options.ocrFallback) {
    const cp = region.auxRects?.cpBarRect ?? {
      x: r.x + Math.round(r.width * 0.03),
      y: r.y + Math.floor(r.height * 0.08),
      width: Math.round(r.width * 0.94),
      height: Math.floor(r.height * 0.09),
    };
    const cpBottom = cp.y + cp.height;
    // Stay strictly inside border seams (skip outer frame, 1px dark horizontal seams, and right scrollbar)
    const innerL = cp.x + Math.max(2, Math.round(cp.width * 0.008));
    const innerR = cp.x + cp.width - Math.max(4, Math.round(cp.width * 0.038));
    const midX = Math.floor((innerL + innerR) / 2);
    const leftW = midX - innerL;
    const rightW = innerR - midX;

    const mainY = cpBottom + Math.max(4, Math.round(cp.height * 0.22));
    const mainH = Math.max(22, Math.floor(cp.width * 0.16));
    const combatY = cpBottom + Math.max(7, Math.floor(cp.width * 0.2));
    const combatH = Math.max(40, Math.floor(cp.width * 0.395));

    const batch: Array<Promise<readonly string[]> | readonly string[]> = [
      options.ocrFallback(cp, 'combat_power'),
      options.ocrFallback(
        { x: innerL, y: mainY, width: leftW, height: mainH },
        'stat_main',
      ),
      options.ocrFallback(
        { x: midX, y: mainY, width: rightW, height: mainH },
        'stat_main',
      ),
      options.ocrFallback(
        { x: innerL, y: combatY, width: leftW, height: combatH },
        'stat_combat',
      ),
      options.ocrFallback(
        { x: midX, y: combatY, width: rightW, height: combatH },
        'stat_combat',
      ),
    ];

    if (region.auxRects?.charInfoRect) {
      batch.push(
        options.ocrFallback(
          {
            x: cp.x + Math.round(cp.width * 0.042),
            y: cp.y - Math.round(cp.width * 0.512),
            width: Math.round(cp.width * 0.23),
            height: Math.max(9, Math.round(cp.width * 0.042)),
          },
          'char_info',
        ),
      );
      batch.push(
        options.ocrFallback(
          {
            x: cp.x + Math.round(cp.width * 0.42),
            y: cp.y - Math.round(cp.width * 0.525),
            width: Math.round(cp.width * 0.16),
            height: Math.max(8, Math.round(cp.width * 0.036)),
          },
          'char_info',
        ),
      );
    }

    const parts = await Promise.all(batch);
    const allLines = parts.flat();
    return parseStatWindowFromLines(allLines);
  }

  // Synthetic golden Stat Window path
  const leftRect: Rect = {
    x: r.x,
    y: r.y,
    width: Math.floor(r.width * 0.52),
    height: r.height,
  };
  const rightRect: Rect = {
    x: r.x + Math.floor(r.width * 0.48),
    y: r.y,
    width: Math.ceil(r.width * 0.52),
    height: r.height,
  };
  const fullHeaderRect: Rect = {
    x: r.x,
    y: r.y,
    width: r.width,
    height: Math.floor(r.height * 0.3),
  };

  const headerLines = recognizeBitmapTextLines(frame, fullHeaderRect, DEFAULT_TEXT_MASK, k);
  const leftLines = recognizeBitmapTextLines(
    frame,
    { ...leftRect, y: r.y + Math.floor(r.height * 0.28), height: Math.ceil(r.height * 0.72) },
    DEFAULT_TEXT_MASK,
    k,
  );
  const rightLines = recognizeBitmapTextLines(
    frame,
    { ...rightRect, y: r.y + Math.floor(r.height * 0.28), height: Math.ceil(r.height * 0.72) },
    DEFAULT_TEXT_MASK,
    k,
  );

  let allLines = [...headerLines, ...leftLines, ...rightLines];
  if (allLines.length < 3 && options.ocrFallback) {
    allLines = [...(await options.ocrFallback(r, 'stat_window'))];
  }

  return parseStatWindowFromLines(allLines);
}

function findGmsTitleBandRect(
  frame: RgbaFrame,
  r: Rect,
  starMaxY: number | undefined,
  iconBox: Rect | undefined,
  innerX: number,
  innerW: number,
): Rect {
  const { width: w, height: h, data } = frame;
  const searchTop =
    starMaxY !== undefined
      ? Math.min(h - 10, starMaxY + Math.max(3, Math.round(r.width * 0.022)))
      : r.y + Math.max(2, Math.round(r.width * 0.012));
  const padClampTop =
    starMaxY !== undefined ? Math.min(searchTop, starMaxY + 2) : r.y + 1;
  const searchBot = Math.min(
    h - 1,
    iconBox ? Math.max(searchTop + 12, iconBox.y - 2) : r.y + Math.round(r.width * 0.36),
  );
  const minTextPx = Math.max(4, Math.round(r.width * 0.025));
  const gapTol = Math.max(4, Math.round(r.width * 0.025));

  let bandTop = -1;
  let bandBot = -1;
  let blankStreak = 0;

  for (let y = searchTop; y <= searchBot; y++) {
    let titlePx = 0;
    let warmPx = 0;
    const rowOff = y * w;
    for (let x = innerX; x < Math.min(w, innerX + innerW); x++) {
      const idx = (rowOff + x) * 4;
      const red = data[idx]!;
      const green = data[idx + 1]!;
      const blue = data[idx + 2]!;
      const isWarmOrangeOrGold = red >= 160 && blue <= 100 && red - blue >= 65;
      if (isWarmOrangeOrGold) {
        warmPx++;
      } else if (Math.max(red, green, blue) >= 165) {
        titlePx++;
      }
    }

    if (titlePx >= minTextPx && warmPx <= titlePx * 0.6) {
      if (bandTop < 0) bandTop = y;
      bandBot = y;
      blankStreak = 0;
    } else if (bandTop >= 0) {
      if (warmPx >= minTextPx && titlePx < warmPx) {
        break;
      }
      blankStreak++;
      if (blankStreak > gapTol) {
        break;
      }
    }
  }

  const padY = Math.max(3, Math.round(r.width * 0.02));
  if (bandTop >= 0 && bandBot >= bandTop) {
    const y0 = Math.max(padClampTop, bandTop - padY);
    const y1 = Math.min(searchBot, bandBot + padY);
    return {
      x: innerX,
      y: y0,
      width: innerW,
      height: Math.max(12, y1 - y0 + 1),
    };
  }

  const fbTop =
    starMaxY !== undefined
      ? Math.max(searchTop, r.y + Math.round(r.width * 0.135))
      : r.y + Math.max(2, Math.round(r.width * 0.015));
  const fbH =
    starMaxY !== undefined
      ? Math.round(r.width * 0.065)
      : Math.round(r.width * 0.085);
  return {
    x: innerX,
    y: fbTop,
    width: innerW,
    height: Math.max(12, Math.min(searchBot - fbTop + 1, fbH)),
  };
}

async function analyzeTooltipRegion(
  frame: RgbaFrame,
  region: DetectedTooltip,
  options: AnalyzeFrameOptions,
): Promise<ParsedTooltipItem> {
  const r = region.rect;
  const k = options.knownDpiScale ?? region.dpiScale;

  if (region.style === 'gms_v272') {
    const padX = Math.max(2, Math.round(r.width * 0.015));
    const innerX = r.x + padX;
    const innerW = Math.max(20, r.width - padX * 2);

    const starRect: Rect = {
      x: r.x,
      y: r.y,
      width: r.width,
      height: Math.max(16, Math.round(r.width * 0.145)),
    };
    const starRes = countHeaderStars(frame, starRect, k);
    const hasHeaderStars =
      starRes.stars > 0 &&
      starRes.minStarY !== undefined &&
      starRes.minStarY <= r.y + Math.round(r.width * 0.11);

    const iconBox = region.auxRects?.iconBoxRect;
    const titleRect = findGmsTitleBandRect(
      frame,
      r,
      hasHeaderStars ? starRes.maxStarY : undefined,
      iconBox,
      innerX,
      innerW,
    );

    const slotPillRect: Rect | null = iconBox
      ? {
          x: r.x + Math.round(r.width * 0.4),
          y: iconBox.y + Math.round(iconBox.height * 0.56),
          width: Math.max(24, r.x + r.width - padX - (r.x + Math.round(r.width * 0.4))),
          height: Math.max(14, Math.round(iconBox.height * 0.5)),
        }
      : null;

    const bodyStart = iconBox
      ? iconBox.y + iconBox.height + 2
      : r.y + Math.round(r.width * 0.56);
    const potStart = Math.max(bodyStart + 20, findPotentialStartY(frame, r));
    const bodyRect: Rect = {
      x: innerX,
      y: bodyStart,
      width: innerW,
      height: Math.max(24, potStart - bodyStart),
    };
    const potRect: Rect = {
      x: innerX,
      y: potStart,
      width: innerW,
      height: Math.max(20, r.y + r.height - potStart - 2),
    };
    const footerRect: Rect = {
      x: r.x,
      y: r.y + Math.floor(r.height * 0.89),
      width: r.width,
      height: Math.floor(r.height * 0.11),
    };

    const potBadgeRect: Rect = {
      x: innerX,
      y: potStart,
      width: Math.max(24, Math.round(innerW * 0.65)),
      height: Math.min(potRect.height, Math.max(14, Math.round(r.width * 0.1))),
    };
    const potTierRes = classifyPotentialTier(frame, potBadgeRect);
    const expiryRes = detectExpiryBanner(frame, footerRect);
    const jewelSockets = iconBox
      ? detectIconBoxJewelSockets(frame, iconBox)
      : [];

    let titleLines: readonly string[] = [];
    let bodyLines: readonly string[] = [];
    let potentialLinesRaw: readonly string[] = [];
    let slotHintLines: readonly string[] = [];
    let expiryLines: readonly string[] = [];

    if (options.ocrFallback) {
      const [tLines, bLines, pLines, sLines] = await Promise.all([
        options.ocrFallback(titleRect, 'title'),
        options.ocrFallback(bodyRect, 'body'),
        options.ocrFallback(potRect, 'potential'),
        slotPillRect ? options.ocrFallback(slotPillRect, 'title') : Promise.resolve([]),
      ]);
      titleLines = tLines;
      bodyLines = bLines;
      potentialLinesRaw = pLines;
      slotHintLines = sLines;

      if (iconBox && /\[?\s*hologram\s*\]?/i.test(titleLines.join(' '))) {
        const subY = titleRect.y + titleRect.height;
        const subH = iconBox.y - subY;
        if (subH >= 10) {
          expiryLines = await options.ocrFallback(
            { x: innerX, y: subY, width: innerW, height: subH },
            'title',
          );
        }
      }
    } else {
      titleLines = recognizeBitmapTextLines(frame, titleRect, DEFAULT_TEXT_MASK, k);
      bodyLines = recognizeBitmapTextLines(frame, bodyRect, DEFAULT_TEXT_MASK, k);
      potentialLinesRaw = recognizeBitmapTextLines(frame, potRect, DEFAULT_TEXT_MASK, k);
    }

    return parseTooltipFromLines({
      titleLines,
      bodyLines,
      potentialLinesRaw,
      purpleSkillLines: [],
      slotHintLines,
      stars: starRes.stars,
      starsConfidence: starRes.confidence,
      potentialTier: potTierRes.tier,
      potentialTierConfidence: potTierRes.confidence,
      jewelSockets,
      hasExpiryBanner: expiryRes.hasExpiryWarning,
      expiryLines,
    });
  }

  // Synthetic golden Equipment Tooltip path
  const starRect: Rect = {
    x: r.x,
    y: r.y,
    width: r.width,
    height: Math.floor(r.height * 0.11),
  };
  const titleRect: Rect = {
    x: r.x,
    y: r.y + Math.floor(r.height * 0.1),
    width: r.width,
    height: Math.floor(r.height * 0.12),
  };
  const bodyRect: Rect = {
    x: r.x,
    y: r.y + Math.floor(r.height * 0.21),
    width: r.width,
    height: Math.floor(r.height * 0.31),
  };
  const potRect: Rect = {
    x: r.x,
    y: r.y + Math.floor(r.height * 0.51),
    width: r.width,
    height: Math.floor(r.height * 0.19),
  };
  const skillRect: Rect = {
    x: r.x,
    y: r.y + Math.floor(r.height * 0.69),
    width: r.width,
    height: Math.floor(r.height * 0.15),
  };
  const footerRect: Rect = {
    x: r.x,
    y: r.y + Math.floor(r.height * 0.89),
    width: r.width,
    height: Math.floor(r.height * 0.11),
  };

  const starRes = countHeaderStars(frame, starRect, k);
  const potTierRes = classifyPotentialTier(frame, potRect);
  const expiryRes = detectExpiryBanner(frame, footerRect);

  const socketY = r.y + Math.round(380 * (r.height / 455));
  const socketSize = Math.round(26 * (r.height / 455));
  const padL = r.x + Math.round(14 * (r.width / 310));
  const sockStep = Math.round(36 * (r.width / 310));
  const socketRects: readonly Rect[] = [0, 1, 2].map((i) => ({
    x: padL + i * sockStep,
    y: socketY,
    width: socketSize,
    height: socketSize,
  }));
  const jewelSockets = classifyJewelSockets(frame, socketRects);

  let titleLines = recognizeBitmapTextLines(frame, titleRect, DEFAULT_TEXT_MASK, k);
  let bodyLines = recognizeBitmapTextLines(frame, bodyRect, DEFAULT_TEXT_MASK, k);
  let potentialLinesRaw = recognizeBitmapTextLines(frame, potRect, DEFAULT_TEXT_MASK, k);
  let purpleSkillLines = recognizeBitmapTextLines(frame, skillRect, PURPLE_TEXT_MASK, k);
  const expiryLines = expiryRes.hasExpiryWarning
    ? recognizeBitmapTextLines(frame, footerRect, DEFAULT_TEXT_MASK, k)
    : [];

  if (options.ocrFallback) {
    if (titleLines.length === 0) {
      titleLines = await options.ocrFallback(titleRect, 'title');
    }
    if (bodyLines.length === 0) {
      bodyLines = await options.ocrFallback(bodyRect, 'body');
    }
    if (potTierRes.tier !== 'none' && potentialLinesRaw.length <= 1) {
      potentialLinesRaw = await options.ocrFallback(potRect, 'potential');
    }
    if (purpleSkillLines.length === 0) {
      purpleSkillLines = await options.ocrFallback(skillRect, 'skills');
    }
  }

  return parseTooltipFromLines({
    titleLines,
    bodyLines,
    potentialLinesRaw,
    purpleSkillLines,
    stars: starRes.stars,
    starsConfidence: starRes.confidence,
    potentialTier: potTierRes.tier,
    potentialTierConfidence: potTierRes.confidence,
    jewelSockets,
    hasExpiryBanner: expiryRes.hasExpiryWarning,
    expiryLines,
  });
}

export async function analyzeFrame(
  frame: RgbaFrame,
  options: AnalyzeFrameOptions = {},
): Promise<CvFrameResult> {
  const t0 = performance.now();
  const detectedRegions = detectTooltipRegions(frame);

  if (detectedRegions.length === 0) {
    return {
      detectedRegions: [],
      elapsedMs: performance.now() - t0,
    };
  }

  const equipRegion = detectedRegions.find((reg) => reg.kind === 'equipment');
  const statRegion = detectedRegions.find((reg) => reg.kind === 'stat_window');

  const [tooltip, statWindow] = await Promise.all([
    equipRegion ? analyzeTooltipRegion(frame, equipRegion, options) : undefined,
    statRegion ? analyzeStatWindowRegion(frame, statRegion, options) : undefined,
  ]);

  return {
    detectedRegions,
    tooltip,
    statWindow,
    elapsedMs: performance.now() - t0,
  };
}
