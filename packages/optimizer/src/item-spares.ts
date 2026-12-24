import {
  classifyEquipmentCapabilities,
  getCanonicalItemKey,
  getMaxStarForLevel,
  isInfiniteSparesDefaultCategory,
  resolveStarForcePresetModes,
  type EnhancementMode,
  type StarForcePresetId,
} from '@maple-opt/rate-data';
import {
  evaluatePolicySurvival,
  optimizeStarForceModes,
  solveSanityStarForcePlan,
  solveSpareAwareStarForcePlan,
  solveStarForceMarkov,
  type EnhancementRuleset,
  type SpareCount,
  type StarForceEventFlags,
  type StarForcePlanResult,
} from '@maple-opt/prob-core';
import { mapaeBadgeRuleset, quanahRuleset } from '@maple-opt/quanah-rules';
import { heroicRuleset } from '@maple-opt/heroic-rules';
import type {
  CharacterState,
  EquipmentItem,
  FarmRates,
  SharedItemConfig,
  UpgradeCurrency,
} from './types.ts';

export const DEFAULT_SF_PLAN_TARGET_STAR = 22;

export function getItemSpareKey(
  item: Pick<EquipmentItem, 'name' | 'slot'>,
): string {
  return getCanonicalItemKey(item.name, item.slot);
}

/**
 * Resolves the effective spare count for an item, reading from the character's
 * shared `itemConfigs` map first, then defaulting Libae/CRA to `'infinite'`,
 * and otherwise falling back to the highest `ownedSpares` among matching equipped copies.
 */
export function getEffectiveItemSpares(
  state: CharacterState,
  item: EquipmentItem,
): SpareCount {
  const key = getItemSpareKey(item);
  const shared = state.itemConfigs?.[key]?.spares;
  if (shared !== undefined) {
    return shared === 'infinite' || !Number.isFinite(shared)
      ? 'infinite'
      : Math.max(0, Math.floor(shared));
  }

  const cat =
    item.spareCategory ??
    classifyEquipmentCapabilities(item.name, item.slot, {
      isMapaeBadge: item.isMapaeBadge,
      isHologram: item.isHologram,
      serverMode: state.serverMode,
    }).recommendedSpareCategory;

  if (isInfiniteSparesDefaultCategory(cat)) {
    return 'infinite';
  }

  let bestFinite = Math.max(0, Math.floor(item.ownedSpares ?? 0));
  for (const eq of state.equipped) {
    if (getItemSpareKey(eq) === key) {
      const n = Math.max(0, Math.floor(eq.ownedSpares ?? 0));
      if (n > bestFinite) bestFinite = n;
    }
  }
  return bestFinite;
}

/**
 * Resolves the effective Star Force policy for an item, shared per canonical item key.
 */
export function getEffectiveItemSfPolicy(
  state: CharacterState,
  item: EquipmentItem,
  fallbackPreset?: StarForcePresetId,
): {
  readonly sfPreset: StarForcePresetId;
  readonly sfCustomModes?: Readonly<Record<number, EnhancementMode>>;
} {
  const key = getItemSpareKey(item);
  const shared = state.itemConfigs?.[key];
  const isMapae = Boolean(
    item.isMapaeBadge || (item.slot === 'badge' && /\bmapae\b/i.test(item.name)),
  );
  const defaultPreset =
    fallbackPreset ??
    (isMapae
      ? 'auto'
      : classifyEquipmentCapabilities(item.name, item.slot, {
          isMapaeBadge: item.isMapaeBadge,
          isHologram: item.isHologram,
          serverMode: state.serverMode,
        }).defaultSfPreset);

  let sfPreset = shared?.sfPreset ?? item.sfPreset;
  let sfCustomModes = shared?.sfCustomModes ?? item.sfCustomModes;

  if (!sfPreset) {
    for (const eq of state.equipped) {
      if (getItemSpareKey(eq) === key && eq.sfPreset) {
        sfPreset = eq.sfPreset;
        if (!sfCustomModes && eq.sfCustomModes) {
          sfCustomModes = eq.sfCustomModes;
        }
        break;
      }
    }
  }

  return {
    sfPreset: sfPreset ?? defaultPreset,
    sfCustomModes,
  };
}

