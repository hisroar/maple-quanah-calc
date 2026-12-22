import {
  CUBE_CONFIGS,
  FLAME_TIER_WEIGHTS,
  NON_ADVANTAGED_LINE_COUNT_PROBS,
  QUANAH_ENHANCEMENT_COSTS,
  STARFORCE_BASE_RATES_V271,
  getModeSpec,
  getQuanahBaseQcCost,
  type CubeConfig,
  type CubeType,
  type EnhancementMode,
  type FlameType,
} from '@maple-opt/rate-data';
import type {
  EnhancementRuleset,
  FlameRulesetConfig,
  StarForceEventFlags,
  StarForceStepParams,
} from '@maple-opt/prob-core';

const MAPAE_FRAGMENT_COSTS: readonly number[] = [
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, // 0 -> 9
  2, 2, 2, 2, 2,                // 10 -> 14
  3, 3, 3,                      // 15 -> 17
  5, 5,                         // 18 -> 19
  8, 8, 8, 8, 8, 8, 8, 8, 8, 8, // 20 -> 29
];

export function getMapaeFragmentSfCost(star: number): number {
  if (star < 0 || star > 29) {
    throw new RangeError(`Invalid star level for Mapae enhancement: ${star}`);
  }
  return MAPAE_FRAGMENT_COSTS[star] ?? 8;
}

/**
 * Post-v.273 (Dec 16, 2026) Quanah Star Force step parameters:
 * - Sunny Sunday / Shining Star Force (30% boom reduction, 30% off cost, 5/10/15)
 *   are REMOVED from Event World: Quanah and never apply.
 * - Permanently baked-in v.271 Star Catching (1.05×) and v.269 Enhancement Modes
 *   Lv. 1–4 at 15–21★ remain active.
 */
function buildQuanahStep(
  baseCost: number,
  star: number,
  mode: EnhancementMode,
  _events: StarForceEventFlags = {},
  safeguard = false,
): StarForceStepParams {
  const baseRow = STARFORCE_BASE_RATES_V271[star];
  if (!baseRow) {
    throw new RangeError(`Invalid star level: ${star}`);
  }

  let costMultiplier = 1.0;
  let successRate = baseRow.bakedSuccess;
  let destroyRate = baseRow.bakedDestroy;

  if (star >= 15 && star <= 21) {
    const spec = getModeSpec(star, mode);
    costMultiplier = spec.costMultiplier;
    successRate = spec.successRate;
    destroyRate = spec.destroyRate;
  }

  if (safeguard && mode === 1 && star >= 15 && star <= 17) {
    costMultiplier += 2;
    destroyRate = 0;
  }

  const cost = Math.floor(baseCost * costMultiplier);
  const stayRate = Math.max(0, 1 - successRate - destroyRate);

  return {
    cost,
    successRate,
    destroyRate,
    stayRate,
    traceStar: baseRow.traceStar,
  };
}

export const quanahRuleset: EnhancementRuleset = {
  id: 'quanah',
  label: 'MapleStory Quanah Event World (Post-v.273, No SSF)',
  currency: 'quanah_crystal',
  maxStarCap: 30,
  supportsEnhancementModes: true,
  safeguardStars: [15, 16, 17, 18, 19, 20, 21],
  defaultSpareValue: 1500,
  starCatchBakedIn: true,

  getStarForceStep(
    itemLevel: number,
    star: number,
    mode: EnhancementMode,
    events: StarForceEventFlags = {},
    safeguard = false,
  ): StarForceStepParams {
    const baseCost = getQuanahBaseQcCost(itemLevel, star);
    return buildQuanahStep(baseCost, star, mode, events, safeguard);
  },

  getCubeConfig(cubeType: CubeType = 'quanah_qc'): CubeConfig {
    return CUBE_CONFIGS[cubeType];
  },

  getFlameConfig(
    _flameType: FlameType = 'quanah_qc',
    isFlameAdvantaged: boolean,
  ): FlameRulesetConfig {
    return {
      costPerRoll: QUANAH_ENHANCEMENT_COSTS.flameResetQc,
      tierWeights: isFlameAdvantaged
        ? FLAME_TIER_WEIGHTS.eternal.advantaged
        : FLAME_TIER_WEIGHTS.eternal.nonAdvantaged,
      lineCountProbs: isFlameAdvantaged
        ? { 4: 1 }
        : NON_ADVANTAGED_LINE_COUNT_PROBS,
    };
  },
};

export const mapaeBadgeRuleset: EnhancementRuleset = {
  id: 'quanah_mapae',
  label: "Inspector's Mapae (Mapae Fragments · No SSF)",
  currency: 'mapae_fragment',
  maxStarCap: 25,
  supportsEnhancementModes: true,
  safeguardStars: [15, 16, 17, 18, 19, 20, 21],
  defaultSpareValue: 10,
  starCatchBakedIn: true,

  getStarForceStep(
    _itemLevel: number,
    star: number,
    mode: EnhancementMode,
    events: StarForceEventFlags = {},
    safeguard = false,
  ): StarForceStepParams {
    const baseCost = getMapaeFragmentSfCost(star);
    return buildQuanahStep(baseCost, star, mode, events, safeguard);
  },

  getCubeConfig(cubeType: CubeType = 'quanah_qc'): CubeConfig {
    return CUBE_CONFIGS[cubeType];
  },

  getFlameConfig(
    flameType: FlameType = 'quanah_qc',
    isFlameAdvantaged: boolean,
  ): FlameRulesetConfig {
    return quanahRuleset.getFlameConfig(flameType, isFlameAdvantaged);
  },
};
