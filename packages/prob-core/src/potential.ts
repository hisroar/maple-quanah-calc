import {
  DUPLICATE_LINE_CAPS,
  getPotentialLinePool,
  type CubeConfig,
  type CubeType,
  type DuplicateCapGroup,
  type EquipSlot,
  type PotentialOption,
  type PotentialPoolOptions,
  type PotentialTier,
} from '@maple-opt/rate-data';
import type { EnhancementRuleset } from './ruleset.ts';

const TIER_ORDER: readonly PotentialTier[] = ['rare', 'epic', 'unique', 'legendary'];

function prevTierOf(tier: PotentialTier): PotentialTier {
  const idx = TIER_ORDER.indexOf(tier);
  return idx > 0 ? TIER_ORDER[idx - 1]! : 'rare';
}

export interface TierUpCostOptions {
  readonly cubeType?: CubeType;
  readonly doubleMiracleTime?: boolean;
  readonly useKmsPity?: boolean;
}

export interface TierUpCostResult {
  readonly expectedRolls: number;
  readonly expectedCost: number;
}

export function computeTierUpCost(
  ruleset: EnhancementRuleset,
  fromTier: PotentialTier,
  toTier: PotentialTier,
  options: TierUpCostOptions = {},
): TierUpCostResult {
  const fromIdx = TIER_ORDER.indexOf(fromTier);
  const toIdx = TIER_ORDER.indexOf(toTier);
  if (fromIdx >= toIdx) {
    return { expectedRolls: 0, expectedCost: 0 };
  }

  const cfg = ruleset.getCubeConfig(options.cubeType);
  const dmtMult = options.doubleMiracleTime ? 2 : 1;

  let expectedRolls = 0;
  for (let i = fromIdx; i < toIdx; i++) {
    let baseP = 0;
    let pityM: number | undefined;
    if (i === 0) {
      baseP = cfg.tierUpRates.rareToEpic;
      pityM = cfg.pityThresholds?.rareToEpic;
    } else if (i === 1) {
      baseP = cfg.tierUpRates.epicToUnique;
      pityM = cfg.pityThresholds?.epicToUnique;
    } else if (i === 2) {
      baseP = cfg.tierUpRates.uniqueToLegendary;
      pityM = cfg.pityThresholds?.uniqueToLegendary;
    }

    const p = Math.min(1, baseP * dmtMult);
    if (options.useKmsPity && pityM && pityM > 0) {
      expectedRolls += (1 - Math.pow(1 - p, pityM)) / p;
    } else {
      expectedRolls += 1 / p;
    }
  }

  return {
    expectedRolls,
    expectedCost: expectedRolls * cfg.costPerRoll,
  };
}

export interface PotentialOutcome {
  readonly lines: readonly [PotentialOption, PotentialOption, PotentialOption];
  readonly probability: number;
}

function getEligibleOptions(
  pool: readonly PotentialOption[],
  counts: Readonly<Partial<Record<DuplicateCapGroup, number>>>,
): { readonly options: readonly PotentialOption[]; readonly totalWeight: number } {
  const options: PotentialOption[] = [];
  let totalWeight = 0;
  for (const opt of pool) {
    if (opt.duplicateGroup) {
      const cap = DUPLICATE_LINE_CAPS[opt.duplicateGroup];
      if ((counts[opt.duplicateGroup] ?? 0) >= cap) {
        continue;
      }
    }
    options.push(opt);
    totalWeight += opt.weight;
  }
  return { options, totalWeight };
}

/**
 * Exact sequential 3-line joint distribution at `tier` using KMS duplicate caps
 * and sequential pool renormalization after each line draw.
 */