/**
 * Updates shared spares and/or Star Force policy for all copies of an item on a character.
 */
export function updateSharedItemConfig(
  state: CharacterState,
  item: Pick<EquipmentItem, 'name' | 'slot'>,
  patch: Partial<SharedItemConfig>,
): CharacterState {
  const key = getItemSpareKey(item);
  const prev = state.itemConfigs?.[key] ?? {};
  const nextEntry: SharedItemConfig = {
    ...prev,
    ...patch,
    ...(patch.spares !== undefined
      ? {
          spares:
            patch.spares === 'infinite' || !Number.isFinite(patch.spares)
              ? 'infinite'
              : Math.max(0, Math.floor(patch.spares)),
        }
      : {}),
  };

  const nextEquipped = state.equipped.map((eq) => {
    if (getItemSpareKey(eq) !== key) return eq;
    const nextItem: EquipmentItem = {
      ...eq,
      ...(nextEntry.spares !== undefined && nextEntry.spares !== 'infinite'
        ? { ownedSpares: nextEntry.spares }
        : {}),
      ...(nextEntry.sfPreset !== undefined
        ? { sfPreset: nextEntry.sfPreset }
        : {}),
      ...(nextEntry.sfCustomModes !== undefined
        ? { sfCustomModes: nextEntry.sfCustomModes }
        : {}),
    };
    return nextItem;
  });

  return {
    ...state,
    itemConfigs: {
      ...(state.itemConfigs ?? {}),
      [key]: nextEntry,
    },
    equipped: nextEquipped,
  };
}

/**
 * Counts how many equipped entries on the character share the same canonical item key
 * (e.g. Daybreak Pendant in both Bossing and Drop presets => 2).
 */
export function countSharedItemInstances(
  state: CharacterState,
  item: Pick<EquipmentItem, 'name' | 'slot'>,
): number {
  const key = getItemSpareKey(item);
  let count = 0;
  for (const eq of state.equipped) {
    if (getItemSpareKey(eq) === key) count += 1;
  }
  return count;
}

export function formatSpareCount(spares: SpareCount): string {
  return spares === 'infinite' || !Number.isFinite(spares) ? '∞' : String(Math.max(0, Math.floor(spares)));
}

/**
 * Formats protected-star modes (15..21★) concisely, listing stars above Mode 1
 * (or 'Mode 1 (Standard)' when all stars are Mode 1).
 */
export function formatModePolicySummary(
  policy: Readonly<Record<number, EnhancementMode>>,
  fromStar = 15,
  toStar = 22,
): string {
  const start = Math.max(15, fromStar);
  const end = Math.min(21, toStar - 1);
  if (end < start) return 'Mode 1 (Standard)';

  // Include all protected stars present in policy up to end (including trace-reachable stars below fromStar)
  const parts: string[] = [];
  for (let s = 15; s <= end; s++) {
    const m = policy[s];
    if (m !== undefined && m > 1) {
      parts.push(`${s}★:M${m}`);
    }
  }
  return parts.length > 0 ? parts.join(' ') : 'Mode 1 (Standard)';
}

/**
 * Builds a compact 7-digit mode string for 15..21★ (e.g. "1141134"), using '·' for
 * stars not applicable to the plan.
 */
export function formatCompactModeCode(
  policy: Readonly<Record<number, EnhancementMode>>,
  targetStar = 22,
): string {
  const end = Math.min(21, targetStar - 1);
  if (end < 15) return '';
  let out = '';
  for (let s = 15; s <= end; s++) {
    out += policy[s] !== undefined ? String(policy[s]) : '·';
  }
  return out;
}

