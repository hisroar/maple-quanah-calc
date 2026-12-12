import {
  ARMOR_FLAME_OPTIONS,
  WEAPON_FLAME_OPTIONS,
  getArmorFlameLineValue,
  getWeaponFlameLineValue,
  type FlameOptionDef,
  type FlameType,
} from '@maple-opt/rate-data';
import type { EnhancementRuleset } from './ruleset.ts';

export interface FlameScoreContext {
  readonly slot: 'weapon' | 'armor';
  readonly itemLevel: number;
  readonly baseWeaponAttack?: number;
  readonly isFlameAdvantaged: boolean;
  readonly flameType: FlameType;
  readonly scoreLine: (opt: FlameOptionDef, tier: number, value: number) => number;
  readonly scoreQuantizationScale?: number;
}

export interface FlameDistributionEntry {
  readonly score: number;
  readonly probability: number;
}

export interface FlameDistributionResult {
  readonly entries: readonly FlameDistributionEntry[];
  readonly totalProbability: number;
  readonly elapsedMs: number;
  readonly percentiles: {
    readonly p50: number;
    readonly p80: number;
    readonly p95: number;
    readonly p99: number;
    readonly p99_9: number;
  };
}

function nChooseK(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const r = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= r; i++) {
    res = (res * (n - r + i)) / i;
  }
  return res;
}

/**
 * Exact combinatorial subset DP over (chosenRelevantCount, quantizedScore).
 * Splits score > 0 relevant options from junk options and uses Vandermonde weights,
 * computing exact score probabilities for 19-option Bonus Stat rolls in < 5 ms.
 */
export function evaluateFlameDistribution(
  ruleset: EnhancementRuleset,
  params: FlameScoreContext,
): FlameDistributionResult {
  const startTime = performance.now();
  const scale = params.scoreQuantizationScale ?? 10;
  const config = ruleset.getFlameConfig(params.flameType, params.isFlameAdvantaged);

  const rawPool = params.slot === 'weapon' ? WEAPON_FLAME_OPTIONS : ARMOR_FLAME_OPTIONS;
  const pool = rawPool.filter((opt) => params.itemLevel >= opt.minLevel);
  const tiers = Object.keys(config.tierWeights).map(Number);

  // Per-option score distribution
  const relevantDistributions: Array<readonly { readonly qScore: number; readonly prob: number }[]> = [];

  for (const opt of pool) {
    const optMap = new Map<number, number>();
    let hasPositive = false;

    for (const tier of tiers) {
      const weight = config.tierWeights[tier]!;
      const value =
        params.slot === 'weapon'
          ? getWeaponFlameLineValue(
              opt.id,
              tier,
              params.itemLevel,
              params.baseWeaponAttack ?? 0,
              params.isFlameAdvantaged,
            )
          : getArmorFlameLineValue(opt.id, tier, params.itemLevel);
      const qScore = Math.max(0, Math.round(params.scoreLine(opt, tier, value) * scale));
      if (qScore > 0) hasPositive = true;
      optMap.set(qScore, (optMap.get(qScore) ?? 0) + weight);
    }

    if (hasPositive) {
      relevantDistributions.push(
        [...optMap.entries()].map(([qScore, prob]) => ({ qScore, prob })),
      );
    }
  }

  const N = pool.length;
  const R = relevantDistributions.length;
  const J = N - R;
  const maxLines = 4;

  // dp[r] holds Map<qScore, sum over all r-subsets of relevantDistributions of joint tier prob>
  const dp: Array<Map<number, number>> = Array.from(
    { length: Math.min(maxLines, R) + 1 },
    () => new Map<number, number>(),
  );
  dp[0]!.set(0, 1);

  for (let idx = 0; idx < R; idx++) {
    const dist = relevantDistributions[idx]!;
    const maxR = Math.min(maxLines, idx + 1);
    for (let r = maxR; r >= 1; r--) {
      const prevMap = dp[r - 1]!;
      const curMap = dp[r]!;
      for (const [prevScore, prevMass] of prevMap) {
        for (const outcome of dist) {
          const nextScore = prevScore + outcome.qScore;
          curMap.set(nextScore, (curMap.get(nextScore) ?? 0) + prevMass * outcome.prob);
        }
      }
    }
  }

  const finalScoreMap = new Map<number, number>();
  for (const [kStr, kProb] of Object.entries(config.lineCountProbs)) {
    const k = Number(kStr);
    if (kProb <= 0) continue;
    const totalSubsets = nChooseK(N, k);
    for (let r = 0; r <= Math.min(k, R); r++) {
      const junkWays = nChooseK(J, k - r);
      if (junkWays === 0) continue;
      const factor = (kProb * junkWays) / totalSubsets;
      for (const [qScore, mass] of dp[r]!) {
        finalScoreMap.set(qScore, (finalScoreMap.get(qScore) ?? 0) + mass * factor);
      }
    }
  }

  const entries: FlameDistributionEntry[] = [...finalScoreMap.entries()]
    .map(([qScore, probability]) => ({ score: qScore / scale, probability }))
    .sort((a, b) => a.score - b.score);

  let totalProbability = 0;
  let cdf = 0;
  const targets = {
    p50: 0.5,
    p80: 0.8,
    p95: 0.95,
    p99: 0.99,
    p99_9: 0.999,
  };
  const found: Record<keyof typeof targets, number | undefined> = {
    p50: undefined,
    p80: undefined,
    p95: undefined,
    p99: undefined,
    p99_9: undefined,
  };

  for (const e of entries) {
    totalProbability += e.probability;
    cdf += e.probability;
    for (const k of Object.keys(targets) as Array<keyof typeof targets>) {
      if (found[k] === undefined && cdf >= targets[k]) {
        found[k] = e.score;
      }
    }
  }

  const lastScore = entries.length > 0 ? entries[entries.length - 1]!.score : 0;
  const elapsedMs = performance.now() - startTime;

  return {
    entries,
    totalProbability,
    elapsedMs,
    percentiles: {
      p50: found.p50 ?? lastScore,
      p80: found.p80 ?? lastScore,
      p95: found.p95 ?? lastScore,
      p99: found.p99 ?? lastScore,
      p99_9: found.p99_9 ?? lastScore,
    },
  };
}

export interface FlameUpgradeResult {
  readonly hitProbability: number;
  readonly expectedRolls: number;
  readonly expectedCost: number;
  readonly distribution: FlameDistributionResult;
}

export function computeFlameUpgradeStats(
  ruleset: EnhancementRuleset,
  params: FlameScoreContext & { readonly minTargetScore: number },
): FlameUpgradeResult {
  const distribution = evaluateFlameDistribution(ruleset, params);
  const config = ruleset.getFlameConfig(params.flameType, params.isFlameAdvantaged);
  let hitProbability = 0;
  for (const entry of distribution.entries) {
    if (entry.score >= params.minTargetScore - 1e-9) {
      hitProbability += entry.probability;
    }
  }
  const expectedRolls = hitProbability > 0 ? 1 / hitProbability : Infinity;
  return {
    hitProbability,
    expectedRolls,
    expectedCost: expectedRolls * config.costPerRoll,
    distribution,
  };
}
