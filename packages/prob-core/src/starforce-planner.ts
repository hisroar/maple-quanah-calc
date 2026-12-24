import {
  getMaxStarForLevel,
  type EnhancementMode,
} from '@maple-opt/rate-data';
import type {
  EnhancementRuleset,
  StarForceEventFlags,
  StarForceStepParams,
} from './ruleset.ts';
import {
  computeStarForcePareto,
  optimizeStarForceModes,
  solveStarForceMarkov,
  type StarForceMarkovResult,
} from './starforce.ts';

export type SpareCount = number | 'infinite';

export interface StarForceBoomDistribution {
  /** survivalBySpares[k] = exact P(booms <= k) when enhancing from currentStar to targetStar. */
  readonly survivalBySpares: readonly number[];
  /** Minimum spares k such that P(booms <= k) >= 0.90 (or null if > maxSparesChecked). */
  readonly p90SparesNeeded: number | null;
  /** Minimum spares k such that P(booms <= k) >= 0.95 (or null if > maxSparesChecked). */
  readonly p95SparesNeeded: number | null;
}

export interface StarForcePlanParams {
  readonly itemLevel: number;
  readonly currentStar: number;
  readonly targetStar: number;
  readonly maxStarOverride?: number;
  readonly events?: StarForceEventFlags;
}

export interface SpareAwarePlanParams extends StarForcePlanParams {
  readonly ownedSpares: SpareCount;
  /** Target survival probability, e.g. 0.90 for P90 or 0.95 for P95. */
  readonly confidence: number;
  /**
   * When true (default), 0 owned spares snaps directly to full Mode 4 safeguard
   * on all protected stars (15-21★) to avoid bricking the last copy for tiny savings.
   */
  readonly snapZeroSparesToFullSafeguard?: boolean;
}

export interface StarForcePlanResult extends StarForceMarkovResult {
  readonly policy: Readonly<Record<number, EnhancementMode>>;
  /** Exact P(booms <= ownedSpares) under this policy (1 when ownedSpares === 'infinite'). */
  readonly survivalProbability: number;
  /** Minimum spares needed for 90% survival under this policy. */
  readonly p90SparesNeeded: number | null;
  /** Minimum spares needed for 95% survival under this policy. */
  readonly p95SparesNeeded: number | null;
  /** Whether the confidence constraint was satisfied (false only if even full Mode 4 cannot hit target, e.g. >22★). */
  readonly constraintMet: boolean;
  /** True when 0 spares snapped directly to Full Mode 4 Safeguard. */
  readonly snappedToFullSafeguard?: boolean;
}

const DEFAULT_MAX_SPARES_CHECK = 40;
const SPARE_PLAN_CACHE = new Map<string, StarForcePlanResult>();
const SANITY_PLAN_CACHE = new Map<string, StarForcePlanResult>();
const MAX_CACHE_ENTRIES = 2000;

