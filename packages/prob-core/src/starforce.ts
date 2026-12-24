import {
  getMaxStarForLevel,
  type EnhancementMode,
} from '@maple-opt/rate-data';
import type {
  EnhancementRuleset,
  StarForceEventFlags,
  StarForceStepParams,
} from './ruleset.ts';

export interface StarForceSolveParams {
  readonly itemLevel: number;
  readonly currentStar: number;
  readonly targetStar: number;
  readonly maxStarOverride?: number;
  readonly modesByStar?: Readonly<Record<number, EnhancementMode>>;
  readonly safeguard?: boolean;
  readonly events?: StarForceEventFlags;
}

export interface StarForceStepBreakdown {
  readonly star: number;
  readonly mode: EnhancementMode;
  readonly costPerAttempt: number;
  readonly successRate: number;
  readonly destroyRate: number;
  readonly traceStar: number;
  readonly avgCostToNext: number;
  readonly avgBoomsToNext: number;
  readonly avgAttemptsToNext: number;
}

export interface StarForceMarkovResult {
  readonly expectedCost: number;
  readonly expectedBooms: number;
  readonly expectedAttempts: number;
  readonly zeroBoomProbability: number;
  readonly effectiveTargetStar: number;
  readonly breakdown: readonly StarForceStepBreakdown[];
}

export interface StarForceOptimizeParams {
  readonly itemLevel: number;
  readonly currentStar: number;
  readonly targetStar: number;
  readonly spareValue: number;
  readonly maxStarOverride?: number;
  readonly events?: StarForceEventFlags;
}

export interface StarForceOptimizeResult extends StarForceMarkovResult {
  readonly policy: Readonly<Record<number, EnhancementMode>>;
  readonly totalGeneralizedCost: number;
}

export interface StarForceParetoPoint {
  readonly policy: Readonly<Record<number, EnhancementMode>>;
  readonly expectedCost: number;
  readonly expectedBooms: number;
  readonly expectedAttempts: number;
  readonly zeroBoomProbability: number;
  readonly minSpareValue: number;
  readonly maxSpareValue: number;
}

export interface StarForceMonteCarloOptions {
  readonly trials?: number;
  readonly seed?: number;
}

export interface StarForceMonteCarloResult {
  readonly trials: number;
  readonly seed: number;
  readonly meanCost: number;
  readonly p50Cost: number;
  readonly p75Cost: number;
  readonly p90Cost: number;
  readonly p99Cost: number;
  readonly meanBooms: number;
  readonly meanAttempts: number;
  readonly zeroBoomProbability: number;
}

function solveLinearSystem(
  steps: readonly StarForceStepParams[],
  rhsExtractor: (step: StarForceStepParams) => number,
): Float64Array {
  const n = steps.length;
  const aug = Array.from({ length: n }, () => new Float64Array(n + 1));

  for (let s = 0; s < n; s++) {
    const sp = steps[s]!;
    const outRate = sp.successRate + sp.destroyRate;
    if (outRate <= 0) {
      throw new Error(`Degenerate StarForce state at star ${s}: outRate=${outRate}`);
    }
    aug[s]![s] += outRate;
    if (s + 1 < n) {
      aug[s]![s + 1] -= sp.successRate;
    }
    if (sp.destroyRate > 0) {
      aug[s]![sp.traceStar] -= sp.destroyRate;
    }
    aug[s]![n] = rhsExtractor(sp);
  }

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotVal = Math.abs(aug[col]![col]!);
    for (let r = col + 1; r < n; r++) {
      const candidate = Math.abs(aug[r]![col]!);
      if (candidate > pivotVal) {
        pivotVal = candidate;
        pivotRow = r;
      }
    }
    if (pivotVal === 0) {
      throw new Error(`Singular StarForce transition matrix at column ${col}`);
    }
    if (pivotRow !== col) {
      const tmp = aug[col]!;
      aug[col] = aug[pivotRow]!;
      aug[pivotRow] = tmp;
    }
    const diag = aug[col]![col]!;
    for (let r = col + 1; r < n; r++) {
      const factor = aug[r]![col]! / diag;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) {
        aug[r]![c] -= factor * aug[col]![c]!;
      }
    }
  }

  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let sum = aug[r]![n]!;
    for (let c = r + 1; c < n; c++) {
      sum -= aug[r]![c]! * x[c]!;
    }
    x[r] = sum / aug[r]![r]!;
  }
  return x;
}