export interface ResolvedItemStarForcePlan {
  readonly sfPreset: StarForcePresetId;
  readonly spares: SpareCount;
  readonly currency: UpgradeCurrency;
  readonly ruleset: EnhancementRuleset;
  readonly planTargetStar: number;
  readonly itemStarCap: number;
  readonly policy: Readonly<Record<number, EnhancementMode>>;
  readonly plan: StarForcePlanResult;
  readonly compactCode: string;
  readonly summaryLabel: string;
}

function getRulesetForItem(
  state: CharacterState,
  item: EquipmentItem,
): { readonly ruleset: EnhancementRuleset; readonly isMapae: boolean } {
  const isMapae = Boolean(
    item.isMapaeBadge || (item.slot === 'badge' && /\bmapae\b/i.test(item.name)),
  );
  const ruleset =
    state.serverMode === 'quanah'
      ? isMapae
        ? mapaeBadgeRuleset
        : quanahRuleset
      : heroicRuleset;
  return { ruleset, isMapae };
}

function getItemStarCap(state: CharacterState, item: EquipmentItem): number {
  const defaultCap =
    state.serverMode === 'quanah'
      ? item.isLibae
        ? 30
        : 22
      : 25;
  return getMaxStarForLevel(
    item.itemLevel,
    item.maxStars !== undefined ? Math.min(defaultCap, item.maxStars) : defaultCap,
  );
}

/**
 * Resolves the long-term Star Force mode plan (default target 22★) for an item
 * under its shared spares count and shared SF policy.
 * Used identically by both the Equipment Editor live preview and the Upgrade Advisor.
 */
