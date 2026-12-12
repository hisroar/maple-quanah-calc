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
} from './channels.ts';
import {
  parseStatWindowFromLines,
  parseTooltipFromLines,
} from './parser.ts';
import { detectTooltipRegions } from './roi.ts';
import type {
  CvFrameResult,
  OcrTextCallback,
  Rect,
  RgbaFrame,
} from './types.ts';

export interface AnalyzeFrameOptions {
  readonly ocrFallback?: OcrTextCallback;
  readonly knownDpiScale?: number;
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

  const primary = detectedRegions[0]!;
  const r = primary.rect;
  const k = options.knownDpiScale ?? primary.dpiScale;

  if (primary.kind === 'stat_window') {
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

    const statWindow = parseStatWindowFromLines(allLines);
    return {
      detectedRegions,
      statWindow,
      elapsedMs: performance.now() - t0,
    };
  }

  // Equipment tooltip decomposition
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

  const tooltip = parseTooltipFromLines({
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

  return {
    detectedRegions,
    tooltip,
    elapsedMs: performance.now() - t0,
  };
}