function getEffectiveTargetStar(
  ruleset: EnhancementRuleset,
  itemLevel: number,
  targetStar: number,
  maxStarOverride?: number,
): number {
  const cap = getMaxStarForLevel(
    itemLevel,
    maxStarOverride !== undefined
      ? Math.min(maxStarOverride, ruleset.maxStarCap)
      : ruleset.maxStarCap,
  );
  return Math.min(targetStar, cap);
}

export function solveStarForceMarkov(
  ruleset: EnhancementRuleset,
  params: StarForceSolveParams,
): StarForceMarkovResult {
  const target = getEffectiveTargetStar(
    ruleset,
    params.itemLevel,
    params.targetStar,
    params.maxStarOverride,
  );
  if (params.currentStar >= target) {
    return {
      expectedCost: 0,
      expectedBooms: 0,
      expectedAttempts: 0,
      zeroBoomProbability: 1,
      effectiveTargetStar: target,
      breakdown: [],
    };
  }

  const steps: StarForceStepParams[] = new Array(target);
  const chosenModes: EnhancementMode[] = new Array(target);
  for (let s = 0; s < target; s++) {
    const mode: EnhancementMode = ruleset.supportsEnhancementModes
      ? (params.modesByStar?.[s] ?? 1)
      : 1;
    chosenModes[s] = mode;
    steps[s] = ruleset.getStarForceStep(
      params.itemLevel,
      s,
      mode,
      params.events,
      params.safeguard,
    );
  }

  const eCost = solveLinearSystem(steps, (sp) => sp.cost);
  const eBooms = solveLinearSystem(steps, (sp) => sp.destroyRate);
  const eAttempts = solveLinearSystem(steps, () => 1);

  let zeroBoomProb = 1;
  const breakdown: StarForceStepBreakdown[] = [];
  for (let s = params.currentStar; s < target; s++) {
    const sp = steps[s]!;
    zeroBoomProb *= sp.successRate / (sp.successRate + sp.destroyRate);
    const nextCost = s + 1 < target ? eCost[s + 1]! : 0;
    const nextBooms = s + 1 < target ? eBooms[s + 1]! : 0;
    const nextAttempts = s + 1 < target ? eAttempts[s + 1]! : 0;
    breakdown.push({
      star: s,
      mode: chosenModes[s]!,
      costPerAttempt: sp.cost,
      successRate: sp.successRate,
      destroyRate: sp.destroyRate,
      traceStar: sp.traceStar,
      avgCostToNext: eCost[s]! - nextCost,
      avgBoomsToNext: eBooms[s]! - nextBooms,
      avgAttemptsToNext: eAttempts[s]! - nextAttempts,
    });
  }

  return {
    expectedCost: eCost[params.currentStar]!,
    expectedBooms: eBooms[params.currentStar]!,
    expectedAttempts: eAttempts[params.currentStar]!,
    zeroBoomProbability: zeroBoomProb,
    effectiveTargetStar: target,
    breakdown,
  };
}

