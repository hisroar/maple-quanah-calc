import type {
  EquipSlot,
  JewelColor,
  PotentialTier,
  QuanahEquipSkillId,
} from '@maple-opt/rate-data';
import type { StatMap } from '@maple-opt/damage-core';
import type {
  ObservedStatWindow,
  PotentialLineEntry,
} from '@maple-opt/optimizer';

export interface RgbaFrame {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray | Uint8Array;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type ConfidenceLevel = 'green' | 'amber' | 'red';

export interface ConfidenceField<T> {
  readonly value: T;
  readonly confidence: number;
  readonly level: ConfidenceLevel;
  readonly notes?: string;
}

export type RegionKind = 'equipment' | 'stat_window' | 'jewels_tab';
export type RegionStyle = 'gms_v272' | 'synthetic';

export interface DetectedTooltip {
  readonly rect: Rect;
  readonly dpiScale: number;
  readonly kind: RegionKind;
  readonly style?: RegionStyle;
  readonly auxRects?: {
    readonly cpBarRect?: Rect;
    readonly charInfoRect?: Rect;
    readonly iconBoxRect?: Rect;
  };
}

export interface JewelSocketRead {
  readonly index: number;
  readonly color: JewelColor | 'locked';
  readonly confidence: number;
}

export interface ParsedTooltipItem {
  readonly name: ConfidenceField<string>;
  readonly slot: ConfidenceField<EquipSlot | 'unknown'>;
  readonly stars: ConfidenceField<number>;
  readonly itemLevel: ConfidenceField<number>;
  readonly baseStat: StatMap;
  readonly sfStat: StatMap;
  readonly flameStat: StatMap;
  readonly flameAllStatPct?: number;
  readonly flameBossDmgPct?: number;
  readonly baseAttack: number;
  readonly sfAttack: number;
  readonly flameAttack: number;
  readonly canStarForce?: boolean;
  readonly canFlame?: boolean;
  readonly canPotential?: boolean;
  readonly potentialTier: ConfidenceField<PotentialTier | 'none'>;
  readonly potentialLines: readonly ConfidenceField<PotentialLineEntry>[];
  readonly equipSkills: readonly ConfidenceField<QuanahEquipSkillId>[];
  readonly jewelSockets: readonly JewelSocketRead[];
  readonly isTemporary: ConfidenceField<boolean>;
  readonly expiryText?: string;
  readonly expiresAtIso?: string;
  readonly checksumFailures: number;
  readonly checksumRepairs: number;
  readonly overallConfidence: number;
  readonly rawLines: readonly string[];
}

export interface ParsedStatWindow {
  readonly className?: ConfidenceField<string>;
  readonly level?: ConfidenceField<number>;
  readonly observed: ObservedStatWindow;
  readonly overallConfidence: number;
  readonly rawLines: readonly string[];
}

export interface CvFrameResult {
  readonly detectedRegions: readonly DetectedTooltip[];
  readonly tooltip?: ParsedTooltipItem;
  readonly statWindow?: ParsedStatWindow;
  readonly elapsedMs: number;
  readonly isStable?: boolean;
}

export type OcrHint =
  | 'title'
  | 'potential'
  | 'body'
  | 'stat_window'
  | 'skills'
  | 'char_info'
  | 'combat_power'
  | 'stat_main'
  | 'stat_combat';

export type OcrTextCallback = (
  rect: Rect,
  hint: OcrHint,
) => Promise<readonly string[]> | readonly string[];
