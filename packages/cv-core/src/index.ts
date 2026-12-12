export * from './types.ts';
export {
  computeRegionL1Diff,
  StabilityGate,
  TemporalVoter,
  detectTooltipRegions,
  type StabilityGateConfig,
} from './roi.ts';
export {
  rgbToHsv,
  countHeaderStars,
  classifyPotentialTier,
  detectPotentialLineTiers,
  classifyJewelSockets,
  detectIconBoxJewelSockets,
  detectExpiryBanner,
} from './channels.ts';
export {
  fillRect,
  drawBitmapText,
  DEFAULT_TEXT_MASK,
  PURPLE_TEXT_MASK,
  recognizeBitmapTextLines,
  generateGoldenTooltipFrame,
  generateGoldenStatWindowFrame,
  type PixelMaskPredicate,
  type GoldenTooltipSpec,
  type GoldenStatWindowSpec,
} from './bitmap-ocr.ts';
export {
  toConfidenceLevel,
  makeConfidenceField,
  matchQuanahSkillName,
  parseStatLineWithChecksum,
  parsePotentialLines,
  formatCanonicalPotentialLabel,
  normalizeEquipmentName,
  parseUtcExpiryIso,
  inferEquipSlot,
  parseTooltipFromLines,
  parseStatWindowFromLines,
  type StatLineChecksumResult,
  type ParsePotentialOptions,
} from './parser.ts';
export { analyzeFrame, type AnalyzeFrameOptions } from './pipeline.ts';