export function optimizeStarForceModes(
  ruleset: EnhancementRuleset,
  params: StarForceOptimizeParams,
): StarForceOptimizeResult {
  const target = getEffectiveTargetStar(
    ruleset,
    params.itemLevel,
    params.targetStar,
    params.maxStarOverride,
  );
  const startProtected = 15;
  const endProtected = Math.min(21, target - 1);

  if (
    !ruleset.supportsEnhancementModes ||
    params.currentStar >= target ||
    endProtected < startProtected
  ) {
    const base = solveStarForceMarkov(ruleset, {
      itemLevel: params.itemLevel,
      currentStar: params.currentStar,
      targetStar: target,
      events: params.events,
    });
    return {
      ...base,
      policy: {},
      totalGeneralizedCost: base.expectedCost + params.spareValue * base.expectedBooms,
    };
  }

  const candidateModes: readonly EnhancementMode[] = [1, 2, 3, 4];
  const policy: Record<number, EnhancementMode> = {};
  for (let s = startProtected; s <= endProtected; s++) {
    policy[s] = 1;
  }

  // Exact policy iteration over protected stars [15..min(21, target-1)]
  for (let iter = 0; iter < 20; iter++) {
    const steps: StarForceStepParams[] = new Array(target);
    for (let s = 0; s < target; s++) {
      steps[s] = ruleset.getStarForceStep(
        params.itemLevel,
        s,
        policy[s] ?? 1,
        params.events,
      );
    }
    const J = solveLinearSystem(
      steps,
      (sp) => sp.cost + params.spareValue * sp.destroyRate,
    );

    let changed = false;
    for (let s = startProtected; s <= endProtected; s++) {
      let bestMode: EnhancementMode = policy[s]!;
      let bestVal = Infinity;
      const nextJ = s + 1 < target ? J[s + 1]! : 0;

      for (const m of candidateModes) {
        const sp = ruleset.getStarForceStep(params.itemLevel, s, m, params.events);
        const traceJ = sp.destroyRate > 0 ? J[sp.traceStar]! : 0;
        const val =
          (sp.cost +
            params.spareValue * sp.destroyRate +
            sp.successRate * nextJ +
            sp.destroyRate * traceJ) /
          (sp.successRate + sp.destroyRate);
        const tol = 1e-9 * Math.max(1, Math.abs(bestVal === Infinity ? val : bestVal));
        if (val < bestVal - tol) {
          bestVal = val;
          bestMode = m;
        }
      }
      if (bestMode !== policy[s]) {
        policy[s] = bestMode;
        changed = true;
      }
    }
    if (!changed) break;
  }

  const solved = solveStarForceMarkov(ruleset, {
    itemLevel: params.itemLevel,
    currentStar: params.currentStar,
    targetStar: target,
    modesByStar: policy,
    events: params.events,
  });

  return {
    ...solved,
    policy,
    totalGeneralizedCost: solved.expectedCost + params.spareValue * solved.expectedBooms,
  };
}

function policyKey(policy: Readonly<Record<number, EnhancementMode>>): string {
  return Object.keys(policy)
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => `${k}:${policy[Number(k)]}`)
    .join(',');
}

/**
 * Computes the complete lower-convex-hull Pareto frontier of mode policies
 * parameterized by spare replacement value V in [0, Infinity).
 */