export function resolveItemStarForcePlan(
  state: CharacterState,
  item: EquipmentItem,
  options: {
    readonly sfEvents?: StarForceEventFlags;
    readonly farmRates?: FarmRates;
    readonly targetStarOverride?: number;
  } = {},
): ResolvedItemStarForcePlan {
  const { ruleset, isMapae } = getRulesetForItem(state, item);
  const effectiveEvents = state.serverMode === 'quanah' ? {} : options.sfEvents;
  const itemStarCap = getItemStarCap(state, item);
  const spares = getEffectiveItemSpares(state, item);
  const { sfPreset, sfCustomModes } = getEffectiveItemSfPolicy(state, item);

  const defaultGoal = Math.min(DEFAULT_SF_PLAN_TARGET_STAR, itemStarCap);
  const planTargetStar =
    options.targetStarOverride !== undefined
      ? Math.min(options.targetStarOverride, itemStarCap)
      : item.stars < defaultGoal
        ? defaultGoal
        : Math.min(item.stars + 1, itemStarCap);

  const currency = ruleset.currency as UpgradeCurrency;

  const fixedModes = resolveStarForcePresetModes(sfPreset, sfCustomModes);
  let plan: StarForcePlanResult;
  let summaryLabel: string;

  if (sfPreset === 'spare_p90' || sfPreset === 'spare_p95') {
    const confidence = sfPreset === 'spare_p95' ? 0.95 : 0.9;
    const tag = sfPreset === 'spare_p95' ? 'P95' : 'P90';
    plan = solveSpareAwareStarForcePlan(ruleset, {
      itemLevel: item.itemLevel,
      currentStar: item.stars,
      targetStar: planTargetStar,
      maxStarOverride: itemStarCap,
      events: effectiveEvents,
      ownedSpares: spares,
      confidence,
      snapZeroSparesToFullSafeguard: true,
    });
    const spLabel = formatSpareCount(spares);
    if (plan.snappedToFullSafeguard) {
      summaryLabel = `${tag} (0 sp · Full M4 Safeguard)`;
    } else if (spares === 'infinite') {
      summaryLabel = `${tag} (∞ sp · Mode 1)`;
    } else {
      const modesTxt = formatModePolicySummary(plan.policy, 15, planTargetStar);
      summaryLabel = `${tag} (${spLabel} sp): ${modesTxt}`;
    }
  } else if (sfPreset === 'sanity') {
    plan = solveSanityStarForcePlan(ruleset, {
      itemLevel: item.itemLevel,
      currentStar: item.stars,
      targetStar: planTargetStar,
      maxStarOverride: itemStarCap,
      events: effectiveEvents,
      ownedSpares: spares,
    });
    const modesTxt = formatModePolicySummary(plan.policy, 15, planTargetStar);
    summaryLabel = `Sanity: ${modesTxt}`;
  } else if (fixedModes !== null) {
    const solved = solveStarForceMarkov(ruleset, {
      itemLevel: item.itemLevel,
      currentStar: item.stars,
      targetStar: planTargetStar,
      maxStarOverride: itemStarCap,
      modesByStar: fixedModes,
      safeguard: false,
      events: effectiveEvents,
    });
    const surv = evaluatePolicySurvival(ruleset, {
      itemLevel: item.itemLevel,
      currentStar: item.stars,
      targetStar: planTargetStar,
      maxStarOverride: itemStarCap,
      modesByStar: fixedModes,
      safeguard: false,
      events: effectiveEvents,
      ownedSpares: spares,
    });
    plan = {
      ...solved,
      policy: fixedModes,
      survivalProbability: surv.survivalProbability,
      p90SparesNeeded: surv.p90SparesNeeded,
      p95SparesNeeded: surv.p95SparesNeeded,
      constraintMet: true,
    };
    if (sfPreset === 'full_safeguard_m4') {
      summaryLabel = 'Full Safeguard (Mode 4 · 0 Boom)';
    } else if (sfPreset === 'safe_step_m3_m4') {
      summaryLabel = 'Safe Step (M3 · M4@21★)';
    } else if (sfPreset === 'safeguard_15_17') {
      summaryLabel = 'Safeguard 15–17★';
    } else if (sfPreset === 'no_safeguard') {
      summaryLabel = 'Raw Tap (Mode 1)';
    } else {
      summaryLabel = `Custom (${formatModePolicySummary(fixedModes, 15, planTargetStar)})`;
    }
  } else {
    // 'auto' — expected-cost DP weighted by spare farming hours (0 when infinite spares)
    let spareValue = 0;
    if (spares !== 'infinite' && options.farmRates) {
      const cat =
        item.spareCategory ??
        classifyEquipmentCapabilities(item.name, item.slot, {
          isMapaeBadge: isMapae,
          isHologram: item.isHologram,
          serverMode: state.serverMode,
        }).recommendedSpareCategory;
      const spareHours =
        options.farmRates.spareHoursByCategory[cat] ??
        options.farmRates.spareHoursByCategory.default ??
        1;
      const ratePerHour =
        currency === 'quanah_crystal'
          ? Math.max(1, options.farmRates.qcPerHour)
          : currency === 'mapae_fragment'
            ? Math.max(1, options.farmRates.mapaeFragmentsPerHour)
            : Math.max(1, options.farmRates.mesosPerHour);
      spareValue = spareHours * ratePerHour;
    }
    const opt = optimizeStarForceModes(ruleset, {
      itemLevel: item.itemLevel,
      currentStar: item.stars,
      targetStar: planTargetStar,
      maxStarOverride: itemStarCap,
      spareValue,
      events: effectiveEvents,
    });
    const surv = evaluatePolicySurvival(ruleset, {
      itemLevel: item.itemLevel,
      currentStar: item.stars,
      targetStar: planTargetStar,
      maxStarOverride: itemStarCap,
      modesByStar: opt.policy,
      events: effectiveEvents,
      ownedSpares: spares,
    });
    plan = {
      ...opt,
      survivalProbability: surv.survivalProbability,
      p90SparesNeeded: surv.p90SparesNeeded,
      p95SparesNeeded: surv.p95SparesNeeded,
      constraintMet: true,
    };
    summaryLabel = formatModePolicySummary(opt.policy, 15, planTargetStar);
  }

  return {
    sfPreset,
    spares,
    currency,
    ruleset,
    planTargetStar,
    itemStarCap,
    policy: plan.policy,
    plan,
    compactCode: formatCompactModeCode(plan.policy, planTargetStar),
    summaryLabel,
  };
}