export function enumeratePotentialDistribution(
  slot: EquipSlot,
  tier: PotentialTier,
  itemLevel: number,
  cubeConfig: CubeConfig,
  poolOptions: PotentialPoolOptions = {},
): readonly PotentialOutcome[] {
  const primePool = getPotentialLinePool(slot, tier, itemLevel, poolOptions);
  const lowerPool =
    tier === 'rare'
      ? primePool
      : getPotentialLinePool(slot, prevTierOf(tier), itemLevel, poolOptions);

  const [p1, p2, p3] = cubeConfig.primeRates;
  const lineTierChoices: readonly [
    readonly [number, readonly PotentialOption[]],
    readonly [number, readonly PotentialOption[]],
    readonly [number, readonly PotentialOption[]],
  ] = [
    [p1, primePool],
    [p2, primePool],
    [p3, primePool],
  ];

  const getTierOptions = (
    lineIdx: 0 | 1 | 2,
  ): Array<{ readonly prob: number; readonly pool: readonly PotentialOption[] }> => {
    const [pPrime, prime] = lineTierChoices[lineIdx];
    const choices: Array<{ readonly prob: number; readonly pool: readonly PotentialOption[] }> = [];
    if (pPrime > 0) choices.push({ prob: pPrime, pool: prime });
    if (pPrime < 1) choices.push({ prob: 1 - pPrime, pool: lowerPool });
    return choices;
  };

  const outcomes: PotentialOutcome[] = [];

  for (const c1 of getTierOptions(0)) {
    const e1 = getEligibleOptions(c1.pool, {});
    for (const o1 of e1.options) {
      const w1Prob = c1.prob * (o1.weight / e1.totalWeight);
      const counts1: Partial<Record<DuplicateCapGroup, number>> = {};
      if (o1.duplicateGroup) {
        counts1[o1.duplicateGroup] = 1;
      }

      for (const c2 of getTierOptions(1)) {
        const e2 = getEligibleOptions(c2.pool, counts1);
        for (const o2 of e2.options) {
          const w2Prob = w1Prob * c2.prob * (o2.weight / e2.totalWeight);
          const counts2: Partial<Record<DuplicateCapGroup, number>> = { ...counts1 };
          if (o2.duplicateGroup) {
            counts2[o2.duplicateGroup] = (counts2[o2.duplicateGroup] ?? 0) + 1;
          }

          for (const c3 of getTierOptions(2)) {
            const e3 = getEligibleOptions(c3.pool, counts2);
            for (const o3 of e3.options) {
              const prob = w2Prob * c3.prob * (o3.weight / e3.totalWeight);
              outcomes.push({ lines: [o1, o2, o3], probability: prob });
            }
          }
        }
      }
    }
  }

  return outcomes;
}

export function computePotentialEventProb(
  slot: EquipSlot,
  tier: PotentialTier,
  itemLevel: number,
  cubeConfig: CubeConfig,
  predicate: (lines: readonly [PotentialOption, PotentialOption, PotentialOption]) => boolean,
  poolOptions: PotentialPoolOptions = {},
): { readonly hitProbability: number; readonly expectedRolls: number; readonly totalProbability: number } {
  const dist = enumeratePotentialDistribution(slot, tier, itemLevel, cubeConfig, poolOptions);
  let totalProbability = 0;
  let hitProbability = 0;
  for (const outcome of dist) {
    totalProbability += outcome.probability;
    if (predicate(outcome.lines)) {
      hitProbability += outcome.probability;
    }
  }
  return {
    hitProbability,
    expectedRolls: hitProbability > 0 ? 1 / hitProbability : Infinity,
    totalProbability,
  };
}

export interface PotentialParetoParams {
  readonly slot: EquipSlot;
  readonly tier: PotentialTier;
  readonly itemLevel: number;
  readonly currentFdPct?: number;
  readonly cubeType?: CubeType;
  readonly poolOptions?: PotentialPoolOptions;
  readonly evaluateTripleFdPct: (
    lines: readonly [PotentialOption, PotentialOption, PotentialOption],
  ) => number;
}

export interface PotentialParetoPoint {
  readonly fdGainPct: number;
  readonly hitProbability: number;
  readonly expectedRolls: number;
  readonly expectedCost: number;
  readonly exampleLines: readonly [string, string, string];
}

export function computePotentialUpgradePareto(
  ruleset: EnhancementRuleset,
  params: PotentialParetoParams,
): readonly PotentialParetoPoint[] {
  const cfg = ruleset.getCubeConfig(params.cubeType);
  const currentFd = params.currentFdPct ?? 0;
  const dist = enumeratePotentialDistribution(
    params.slot,
    params.tier,
    params.itemLevel,
    cfg,
    params.poolOptions,
  );

  // Quantize to 0.001% FD to group equivalent line permutations cleanly
  const buckets = new Map<
    number,
    { prob: number; example: readonly [string, string, string] }
  >();

  for (const outcome of dist) {
    const gain = params.evaluateTripleFdPct(outcome.lines) - currentFd;
    if (gain <= 0) continue;
    const key = Math.round(gain * 1000);
    const prev = buckets.get(key);
    if (prev) {
      prev.prob += outcome.probability;
    } else {
      buckets.set(key, {
        prob: outcome.probability,
        example: [
          outcome.lines[0].label,
          outcome.lines[1].label,
          outcome.lines[2].label,
        ],
      });
    }
  }

  const sortedDesc = [...buckets.entries()].sort((a, b) => b[0] - a[0]);
  const cumulativePoints: PotentialParetoPoint[] = [];
  let cumProb = 0;

  for (const [key, entry] of sortedDesc) {
    cumProb += entry.prob;
    const rolls = 1 / cumProb;
    cumulativePoints.push({
      fdGainPct: key / 1000,
      hitProbability: cumProb,
      expectedRolls: rolls,
      expectedCost: rolls * cfg.costPerRoll,
      exampleLines: entry.example,
    });
  }

  // Ascending cost & strictly improving FD gain frontier
  cumulativePoints.reverse();
  const frontier: PotentialParetoPoint[] = [];
  let maxFd = -Infinity;
  for (const pt of cumulativePoints) {
    if (pt.fdGainPct > maxFd + 1e-6) {
      frontier.push(pt);
      maxFd = pt.fdGainPct;
    }
  }
  return frontier;
}