export function computeStarForcePareto(
  ruleset: EnhancementRuleset,
  params: Omit<StarForceOptimizeParams, 'spareValue'>,
): readonly StarForceParetoPoint[] {
  const seen = new Map<string, StarForceOptimizeResult>();
  const recordPolicy = (v: number): StarForceOptimizeResult => {
    const res = optimizeStarForceModes(ruleset, { ...params, spareValue: v });
    seen.set(policyKey(res.policy), res);
    return res;
  };

  const pZero = recordPolicy(0);
  const pMax = recordPolicy(Math.max(1e9, pZero.expectedCost * 1e4));

  const stack: Array<[StarForceOptimizeResult, StarForceOptimizeResult]> = [];
  if (policyKey(pZero.policy) !== policyKey(pMax.policy)) {
    stack.push([pZero, pMax]);
  }

  // Exact divide-and-conquer slope search finds every lower-hull vertex
  let guard = 0;
  while (stack.length > 0 && guard < 256) {
    guard += 1;
    const [left, right] = stack.pop()!;
    const dBooms = left.expectedBooms - right.expectedBooms;
    if (dBooms <= 1e-9) continue;
    const midSlope = (right.expectedCost - left.expectedCost) / dBooms;
    if (!Number.isFinite(midSlope) || midSlope < 0) continue;
    const mid = recordPolicy(midSlope);
    const midKey = policyKey(mid.policy);
    const chordVal = left.expectedCost + midSlope * left.expectedBooms;
    const midVal = mid.expectedCost + midSlope * mid.expectedBooms;
    const strictImprovement = midVal < chordVal - 1e-7 * Math.max(1, Math.abs(chordVal));
    if (
      strictImprovement &&
      midKey !== policyKey(left.policy) &&
      midKey !== policyKey(right.policy) &&
      mid.expectedBooms < left.expectedBooms - 1e-9 &&
      mid.expectedBooms > right.expectedBooms + 1e-9
    ) {
      stack.push([left, mid], [mid, right]);
    }
  }

  const sorted = [...seen.values()].sort(
    (a, b) => a.expectedCost - b.expectedCost || a.expectedBooms - b.expectedBooms,
  );
  // Keep strictly decreasing booms on the lower convex hull
  const hull: StarForceOptimizeResult[] = [];
  for (const pt of sorted) {
    if (hull.length > 0 && pt.expectedBooms >= hull[hull.length - 1]!.expectedBooms - 1e-9) {
      continue;
    }
    while (hull.length >= 2) {
      const a = hull[hull.length - 2]!;
      const b = hull[hull.length - 1]!;
      const s1 = (b.expectedCost - a.expectedCost) / (a.expectedBooms - b.expectedBooms);
      const s2 = (pt.expectedCost - b.expectedCost) / (b.expectedBooms - pt.expectedBooms);
      if (s2 <= s1 + 1e-9 * Math.max(1, Math.abs(s1))) {
        hull.pop();
      } else {
        break;
      }
    }
    hull.push(pt);
  }

  // Filter strictly dominated or collinear points and derive exact optimality intervals
  const result: StarForceParetoPoint[] = [];
  for (let i = 0; i < hull.length; i++) {
    const cur = hull[i]!;
    const prev = i > 0 ? hull[i - 1]! : undefined;
    const next = i + 1 < hull.length ? hull[i + 1]! : undefined;

    const minV = prev
      ? (cur.expectedCost - prev.expectedCost) / (prev.expectedBooms - cur.expectedBooms)
      : 0;
    const maxV = next
      ? (next.expectedCost - cur.expectedCost) / (cur.expectedBooms - next.expectedBooms)
      : Infinity;

    result.push({
      policy: cur.policy,
      expectedCost: cur.expectedCost,
      expectedBooms: cur.expectedBooms,
      expectedAttempts: cur.expectedAttempts,
      zeroBoomProbability: cur.zeroBoomProbability,
      minSpareValue: minV,
      maxSpareValue: maxV,
    });
  }

  return result;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulateStarForceMonteCarlo(
  ruleset: EnhancementRuleset,
  params: StarForceSolveParams,
  options: StarForceMonteCarloOptions = {},
): StarForceMonteCarloResult {
  const trials = options.trials ?? 10_000;
  const seed = options.seed ?? 0x51a9c3;
  const rng = createMulberry32(seed);
  const target = getEffectiveTargetStar(
    ruleset,
    params.itemLevel,
    params.targetStar,
    params.maxStarOverride,
  );

  if (params.currentStar >= target) {
    return {
      trials,
      seed,
      meanCost: 0,
      p50Cost: 0,
      p75Cost: 0,
      p90Cost: 0,
      p99Cost: 0,
      meanBooms: 0,
      meanAttempts: 0,
      zeroBoomProbability: 1,
    };
  }

  const steps: StarForceStepParams[] = new Array(target);
  for (let s = 0; s < target; s++) {
    const mode: EnhancementMode = ruleset.supportsEnhancementModes
      ? (params.modesByStar?.[s] ?? 1)
      : 1;
    steps[s] = ruleset.getStarForceStep(
      params.itemLevel,
      s,
      mode,
      params.events,
      params.safeguard,
    );
  }

  const costs = new Float64Array(trials);
  let totalCost = 0;
  let totalBooms = 0;
  let totalAttempts = 0;
  let zeroBoomRuns = 0;

  for (let t = 0; t < trials; t++) {
    let star = params.currentStar;
    let cost = 0;
    let booms = 0;
    let attempts = 0;

    while (star < target) {
      const sp = steps[star]!;
      cost += sp.cost;
      attempts += 1;
      const roll = rng();
      if (roll < sp.successRate) {
        star += 1;
      } else if (roll < sp.successRate + sp.destroyRate) {
        booms += 1;
        star = sp.traceStar;
      }
    }

    costs[t] = cost;
    totalCost += cost;
    totalBooms += booms;
    totalAttempts += attempts;
    if (booms === 0) zeroBoomRuns += 1;
  }

  costs.sort();
  const quantile = (q: number): number => costs[Math.min(trials - 1, Math.floor(q * trials))]!;

  return {
    trials,
    seed,
    meanCost: totalCost / trials,
    p50Cost: quantile(0.5),
    p75Cost: quantile(0.75),
    p90Cost: quantile(0.9),
    p99Cost: quantile(0.99),
    meanBooms: totalBooms / trials,
    meanAttempts: totalAttempts / trials,
    zeroBoomProbability: zeroBoomRuns / trials,
  };
}