function getEffectiveTarget(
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

function eventsCacheKey(events?: StarForceEventFlags): string {
  if (!events) return '0';
  return [
    events.shiningStarForce ? 1 : 0,
    events.thirtyPctOffCost ? 1 : 0,
    events.sunnySunday30PctLessBoom ? 1 : 0,
    events.fiveTenFifteen ? 1 : 0,
    events.mvpDiscountPct ?? 0,
  ].join(',');
}

function trimCache<V>(cache: Map<string, V>): void {
  if (cache.size > MAX_CACHE_ENTRIES) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
}

/**
 * Computes the exact probability distribution of boom counts from currentStar to targetStar
 * using the exact absorbing-chain survival recurrence:
 *   S(s, 0) = q_s * S(s + 1, 0)
 *   S(s, b) = q_s * S(s + 1, b) + (1 - q_s) * S(trace(s), b - 1)
 * where q_s = p_succ / (p_succ + p_boom).
 */
export function computeStarForceBoomSurvival(
  ruleset: EnhancementRuleset,
  params: StarForcePlanParams & {
    readonly modesByStar?: Readonly<Record<number, EnhancementMode>>;
    readonly safeguard?: boolean;
    readonly maxSpares?: number;
  },
): StarForceBoomDistribution {
  const target = getEffectiveTarget(
    ruleset,
    params.itemLevel,
    params.targetStar,
    params.maxStarOverride,
  );
  const maxK = Math.max(0, Math.floor(params.maxSpares ?? DEFAULT_MAX_SPARES_CHECK));

  if (params.currentStar >= target) {
    return {
      survivalBySpares: Array.from({ length: maxK + 1 }, () => 1),
      p90SparesNeeded: 0,
      p95SparesNeeded: 0,
    };
  }

  const q = new Float64Array(target);
  const trace = new Int32Array(target);
  for (let s = 0; s < target; s++) {
    const mode: EnhancementMode = ruleset.supportsEnhancementModes
      ? (params.modesByStar?.[s] ?? 1)
      : 1;
    const sp = ruleset.getStarForceStep(
      params.itemLevel,
      s,
      mode,
      params.events,
      params.safeguard,
    );
    const out = sp.successRate + sp.destroyRate;
    q[s] = out > 0 ? sp.successRate / out : 1;
    trace[s] = sp.traceStar;
  }

  let prev = new Float64Array(target + 1);
  let curr = new Float64Array(target + 1);
  prev[target] = 1;
  for (let s = target - 1; s >= 0; s--) {
    prev[s] = q[s]! * prev[s + 1]!;
  }

  const survival: number[] = new Array(maxK + 1);
  survival[0] = prev[params.currentStar]!;

  for (let b = 1; b <= maxK; b++) {
    curr[target] = 1;
    for (let s = target - 1; s >= 0; s--) {
      curr[s] = q[s]! * curr[s + 1]! + (1 - q[s]!) * prev[trace[s]!]!;
    }
    survival[b] = curr[params.currentStar]!;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  let p90SparesNeeded: number | null = null;
  let p95SparesNeeded: number | null = null;
  for (let k = 0; k <= maxK; k++) {
    if (p90SparesNeeded === null && survival[k]! >= 0.9 - 1e-12) {
      p90SparesNeeded = k;
    }
    if (p95SparesNeeded === null && survival[k]! >= 0.95 - 1e-12) {
      p95SparesNeeded = k;
      break;
    }
  }

  return {
    survivalBySpares: survival,
    p90SparesNeeded,
    p95SparesNeeded,
  };
}

/**
 * Returns the exact survival probability P(booms <= ownedSpares) for a given policy.
 */
export function evaluatePolicySurvival(
  ruleset: EnhancementRuleset,
  params: StarForcePlanParams & {
    readonly modesByStar?: Readonly<Record<number, EnhancementMode>>;
    readonly safeguard?: boolean;
    readonly ownedSpares: SpareCount;
  },
): {
  readonly survivalProbability: number;
  readonly p90SparesNeeded: number | null;
  readonly p95SparesNeeded: number | null;
} {
  const finiteSpares =
    params.ownedSpares === 'infinite' || !Number.isFinite(params.ownedSpares)
      ? null
      : Math.max(0, Math.floor(params.ownedSpares));
  const maxSpares = Math.max(DEFAULT_MAX_SPARES_CHECK, finiteSpares ?? 0);
  const dist = computeStarForceBoomSurvival(ruleset, {
    ...params,
    maxSpares,
  });
  return {
    survivalProbability:
      finiteSpares === null ? 1 : (dist.survivalBySpares[finiteSpares] ?? 1),
    p90SparesNeeded: dist.p90SparesNeeded,
    p95SparesNeeded: dist.p95SparesNeeded,
  };
}

/**
 * Builds a clean policy object, normalizing unreachable protected stars to Mode 1
 * so displayed plans never include irrelevant modes on stars the item cannot visit.
 */
function normalizeReachablePolicy(
  ruleset: EnhancementRuleset,
  itemLevel: number,
  currentStar: number,
  target: number,
  rawPolicy: Readonly<Record<number, EnhancementMode>>,
  events?: StarForceEventFlags,
): Readonly<Record<number, EnhancementMode>> {
  const startProtected = 15;
  const endProtected = Math.min(21, target - 1);
  if (endProtected < startProtected) return {};

  // BFS backwards from reachable states starting at currentStar
  const reachable = new Uint8Array(target + 1);
  const queue: number[] = [currentStar];
  reachable[currentStar] = 1;
  let head = 0;
  while (head < queue.length) {
    const s = queue[head++]!;
    if (s >= target) continue;
    const mode = s >= startProtected && s <= endProtected ? (rawPolicy[s] ?? 1) : 1;
    const sp = ruleset.getStarForceStep(itemLevel, s, mode, events);
    if (sp.successRate > 0 && !reachable[s + 1]) {
      reachable[s + 1] = 1;
      queue.push(s + 1);
    }
    if (sp.destroyRate > 0 && !reachable[sp.traceStar]) {
      reachable[sp.traceStar] = 1;
      queue.push(sp.traceStar);
    }
  }

  const out: Record<number, EnhancementMode> = {};
  for (let s = startProtected; s <= endProtected; s++) {
    if (reachable[s]) {
      out[s] = rawPolicy[s] ?? 1;
    }
  }
  return out;
}

/**
 * Finds the exact minimum-expected-cost static Enhancement Mode policy (15..21★)
 * such that P(booms <= ownedSpares) >= confidence when enhancing from currentStar to targetStar.
 *
 * Uses an O(target) closed-form expected-cost recurrence and exact boom-survival DP over
 * all 4^k protected-star mode assignments (at most 4^7 = 16,384) — deterministic and fast.
 */
export function solveSpareAwareStarForcePlan(
  ruleset: EnhancementRuleset,
  params: SpareAwarePlanParams,
): StarForcePlanResult {
  const target = getEffectiveTarget(
    ruleset,
    params.itemLevel,
    params.targetStar,
    params.maxStarOverride,
  );
  const snapZero = params.snapZeroSparesToFullSafeguard ?? true;
  const isInfinite =
    params.ownedSpares === 'infinite' || !Number.isFinite(params.ownedSpares);
  const kSpares = isInfinite ? Infinity : Math.max(0, Math.floor(params.ownedSpares as number));
  const confidence = Math.max(0, Math.min(1, params.confidence));

  const cacheKey = [
    ruleset.id,
    params.itemLevel,
    params.currentStar,
    target,
    isInfinite ? 'inf' : kSpares,
    confidence.toFixed(4),
    snapZero ? 1 : 0,
    eventsCacheKey(params.events),
  ].join('|');

  const cached = SPARE_PLAN_CACHE.get(cacheKey);
  if (cached) return cached;

  const startProtected = 15;
  const endProtected = Math.min(21, target - 1);

  const finalize = (
    rawPolicy: Readonly<Record<number, EnhancementMode>>,
    constraintMet: boolean,
    snappedToFullSafeguard = false,
  ): StarForcePlanResult => {
    const policy = normalizeReachablePolicy(
      ruleset,
      params.itemLevel,
      params.currentStar,
      target,
      rawPolicy,
      params.events,
    );
    const solved = solveStarForceMarkov(ruleset, {
      itemLevel: params.itemLevel,
      currentStar: params.currentStar,
      targetStar: target,
      modesByStar: policy,
      events: params.events,
    });
    const surv = evaluatePolicySurvival(ruleset, {
      itemLevel: params.itemLevel,
      currentStar: params.currentStar,
      targetStar: target,
      modesByStar: policy,
      events: params.events,
      ownedSpares: params.ownedSpares,
    });
    const result: StarForcePlanResult = {
      ...solved,
      policy,
      survivalProbability: surv.survivalProbability,
      p90SparesNeeded: surv.p90SparesNeeded,
      p95SparesNeeded: surv.p95SparesNeeded,
      constraintMet,
      snappedToFullSafeguard,
    };
    trimCache(SPARE_PLAN_CACHE);
    SPARE_PLAN_CACHE.set(cacheKey, result);
    return result;
  };

  if (
    !ruleset.supportsEnhancementModes ||
    params.currentStar >= target ||
    endProtected < startProtected
  ) {
    return finalize({}, true);
  }

  // Infinite spares -> minimum expected material cost (spareValue = 0)
  if (isInfinite) {
    const opt = optimizeStarForceModes(ruleset, {
      itemLevel: params.itemLevel,
      currentStar: params.currentStar,
      targetStar: target,
      spareValue: 0,
      events: params.events,
    });
    return finalize(opt.policy, true);
  }

  // 0 spares -> snap directly to Full Mode 4 Safeguard when enabled
  if (kSpares === 0 && snapZero) {
    const fullM4: Record<number, EnhancementMode> = {};
    for (let s = startProtected; s <= endProtected; s++) {
      fullM4[s] = 4;
    }
    const survCheck = evaluatePolicySurvival(ruleset, {
      itemLevel: params.itemLevel,
      currentStar: params.currentStar,
      targetStar: target,
      modesByStar: fullM4,
      events: params.events,
      ownedSpares: 0,
    });
    return finalize(fullM4, survCheck.survivalProbability >= confidence - 1e-12, true);
  }

  // Precompute step parameters for all stars [0..target-1] and all 4 modes at protected stars
  const baseSteps: StarForceStepParams[] = new Array(target);
  const baseD = new Float64Array(target);
  const baseQ = new Float64Array(target);
  const traceArr = new Int32Array(target);
  for (let s = 0; s < target; s++) {
    const sp = ruleset.getStarForceStep(params.itemLevel, s, 1, params.events);
    baseSteps[s] = sp;
    const out = sp.successRate + sp.destroyRate;
    baseD[s] = out > 0 ? sp.cost / out : 0;
    baseQ[s] = out > 0 ? sp.successRate / out : 1;
    traceArr[s] = sp.traceStar;
  }

  const numProtected = endProtected - startProtected + 1;
  const protD = new Float64Array(numProtected * 4);
  const protQ = new Float64Array(numProtected * 4);
  for (let i = 0; i < numProtected; i++) {
    const s = startProtected + i;
    for (let m = 0; m < 4; m++) {
      const sp = ruleset.getStarForceStep(
        params.itemLevel,
        s,
        (m + 1) as EnhancementMode,
        params.events,
      );
      const out = sp.successRate + sp.destroyRate;
      protD[i * 4 + m] = out > 0 ? sp.cost / out : 0;
      protQ[i * 4 + m] = out > 0 ? sp.successRate / out : 1;
    }
  }

  // Precompute fixed cost prefix for stars 0..14 (zero boom chance)
  const prefixCost = new Float64Array(target + 1);
  for (let s = 0; s < Math.min(startProtected, target); s++) {
    prefixCost[s + 1] = prefixCost[s]! + baseD[s]!;
  }

  // Lowest star that survival DP needs to track (min traceStar among stars >= 15 is 12)
  const minTrackStar = Math.min(params.currentStar, 12);
  const dpLen = target + 1;

  // Working buffers reused across all 4^numProtected iterations (zero GC pressure)
  const qCur = new Float64Array(target);
  const dCur = new Float64Array(target);
  for (let s = 0; s < target; s++) {
    qCur[s] = baseQ[s]!;
    dCur[s] = baseD[s]!;
  }
  let sPrev = new Float64Array(dpLen);
  let sCurr = new Float64Array(dpLen);

  // Fast check: if Mode 1 everywhere already hits >= confidence, we can check it first
  // (still enumerate full space because in rare rulesets M2/M3 could be cheaper, though rarely)
  const totalCombos = 1 << (2 * numProtected);
  let bestFeasibleMask = -1;
  let bestFeasibleCost = Infinity;
  let bestFallbackMask = 0;
  let bestFallbackSurv = -1;
  let bestFallbackCost = Infinity;

  // Cap survival DP work if user enters huge finite spares (e.g. 500):
  // first check Mode 1 survival at kSpares (usually > 0.9999 once k >= 30)
  const effectiveK = Math.min(kSpares, 80);

  for (let mask = 0; mask < totalCombos; mask++) {
    let tmpMask = mask;
    for (let i = 0; i < numProtected; i++) {
      const mIdx = tmpMask & 3;
      tmpMask >>= 2;
      const s = startProtected + i;
      dCur[s] = protD[i * 4 + mIdx]!;
      qCur[s] = protQ[i * 4 + mIdx]!;
    }

    // Exact O(target) expected cost via step-advancement recurrence:
    // M_s = (d_s + (1 - q_s) * (prefix[s] - prefix[trace(s)])) / q_s
    for (let s = startProtected; s < target; s++) {
      const qs = qCur[s]!;
      const tr = traceArr[s]!;
      const backCost = prefixCost[s]! - prefixCost[tr]!;
      const mCost = (dCur[s]! + (1 - qs) * backCost) / qs;
      prefixCost[s + 1] = prefixCost[s]! + mCost;
    }
    const totalCost = prefixCost[target]! - prefixCost[params.currentStar]!;

    // Prune immediately if we already have a strictly cheaper feasible solution
    if (bestFeasibleMask !== -1 && totalCost >= bestFeasibleCost - 1e-9) {
      continue;
    }

    // Exact boom-survival DP for b = 0..effectiveK
    sPrev[target] = 1;
    for (let s = target - 1; s >= minTrackStar; s--) {
      sPrev[s] = qCur[s]! * sPrev[s + 1]!;
    }
    let surv = sPrev[params.currentStar]!;

    if (surv < confidence - 1e-12 && effectiveK > 0) {
      for (let b = 1; b <= effectiveK; b++) {
        sCurr[target] = 1;
        for (let s = target - 1; s >= minTrackStar; s--) {
          const qs = qCur[s]!;
          sCurr[s] = qs * sCurr[s + 1]! + (1 - qs) * sPrev[traceArr[s]!]!;
        }
        surv = sCurr[params.currentStar]!;
        const swap = sPrev;
        sPrev = sCurr;
        sCurr = swap;
        if (surv >= confidence - 1e-12) {
          break;
        }
      }
    }

    if (surv >= confidence - 1e-12) {
      if (totalCost < bestFeasibleCost - 1e-9) {
        bestFeasibleCost = totalCost;
        bestFeasibleMask = mask;
      }
    } else if (
      surv > bestFallbackSurv + 1e-12 ||
      (Math.abs(surv - bestFallbackSurv) <= 1e-12 && totalCost < bestFallbackCost - 1e-9)
    ) {
      bestFallbackSurv = surv;
      bestFallbackCost = totalCost;
      bestFallbackMask = mask;
    }
  }

  const chosenMask = bestFeasibleMask !== -1 ? bestFeasibleMask : bestFallbackMask;
  const chosenPolicy: Record<number, EnhancementMode> = {};
  let t = chosenMask;
  for (let i = 0; i < numProtected; i++) {
    chosenPolicy[startProtected + i] = ((t & 3) + 1) as EnhancementMode;
    t >>= 2;
  }

  return finalize(chosenPolicy, bestFeasibleMask !== -1, false);
}

/**
 * Single "Sanity" Star Force Mode:
 * Selects the exact Pareto knee (minimum normalized Euclidean distance to the utopia
 * point (minCost, minBooms) on the convex-hull Pareto frontier of expected cost vs expected booms).
 * Automatically adapts to Quanah QC vs Heroic Meso, item level, starting star, target star, and events.
 */
export function solveSanityStarForcePlan(
  ruleset: EnhancementRuleset,
  params: StarForcePlanParams & { readonly ownedSpares?: SpareCount },
): StarForcePlanResult {
  const target = getEffectiveTarget(
    ruleset,
    params.itemLevel,
    params.targetStar,
    params.maxStarOverride,
  );
  const ownedSpares: SpareCount = params.ownedSpares ?? 'infinite';
  const isInfinite =
    ownedSpares === 'infinite' || !Number.isFinite(ownedSpares);
  const sparesKey = isInfinite ? 'inf' : String(Math.max(0, Math.floor(ownedSpares as number)));

  const baseKey = [
    ruleset.id,
    params.itemLevel,
    params.currentStar,
    target,
    eventsCacheKey(params.events),
  ].join('|');
  const fullKey = `${baseKey}|${sparesKey}`;

  const cached = SANITY_PLAN_CACHE.get(fullKey);
  if (cached) return cached;

  const pareto = computeStarForcePareto(ruleset, {
    itemLevel: params.itemLevel,
    currentStar: params.currentStar,
    targetStar: target,
    maxStarOverride: params.maxStarOverride,
    events: params.events,
  });

  let bestPolicy: Readonly<Record<number, EnhancementMode>> = {};
  if (pareto.length === 1) {
    bestPolicy = pareto[0]!.policy;
  } else if (pareto.length > 1) {
    const minCost = pareto[0]!.expectedCost;
    const maxCost = pareto[pareto.length - 1]!.expectedCost;
    const maxBooms = pareto[0]!.expectedBooms;
    const minBooms = pareto[pareto.length - 1]!.expectedBooms;
    const costSpan = maxCost - minCost;
    const boomSpan = maxBooms - minBooms;

    let bestDist = Infinity;
    let bestPoint = pareto[0]!;
    for (const pt of pareto) {
      const nc = costSpan > 1e-9 ? (pt.expectedCost - minCost) / costSpan : 0;
      const nb = boomSpan > 1e-9 ? (pt.expectedBooms - minBooms) / boomSpan : 0;
      const dist = Math.hypot(nc, nb);
      if (dist < bestDist - 1e-12) {
        bestDist = dist;
        bestPoint = pt;
      }
    }
    bestPolicy = bestPoint.policy;
  }

  const policy = normalizeReachablePolicy(
    ruleset,
    params.itemLevel,
    params.currentStar,
    target,
    bestPolicy,
    params.events,
  );
  const solved = solveStarForceMarkov(ruleset, {
    itemLevel: params.itemLevel,
    currentStar: params.currentStar,
    targetStar: target,
    modesByStar: policy,
    events: params.events,
  });
  const surv = evaluatePolicySurvival(ruleset, {
    itemLevel: params.itemLevel,
    currentStar: params.currentStar,
    targetStar: target,
    modesByStar: policy,
    events: params.events,
    ownedSpares,
  });

  const result: StarForcePlanResult = {
    ...solved,
    policy,
    survivalProbability: surv.survivalProbability,
    p90SparesNeeded: surv.p90SparesNeeded,
    p95SparesNeeded: surv.p95SparesNeeded,
    constraintMet: true,
  };

  trimCache(SANITY_PLAN_CACHE);
  SANITY_PLAN_CACHE.set(fullKey, result);
  return result;
}
