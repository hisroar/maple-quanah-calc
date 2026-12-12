import {
  CUBE_CONFIGS,
  FLAME_TIER_WEIGHTS,
  NON_ADVANTAGED_LINE_COUNT_PROBS,
  STARFORCE_BASE_RATES_V271,
  getGmsBaseMesoCost,
  getModeSpec,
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

export function getHeroicPassiveFdPct(level: number): number {
  if (level >= 250) return 45;
  if (level >= 200) return 35;
  if (level >= 150) return 25;
  if (level >= 100) return 20;
  return 15;
}

export const HEROIC_FLAME_COSTS = {
  powerful: 9_500_000,
  eternal: 20_000_000,
} as const;

export const heroicRuleset: EnhancementRuleset = {
  id: 'heroic',
  label: 'GMS Heroic (Reboot)',
  currency: 'meso',
  maxStarCap: 30,
  supportsEnhancementModes: true,
  safeguardStars: [15, 16, 17],
  defaultSpareValue: 0,
  starCatchBakedIn: true,

  getStarForceStep(
    itemLevel: number,
    star: number,
    mode: EnhancementMode,
    events: StarForceEventFlags = {},
    safeguard = false,
  ): StarForceStepParams {
    const baseRow = STARFORCE_BASE_RATES_V271[star];
    if (!baseRow) {
      throw new RangeError(`Invalid star level: ${star}`);
    }

    const baseCost = getGmsBaseMesoCost(itemLevel, star);
    let costMultiplier = 1.0;
    let successRate = baseRow.bakedSuccess;
    let destroyRate = baseRow.bakedDestroy;

    if (star >= 15 && star <= 21) {
      const spec = getModeSpec(star, mode);
      costMultiplier = spec.costMultiplier;
      successRate = spec.successRate;
      destroyRate = spec.destroyRate;
    }

    // Heroic 15-17★ Safeguard when using Mode 1 adds +2*baseCost on top of discounted base
    const safeguardExtra =
      safeguard && mode === 1 && star >= 15 && star <= 17 ? 2 : 0;
    if (safeguardExtra > 0) {
      destroyRate = 0;
    }

    if (events.fiveTenFifteen && (star === 5 || star === 10 || star === 15)) {
      successRate = 1;
      destroyRate = 0;
    }

    if ((events.sunnySunday30PctLessBoom || events.shiningStarForce) && star <= 21) {
      destroyRate *= 0.7;
    }

    const eventDiscount =
      events.thirtyPctOffCost || events.shiningStarForce ? 0.3 : 0;
    const mvpDiscount =
      star < 17 ? Math.max(0, Math.min(10, events.mvpDiscountPct ?? 0)) / 100 : 0;

    // Event & MVP discounts apply additively to the 1× base cost before surcharge multipliers
    const baseDiscountFactor = Math.max(0, 1 - eventDiscount - mvpDiscount);
    const discountedBase = Math.round((baseCost * baseDiscountFactor) / 100) * 100;
    const surcharge = baseCost * (costMultiplier - 1 + safeguardExtra);
    const cost = discountedBase + surcharge;

    const stayRate = Math.max(0, 1 - successRate - destroyRate);

    return {
      cost,
      successRate,
      destroyRate,
      stayRate,
      traceStar: baseRow.traceStar,
    };
  },

  getCubeConfig(cubeType: CubeType = 'bright'): CubeConfig {
    return CUBE_CONFIGS[cubeType];
  },

  getFlameConfig(
    flameType: FlameType = 'eternal',
    isFlameAdvantaged: boolean,
  ): FlameRulesetConfig {
    const usePowerful = flameType === 'powerful';
    const dist = usePowerful
      ? FLAME_TIER_WEIGHTS.powerful
      : FLAME_TIER_WEIGHTS.eternal;

    return {
      costPerRoll: usePowerful
        ? HEROIC_FLAME_COSTS.powerful
        : HEROIC_FLAME_COSTS.eternal,
      tierWeights: isFlameAdvantaged ? dist.advantaged : dist.nonAdvantaged,
      lineCountProbs: isFlameAdvantaged
        ? { 4: 1 }
        : NON_ADVANTAGED_LINE_COUNT_PROBS,
    };
  },
};
