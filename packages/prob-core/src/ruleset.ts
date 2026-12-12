import type {
  CubeConfig,
  CubeType,
  EnhancementMode,
  FlameType,
} from '@maple-opt/rate-data';

export interface StarForceEventFlags {
  readonly sunnySunday30PctLessBoom?: boolean;
  readonly shiningStarForce?: boolean;
  readonly thirtyPctOffCost?: boolean;
  readonly mvpDiscountPct?: number;
  readonly fiveTenFifteen?: boolean;
}

export interface StarForceStepParams {
  readonly cost: number;
  readonly successRate: number;
  readonly destroyRate: number;
  readonly stayRate: number;
  readonly traceStar: number;
}

export interface FlameRulesetConfig {
  readonly costPerRoll: number;
  readonly tierWeights: Readonly<Record<number, number>>;
  readonly lineCountProbs: Readonly<Record<number, number>>;
}

export interface EnhancementRuleset {
  readonly id: string;
  readonly label: string;
  readonly currency: 'quanah_crystal' | 'mapae_fragment' | 'meso';
  readonly maxStarCap: number;
  readonly supportsEnhancementModes: boolean;
  readonly safeguardStars: readonly number[];
  readonly defaultSpareValue: number;
  readonly starCatchBakedIn: boolean;
  readonly getStarForceStep: (
    itemLevel: number,
    star: number,
    mode: EnhancementMode,
    events?: StarForceEventFlags,
    safeguard?: boolean,
  ) => StarForceStepParams;
  readonly getCubeConfig: (cubeType?: CubeType) => CubeConfig;
  readonly getFlameConfig: (
    flameType: FlameType,
    isFlameAdvantaged: boolean,
  ) => FlameRulesetConfig;
}
