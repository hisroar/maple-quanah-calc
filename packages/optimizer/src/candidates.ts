import {
  classifyEquipmentCapabilities,
  getClassProfile,
  getMaxStarForLevel,
  getStarForceStatDelta,
  resolveStarForcePresetModes,
  type CubeConfig,
  type CubeType,
  type EnhancementMode,
  type EquipSlot,
  type FlameOptionDef,
  type PotentialOption,
  type PotentialPoolOptions,
  type PotentialTier,
  type StarForcePresetId,
  type StatType,
} from '@maple-opt/rate-data';
import {
  computeTierUpCost,
  enumeratePotentialDistribution,
  evaluateFlameDistribution,
  evaluatePolicySurvival,
  optimizeStarForceModes,
  simulateStarForceMonteCarlo,
  solveStarForceMarkov,
  type EnhancementRuleset,
  type SpareCount,
} from '@maple-opt/prob-core';
import {
  applyStatDelta,
  computeFinalDamageGainPct,
  computeRelativeDps,
  type CombatContext,
  type StatDelta,
} from '@maple-opt/damage-core';
import {
  classifyQuanahItem,
  mapaeBadgeRuleset,
  quanahRuleset,
  scoreUpgradeObjective,
  type UpgradeSystemKind,
} from '@maple-opt/quanah-rules';
import { heroicRuleset } from '@maple-opt/heroic-rules';
import {
  applyStatDeltaToStatWindow,
  buildCharacterSnapshotParts,
  computeProxyCp,
  reconcileCharacterState,
} from './reconcile.ts';
import {
  getEffectiveItemSfPolicy,
  getEffectiveItemSpares,
  resolveItemStarForcePlan,
} from './item-spares.ts';
import type {
  BlockedItemNotice,
  CharacterState,
  EquipmentItem,
  OptimizationReport,
  OptimizerConfig,
  PotentialLineEntry,
  ReconciledCharacter,
  TrackSummary,
  UpgradeCandidate,
  UpgradeCurrency,
  UpgradeSortMetric,
  UpgradeSystem,
  UpgradeTrackId,
} from './types.ts';

export interface PotentialBucketEntry {
  readonly key: string;
  readonly prob: number;
  readonly lines: readonly [PotentialOption, PotentialOption, PotentialOption];
}

const POTENTIAL_BUCKET_CACHE = new Map<string, readonly PotentialBucketEntry[]>();

export function getCachedPotentialBuckets(
  slot: EquipSlot,
  tier: PotentialTier,
  itemLevel: number,
  cubeConfig: CubeConfig,
  poolOptions: PotentialPoolOptions = {},
): readonly PotentialBucketEntry[] {
  const lvBucket = itemLevel >= 160 ? 160 : itemLevel >= 100 ? 100 : itemLevel;
  const key = `${slot}|${tier}|${lvBucket}|${cubeConfig.id}|${poolOptions.soulRingOrForceShield ? 1 : 0}`;
  const hit = POTENTIAL_BUCKET_CACHE.get(key);
  if (hit) return hit;

  const computed = enumeratePotentialDistribution(
    slot,
    tier,
    itemLevel,
    cubeConfig,
    poolOptions,
  );
  const map = new Map<
    string,
    { prob: number; lines: readonly [PotentialOption, PotentialOption, PotentialOption] }
  >();
  for (const outcome of computed) {
    const ids = [
      outcome.lines[0].id,
      outcome.lines[1].id,
      outcome.lines[2].id,
    ].sort();
    const bKey = `${ids[0]}|${ids[1]}|${ids[2]}`;
    const prev = map.get(bKey);
    if (prev) {
      prev.prob += outcome.probability;
    } else {
      map.set(bKey, { prob: outcome.probability, lines: outcome.lines });
    }
  }
  const buckets: PotentialBucketEntry[] = [];
  for (const [bKey, val] of map.entries()) {
    buckets.push({ key: bKey, prob: val.prob, lines: val.lines });
  }
  POTENTIAL_BUCKET_CACHE.set(key, buckets);
  return buckets;
}

function currencyRatePerHour(
  currency: UpgradeCurrency,
  config: OptimizerConfig,
): number {
  const fr = config.farmRates;
  switch (currency) {
    case 'quanah_crystal':
      return Math.max(1, fr.qcPerHour);
    case 'mapae_fragment':
      return Math.max(1, fr.mapaeFragmentsPerHour);
    case 'meso':
      return Math.max(1, fr.mesosPerHour);
  }
}

function getSpareHours(
  item: EquipmentItem,
  config: OptimizerConfig,
): number {
  const cat =
    item.spareCategory ??
    classifyEquipmentCapabilities(item.name, item.slot, {
      isMapaeBadge: item.isMapaeBadge,
      isHologram: item.isHologram,
      serverMode: config.serverMode,
    }).recommendedSpareCategory;
  return (
    config.farmRates.spareHoursByCategory[cat] ??
    config.farmRates.spareHoursByCategory.default ??
    1
  );
}

function buildPotentialLineDelta(
  line: PotentialLineEntry,
  attackType: 'ATT' | 'MATT',
  sign: 1 | -1,
): StatDelta {
  const v = line.value * sign;
  switch (line.statKind) {
    case 'strPct':
      return { statPct: { STR: v } };
    case 'dexPct':
      return { statPct: { DEX: v } };
    case 'intPct':
      return { statPct: { INT: v } };
    case 'lukPct':
      return { statPct: { LUK: v } };
    case 'hpPct':
      return { statPct: { HP: v } };
    case 'allStatPct':
      return { allStatPct: v };
    case 'attPct':
      return attackType === 'ATT' ? { attackPct: v } : {};
    case 'mattPct':
      return attackType === 'MATT' ? { attackPct: v } : {};
    case 'bossDmgPct':
      return { bossDamagePct: v };
    case 'dmgPct':
      return { damagePct: v };
    case 'iedPct':
      return line.value > 0
        ? sign === 1
          ? { addIedSources: [line.value] }
          : { removeIedSources: [line.value] }
        : {};
    case 'critRatePct':
      // Players cap 100% Crit Rate via Hyper Stats, Legion, Links, and DSE—never via WSE Potential lines.
      return {};
    case 'critDmgPct':
      return { critDamagePct: v };
    case 'cdrSec':
      return { cdrHatSec: v };
    default:
      return {};
  }
}

function combinePotentialTripleDelta(
  lines: readonly PotentialLineEntry[],
  attackType: 'ATT' | 'MATT',
): StatDelta {
  const statPct: Partial<Record<StatType, number>> = {};
  let allStatPct = 0;
  let attackPct = 0;
  let bossDamagePct = 0;
  let damagePct = 0;
  let critDamagePct = 0;
  let cdrHatSec = 0;
  const addIedSources: number[] = [];

  for (const line of lines) {
    switch (line.statKind) {
      case 'strPct':
        statPct.STR = (statPct.STR ?? 0) + line.value;
        break;
      case 'dexPct':
        statPct.DEX = (statPct.DEX ?? 0) + line.value;
        break;
      case 'intPct':
        statPct.INT = (statPct.INT ?? 0) + line.value;
        break;
      case 'lukPct':
        statPct.LUK = (statPct.LUK ?? 0) + line.value;
        break;
      case 'hpPct':
        statPct.HP = (statPct.HP ?? 0) + line.value;
        break;
      case 'allStatPct':
        allStatPct += line.value;
        break;
      case 'attPct':
        if (attackType === 'ATT') attackPct += line.value;
        break;
      case 'mattPct':
        if (attackType === 'MATT') attackPct += line.value;
        break;
      case 'bossDmgPct':
        bossDamagePct += line.value;
        break;
      case 'dmgPct':
        damagePct += line.value;
        break;
      case 'iedPct':
        if (line.value > 0) addIedSources.push(line.value);
        break;
      case 'critRatePct':
        // Ignored for Potential DPS optimization (capped outside Potential lines).
        break;
      case 'critDmgPct':
        critDamagePct += line.value;
        break;
      case 'cdrSec':
        cdrHatSec += line.value;
        break;
      default:
        break;
    }
  }

  return {
    statPct,
    allStatPct,
    attackPct,
    bossDamagePct,
    damagePct,
    critDamagePct,
    cdrHatSec,
    addIedSources,
  };
}

function summarizeModePolicy(
  policy: Readonly<Record<number, number>>,
  fromStar: number,
  toStar: number,
): string {
  const parts: string[] = [];
  for (let s = fromStar; s < toStar; s++) {
    const m = policy[s];
    if (m !== undefined && m > 1) {
      parts.push(`${s}★:M${m}`);
    }
  }
  return parts.length > 0 ? parts.join(' ') : 'Mode 1 (Standard)';
}

function getTransfersOnWorldLeap(
  state: CharacterState,
  item: EquipmentItem | undefined,
  system: UpgradeSystemKind,
): boolean {
  if (state.serverMode === 'heroic') return true;
  if (system === 'mapae_badge' || system === 'hologram') {
    return false;
  }
  if (!item) return false;
  return classifyQuanahItem({
    name: item.name,
    slot: item.slot,
    isHologram: item.isHologram,
    isMapaeBadge: item.isMapaeBadge,
    isLibae: item.isLibae,
  }).transfersOnWorldLeap;
}

function makeCandidateObject(params: {
  state: CharacterState;
  afterState: CharacterState;
  reconciled: ReconciledCharacter;
  config: OptimizerConfig;
  id: string;
  itemId: string;
  itemName: string;
  slot: EquipSlot | 'account';
  system: UpgradeSystem;
  trackId: UpgradeTrackId;
  objectiveSystem: UpgradeSystemKind;
  title: string;
  detail: string;
  fdGainPct: number;
  currency: UpgradeCurrency;
  expectedCost: number;
  p50Cost: number;
  p90Cost: number;
  expectedRollsOrAttempts: number;
  expectedBooms: number;
  zeroBoomProbability: number;
  sparesOwned: number;
  sparesCount?: SpareCount;
  sparesNeeded: number;
  survivalProbability?: number;
  sfPolicy?: Readonly<Record<number, EnhancementMode>>;
  extraHoursFromSpares?: number;
  recommendedModeSummary: string;
  sfPresetUsed?: StarForcePresetId;
  itemRef?: EquipmentItem;
  apply: (state: CharacterState) => CharacterState;
}): UpgradeCandidate {
  const {
    state,
    afterState,
    config,
    fdGainPct,
    currency,
    expectedCost,
    expectedBooms,
    extraHoursFromSpares = 0,
    objectiveSystem,
    itemRef,
  } = params;

  const rate = currencyRatePerHour(currency, config);
  const farmingHours = expectedCost / rate + extraHoursFromSpares;

  const transfers = getTransfersOnWorldLeap(state, itemRef, objectiveSystem);
  const scored =
    state.serverMode === 'quanah'
      ? scoreUpgradeObjective(
          {
            id: params.id,
            system: objectiveSystem,
            fdGainPct,
            postLeapFdGainPct: transfers ? fdGainPct : 0,
            cost: Math.max(1e-6, farmingHours),
            item: itemRef
              ? {
                  name: itemRef.name,
                  slot: itemRef.slot,
                  isHologram: itemRef.isHologram,
                  isMapaeBadge: itemRef.isMapaeBadge,
                  isLibae: itemRef.isLibae,
                }
              : undefined,
          },
          config.optimizationMode,
          { hybridInQuanahWeight: config.hybridInQuanahWeight },
        )
      : {
          id: params.id,
          eligible: true,
          blockedReason: undefined,
          mode: config.optimizationMode,
          effectiveFdGainPct: fdGainPct,
          fdPerCost: farmingHours > 0 ? fdGainPct / farmingHours : 0,
        };

  const postLeapFdGainPct = transfers ? fdGainPct : 0;
  const effectiveFdGainPct = scored.effectiveFdGainPct;

  const afterParts = buildCharacterSnapshotParts(afterState);
  const afterCp = computeProxyCp(afterParts, config.combatContext);
  const cpDeltaPct =
    params.reconciled.cpBaseline > 0
      ? ((afterCp - params.reconciled.cpBaseline) / params.reconciled.cpBaseline) * 100
      : 0;

  const effectiveHoursForRate = farmingHours > 0 ? farmingHours : 0.01;
  const fdPerHour = effectiveFdGainPct > 0 ? effectiveFdGainPct / effectiveHoursForRate : 0;
  const fdPer1kQc =
    currency === 'quanah_crystal' && expectedCost > 0
      ? effectiveFdGainPct / (expectedCost / 1000)
      : 0;
  const fdPerMapaeFrag =
    currency === 'mapae_fragment' && expectedCost > 0
      ? effectiveFdGainPct / expectedCost
      : 0;
  const fdPer1BMeso =
    currency === 'meso' && expectedCost > 0
      ? effectiveFdGainPct / (expectedCost / 1e9)
      : 0;

  return {
    id: params.id,
    itemId: params.itemId,
    itemName: params.itemName,
    slot: params.slot,
    system: params.system,
    trackId: params.trackId,
    title: params.title,
    detail: params.detail,
    fdGainPct,
    postLeapFdGainPct,
    effectiveFdGainPct,
    cpDeltaPct,
    currency,
    expectedCost,
    p50Cost: params.p50Cost,
    p90Cost: params.p90Cost,
    expectedRollsOrAttempts: params.expectedRollsOrAttempts,
    expectedBooms,
    zeroBoomProbability: params.zeroBoomProbability,
    farmingHours,
    sparesOwned: params.sparesOwned,
    sparesCount: params.sparesCount,
    sparesNeeded: params.sparesNeeded,
    survivalProbability: params.survivalProbability,
    sfPolicy: params.sfPolicy,
    recommendedModeSummary: params.recommendedModeSummary,
    sfPresetUsed: params.sfPresetUsed,
    transfersOnWorldLeap: transfers,
    blocked: !scored.eligible,
    blockedReason: scored.blockedReason,
    efficiency: {
      fdPerHour,
      fdPer1kQc,
      fdPerMapaeFrag,
      fdPer1BMeso,
    },
    apply: params.apply,
  };
}

function getDefaultSortMetric(serverMode: 'quanah' | 'heroic'): UpgradeSortMetric {
  return serverMode === 'quanah' ? 'fdPer1kQc' : 'fdPer1BMeso';
}

function getSortValue(c: UpgradeCandidate, sortBy: UpgradeSortMetric): number {
  switch (sortBy) {
    case 'fdPerHour':
      return c.efficiency.fdPerHour;
    case 'fdPer1kQc':
      return c.efficiency.fdPer1kQc;
    case 'fdPerMapaeFrag':
      return c.efficiency.fdPerMapaeFrag;
    case 'fdPer1BMeso':
      return c.efficiency.fdPer1BMeso;
    case 'fdGainPct':
      return c.effectiveFdGainPct;
    case 'expectedCost':
      return c.expectedCost > 0 ? -c.expectedCost : -Infinity;
  }
}

function getTrackEfficiencyValue(
  c: UpgradeCandidate,
  sortBy: UpgradeSortMetric,
  serverMode: 'quanah' | 'heroic',
): number {
  if (sortBy === 'fdPerHour') return c.efficiency.fdPerHour;
  if (c.trackId === 'mapae') {
    return sortBy === 'fdPerMapaeFrag'
      ? c.efficiency.fdPerMapaeFrag
      : c.efficiency.fdPerHour;
  }
  return serverMode === 'quanah'
    ? c.efficiency.fdPer1kQc
    : c.efficiency.fdPer1BMeso;
}

function buildTrackSummaries(
  candidates: readonly UpgradeCandidate[],
  serverMode: 'quanah' | 'heroic',
  sortBy: UpgradeSortMetric,
): {
  readonly trackSummaries: readonly TrackSummary[];
  readonly bestTrack: TrackSummary | null;
} {
  const primaryCurrency: UpgradeCurrency =
    serverMode === 'quanah' ? 'quanah_crystal' : 'meso';

  const trackDefs: ReadonlyArray<{
    readonly trackId: UpgradeTrackId;
    readonly label: string;
    readonly subtitle: string;
    readonly currency: UpgradeCurrency;
  }> =
    serverMode === 'quanah'
      ? [
          {
            trackId: 'starforce',
            label: 'Star Force',
            subtitle: 'QC · Base v.273 Rates (No SSF)',
            currency: 'quanah_crystal',
          },
          {
            trackId: 'potential',
            label: 'Potential Cubes',
            subtitle: '20 QC/roll · Bright Line Rates',
            currency: 'quanah_crystal',
          },
          {
            trackId: 'flame',
            label: 'Bonus Stats (Flames)',
            subtitle: '10 QC/roll · Eternal Flame Rates',
            currency: 'quanah_crystal',
          },
          {
            trackId: 'mapae',
            label: "Inspector's Mapae",
            subtitle: 'Mapae Fragments · No SSF',
            currency: 'mapae_fragment',
          },
        ]
      : [
          {
            trackId: 'starforce',
            label: 'Star Force',
            subtitle: 'Mesos · Heroic Rates & Events',
            currency: 'meso',
          },
          {
            trackId: 'potential',
            label: 'Potential Cubes',
            subtitle: 'Mesos · Bright / Glowing Cubes',
            currency: 'meso',
          },
          {
            trackId: 'flame',
            label: 'Bonus Stats (Flames)',
            subtitle: 'Mesos · Eternal / Powerful Flames',
            currency: 'meso',
          },
        ];

  const rawTracks: Array<{
    readonly trackId: UpgradeTrackId;
    readonly label: string;
    readonly subtitle: string;
    readonly currency: UpgradeCurrency;
    readonly candidateCount: number;
    readonly bestCandidate: UpgradeCandidate | null;
    readonly topCandidates: readonly UpgradeCandidate[];
    readonly primaryEfficiency: number;
  }> = [];

  for (const def of trackDefs) {
    const list = candidates
      .filter((c) => !c.blocked && c.effectiveFdGainPct > 0 && c.trackId === def.trackId)
      .sort(
        (a, b) =>
          getTrackEfficiencyValue(b, sortBy, serverMode) -
          getTrackEfficiencyValue(a, sortBy, serverMode),
      );

    // Only show Mapae track card when Inspector's Mapae actually has upgrades
    if (def.trackId === 'mapae' && list.length === 0) {
      continue;
    }

    const best = list[0] ?? null;
    const eff = best ? getTrackEfficiencyValue(best, sortBy, serverMode) : 0;
    rawTracks.push({
      ...def,
      candidateCount: list.length,
      bestCandidate: best,
      topCandidates: list.slice(0, 3),
      primaryEfficiency: eff,
    });
  }

  // Comparable primary-currency tracks (or all tracks if comparing by farming hour)
  const comparable =
    sortBy === 'fdPerHour'
      ? rawTracks
      : rawTracks.filter((t) => t.currency === primaryCurrency);

  let bestEff = 0;
  let bestTrackId: UpgradeTrackId | null = null;
  for (const t of comparable) {
    if (t.bestCandidate && t.primaryEfficiency > bestEff) {
      bestEff = t.primaryEfficiency;
      bestTrackId = t.trackId;
    }
  }

  const summaries: TrackSummary[] = rawTracks.map((t) => {
    const isComparable = sortBy === 'fdPerHour' || t.currency === primaryCurrency;
    const relativeToBest =
      isComparable && bestEff > 0 ? t.primaryEfficiency / bestEff : 0;
    return {
      ...t,
      relativeToBest,
      isBestOverall: t.trackId === bestTrackId && bestEff > 0,
    };
  });

  // Sort primary-currency tracks best-first, with separate-currency tracks (Mapae) after
  summaries.sort((a, b) => {
    if (sortBy !== 'fdPerHour') {
      const aPrimary = a.currency === primaryCurrency ? 1 : 0;
      const bPrimary = b.currency === primaryCurrency ? 1 : 0;
      if (aPrimary !== bPrimary) return bPrimary - aPrimary;
    }
    return b.primaryEfficiency - a.primaryEfficiency;
  });

  const bestTrack = summaries.find((t) => t.isBestOverall) ?? null;
  return { trackSummaries: summaries, bestTrack };
}

export function enumerateUpgradeCandidates(
  state: CharacterState,
  config: OptimizerConfig,
): OptimizationReport {
  const startMs = performance.now();
  const profile = getClassProfile(state.classId);
  const reconciled = reconcileCharacterState(state, config.combatContext);
  const evalCtx: CombatContext = {
    isBoss: true,
    enemyPdrPct: state.serverMode === 'heroic' ? 380 : 300,
    ...config.combatContext,
    calibrationFactor: reconciled.calibrationFactor,
    classProfile: profile,
  };
  const baseDps = reconciled.evaluation.relativeDps;
  const { equivalences } = reconciled;
  const primaryStat = equivalences.primaryStat;
  const candidates: UpgradeCandidate[] = [];
  const blockedNotices: BlockedItemNotice[] = [];
  const mcTrials = config.mcTrials ?? 600;
  const flameDistCache = new Map<string, ReturnType<typeof evaluateFlameDistribution>>();

  // Post-v.273 Quanah: Sunny Sunday / SSF events are removed and never apply
  const effectiveSfEvents = state.serverMode === 'quanah' ? {} : config.sfEvents;

  for (const item of state.equipped) {
    if (item.gearRole === 'drop') {
      continue;
    }
    if (item.gearRole === 'mobbing' && config.combatContext.isBoss !== false) {
      blockedNotices.push({
        itemId: item.id,
        itemName: item.name,
        slot: item.slot,
        category: 'mobbing_oz_swap',
        reason:
          'Marked as Mobbing 4th Ring (swapped for Oz Ring in Bossing). Switch to Mobbing mode to optimize this slot.',
      });
      continue;
    }
    if (item.gearRole === 'bossing' && config.combatContext.isBoss === false) {
      continue;
    }

    const caps = classifyEquipmentCapabilities(item.name, item.slot, {
      isMapaeBadge: item.isMapaeBadge,
      isHologram: item.isHologram,
      starForceBlockedByOcr: item.canStarForce === false,
      flameBlockedByOcr: item.canFlame === false,
      potentialBlockedByOcr: item.canPotential === false,
      serverMode: state.serverMode,
    });

    if (item.isSpecialSkillRing ?? caps.isSpecialSkillRing) {
      blockedNotices.push({
        itemId: item.id,
        itemName: item.name,
        slot: item.slot,
        category: 'special_skill_ring',
        reason:
          caps.reason ??
          'Special Skill Ring (Oz) cannot be star forced, potentialed, or flamed.',
      });
      continue;
    }

    if (state.serverMode === 'quanah') {
      const cls = classifyQuanahItem({
        name: item.name,
        slot: item.slot,
        isHologram: item.isHologram,
        isMapaeBadge: item.isMapaeBadge,
        isLibae: item.isLibae,
      });
      if (cls.category === 'hologram_temporary') {
        blockedNotices.push({
          itemId: item.id,
          itemName: item.name,
          slot: item.slot,
          category: 'hologram_temporary',
          expiresAtIso: item.expiresAtIso,
          reason: cls.blockedReasons[0]!,
        });
        continue;
      }
      if (cls.category === 'mapae_badge') {
        blockedNotices.push({
          itemId: item.id,
          itemName: item.name,
          slot: item.slot,
          category: 'mapae_badge',
          reason: cls.blockedReasons[0]!,
        });
      }
    }

    // 1. Star Force Candidates
    const isMapae = Boolean(
      item.isMapaeBadge || (item.slot === 'badge' && /\bmapae\b/i.test(item.name)),
    );
    const sfEligible = isMapae
      ? state.serverMode === 'quanah'
      : item.canStarForce ?? caps.canStarForce;

    if (sfEligible) {
      const sfRuleset: EnhancementRuleset =
        state.serverMode === 'quanah'
          ? isMapae
            ? mapaeBadgeRuleset
            : quanahRuleset
          : heroicRuleset;

      const defaultCap =
        state.serverMode === 'quanah'
          ? item.isLibae
            ? 30
            : 22
          : 25;
      const cap = getMaxStarForLevel(
        item.itemLevel,
        item.maxStars !== undefined ? Math.min(defaultCap, item.maxStars) : defaultCap,
      );

      if (item.stars < cap) {
        const effectiveSpares = getEffectiveItemSpares(state, item);
        const isInfiniteSpares = effectiveSpares === 'infinite';
        const finiteSpares = isInfiniteSpares ? Infinity : effectiveSpares;
        const { sfPreset: effectivePreset, sfCustomModes: effectiveCustomModes } =
          getEffectiveItemSfPolicy(state, item, isMapae ? 'auto' : caps.defaultSfPreset);
        const isGoalPlanner =
          effectivePreset === 'spare_p90' ||
          effectivePreset === 'spare_p95' ||
          effectivePreset === 'sanity';

        const milestoneSet = new Set<number>();
        if (item.stars < 17 && 17 <= cap) milestoneSet.add(17);
        for (const m of [18, 20, 21, 22, 23, 24, 25]) {
          if (m > item.stars && m <= cap && m <= item.stars + 6) {
            milestoneSet.add(m);
          }
        }
        if (milestoneSet.size === 0 && item.stars + 1 <= cap) {
          milestoneSet.add(item.stars + 1);
        }

        const sfCurrency = sfRuleset.currency as UpgradeCurrency;
        const sfRate = currencyRatePerHour(sfCurrency, config);
        const spareHours = getSpareHours(item, config);
        const spareValue = isInfiniteSpares ? 0 : spareHours * sfRate;

        const fixedModes = resolveStarForcePresetModes(
          effectivePreset,
          effectiveCustomModes,
        );

        const baseTargets = [...milestoneSet].sort((a, b) => a - b).slice(0, 3);
        const goal22 = Math.min(22, cap);
        const targets =
          isGoalPlanner &&
          item.stars < goal22 &&
          !baseTargets.includes(goal22)
            ? [...baseTargets, goal22]
            : baseTargets;

        // Solve long-term 22★ plan once for spare-aware P90/P95 & Sanity modes
        const longTermPlan = isGoalPlanner
          ? resolveItemStarForcePlan(state, item, {
              sfEvents: effectiveSfEvents,
              farmRates: config.farmRates,
            })
          : null;

        for (const targetStar of targets) {
          let expectedCost: number;
          let expectedBooms: number;
          let expectedAttempts: number;
          let zeroBoomProbability: number;
          let modeSummary: string;
          let mcModesByStar: Readonly<Record<number, EnhancementMode>>;
          let mcSafeguard = false;
          let survivalProbability: number | undefined;

          if (isGoalPlanner && longTermPlan) {
            const activePlan =
              targetStar <= longTermPlan.planTargetStar
                ? longTermPlan
                : resolveItemStarForcePlan(state, item, {
                    sfEvents: effectiveSfEvents,
                    farmRates: config.farmRates,
                    targetStarOverride: targetStar,
                  });
            const solvedPlan =
              targetStar === activePlan.planTargetStar
                ? activePlan.plan
                : solveStarForceMarkov(sfRuleset, {
                    itemLevel: item.itemLevel,
                    currentStar: item.stars,
                    targetStar,
                    modesByStar: activePlan.policy,
                    safeguard: false,
                    events: effectiveSfEvents,
                  });
            expectedCost = solvedPlan.expectedCost;
            expectedBooms = solvedPlan.expectedBooms;
            expectedAttempts = solvedPlan.expectedAttempts;
            zeroBoomProbability = solvedPlan.zeroBoomProbability;
            mcModesByStar = activePlan.policy;
            modeSummary = activePlan.summaryLabel;
            survivalProbability =
              targetStar === activePlan.planTargetStar
                ? activePlan.plan.survivalProbability
                : evaluatePolicySurvival(sfRuleset, {
                    itemLevel: item.itemLevel,
                    currentStar: item.stars,
                    targetStar,
                    modesByStar: activePlan.policy,
                    safeguard: false,
                    events: effectiveSfEvents,
                    ownedSpares: effectiveSpares,
                  }).survivalProbability;
          } else if (fixedModes !== null) {
            const solvedFixed = solveStarForceMarkov(sfRuleset, {
              itemLevel: item.itemLevel,
              currentStar: item.stars,
              targetStar,
              modesByStar: fixedModes,
              safeguard: false,
              events: effectiveSfEvents,
            });
            expectedCost = solvedFixed.expectedCost;
            expectedBooms = solvedFixed.expectedBooms;
            expectedAttempts = solvedFixed.expectedAttempts;
            zeroBoomProbability = solvedFixed.zeroBoomProbability;
            mcModesByStar = fixedModes;
            survivalProbability = evaluatePolicySurvival(sfRuleset, {
              itemLevel: item.itemLevel,
              currentStar: item.stars,
              targetStar,
              modesByStar: fixedModes,
              safeguard: false,
              events: effectiveSfEvents,
              ownedSpares: effectiveSpares,
            }).survivalProbability;
            if (effectivePreset === 'full_safeguard_m4') {
              modeSummary = 'Full Safeguard (Mode 4 · 0 Boom)';
            } else if (effectivePreset === 'safe_step_m3_m4') {
              modeSummary = 'Safe Step (M3 · M4@21★)';
            } else if (effectivePreset === 'safeguard_15_17') {
              modeSummary = 'Safeguard 15–17★';
            } else if (effectivePreset === 'no_safeguard') {
              modeSummary = 'Raw Tap (Mode 1)';
            } else {
              modeSummary = `Custom (${summarizeModePolicy(
                fixedModes,
                item.stars,
                targetStar,
              )})`;
            }
          } else {
            const opt = optimizeStarForceModes(sfRuleset, {
              itemLevel: item.itemLevel,
              currentStar: item.stars,
              targetStar,
              spareValue,
              events: effectiveSfEvents,
            });
            expectedCost = opt.expectedCost;
            expectedBooms = opt.expectedBooms;
            expectedAttempts = opt.expectedAttempts;
            zeroBoomProbability = opt.zeroBoomProbability;
            mcModesByStar = opt.policy;
            mcSafeguard =
              state.serverMode === 'heroic'
                ? Boolean(config.sfSafeguard15To17)
                : false;
            modeSummary = summarizeModePolicy(opt.policy, item.stars, targetStar);
            survivalProbability = evaluatePolicySurvival(sfRuleset, {
              itemLevel: item.itemLevel,
              currentStar: item.stars,
              targetStar,
              modesByStar: opt.policy,
              safeguard: mcSafeguard,
              events: effectiveSfEvents,
              ownedSpares: effectiveSpares,
            }).survivalProbability;
          }

          const mc = simulateStarForceMonteCarlo(
            sfRuleset,
            {
              itemLevel: item.itemLevel,
              currentStar: item.stars,
              targetStar,
              modesByStar: mcModesByStar,
              safeguard: mcSafeguard,
              events: effectiveSfEvents,
            },
            { trials: mcTrials, seed: 1000 + targetStar * 31 },
          );

          const sfDelta = getStarForceStatDelta(
            item.itemLevel,
            item.stars,
            targetStar,
            item.slot,
            item.baseWeaponAttack ?? item.baseAttack,
          );
          const statAdd: Partial<Record<StatType, number>> = {};
          for (const pStat of profile.primaryStats) {
            if (pStat !== 'HP') statAdd[pStat] = sfDelta.stat;
          }
          for (const sStat of profile.secondaryStats) {
            if (sStat !== 'HP') statAdd[sStat] = sfDelta.stat;
          }
          if (sfDelta.hp > 0) {
            statAdd.HP = sfDelta.hp;
          }

          const upgradeDelta: StatDelta = {
            scaledStat: statAdd,
            attack: sfDelta.attack,
          };

          const applySf = (s: CharacterState): CharacterState => ({
            ...s,
            statWindow: s.statWindow
              ? applyStatDeltaToStatWindow(s.statWindow, profile, upgradeDelta)
              : undefined,
            equipped: s.equipped.map((eq) => {
              if (eq.id !== item.id) return eq;
              const nextSfStat: Record<string, number> = { ...eq.sfStat };
              for (const [k, v] of Object.entries(statAdd)) {
                if (v) nextSfStat[k] = (nextSfStat[k] ?? 0) + v;
              }
              return {
                ...eq,
                stars: targetStar,
                sfStat: nextSfStat,
                sfAttack: eq.sfAttack + sfDelta.attack,
              };
            }),
          });

          const afterState = applySf(state);
          const nextSnapshot = applyStatDelta(reconciled.snapshot, upgradeDelta);
          const fdGainPct = computeFinalDamageGainPct(
            reconciled.snapshot,
            nextSnapshot,
            evalCtx,
          );

          if (fdGainPct > 0.001) {
            const sparesNeeded = isInfiniteSpares
              ? 0
              : Math.max(0, Math.ceil(expectedBooms) - finiteSpares);
            const excessBoomHours = isInfiniteSpares
              ? 0
              : Math.max(0, expectedBooms - finiteSpares) * spareHours;

            candidates.push(
              makeCandidateObject({
                state,
                afterState,
                reconciled,
                config,
                id: `sf:${item.id}:${targetStar}`,
                itemId: item.id,
                itemName: item.name,
                slot: item.slot,
                system: 'starforce',
                trackId: isMapae ? 'mapae' : 'starforce',
                objectiveSystem: isMapae ? 'mapae_badge' : 'starforce',
                title: `SF ${item.stars}★ → ${targetStar}★`,
                detail: `+${sfDelta.stat} Stat, +${sfDelta.attack} ${profile.attackType}`,
                fdGainPct,
                currency: sfCurrency,
                expectedCost,
                p50Cost: mc.p50Cost,
                p90Cost: mc.p90Cost,
                expectedRollsOrAttempts: expectedAttempts,
                expectedBooms,
                zeroBoomProbability,
                sparesOwned: isInfiniteSpares ? 0 : finiteSpares,
                sparesCount: effectiveSpares,
                sparesNeeded,
                survivalProbability,
                sfPolicy: mcModesByStar,
                extraHoursFromSpares: excessBoomHours,
                recommendedModeSummary: modeSummary,
                sfPresetUsed: effectivePreset,
                itemRef: item,
                apply: applySf,
              }),
            );
          }
        }
      }
    }

    // 2. Potential Candidates
    if (
      (item.canPotential ?? caps.canPotential) &&
      !item.lockPotential &&
      item.potentialTier !== 'none' &&
      !isMapae
    ) {
      const potRuleset =
        state.serverMode === 'quanah' ? quanahRuleset : heroicRuleset;
      const cubeChoices: readonly CubeType[] =
        state.serverMode === 'quanah'
          ? ['quanah_qc']
          : config.heroicCubePreference === 'bright'
            ? ['bright']
            : config.heroicCubePreference === 'glowing'
              ? ['glowing']
              : ['bright', 'glowing'];

      const targetTier: PotentialTier = 'legendary';

      let baseWithoutPot = reconciled.snapshot;
      for (const l of item.potentialLines) {
        baseWithoutPot = applyStatDelta(
          baseWithoutPot,
          buildPotentialLineDelta(l, profile.attackType, -1),
        );
      }

      const poolOpts: PotentialPoolOptions = {
        soulRingOrForceShield: profile.isSoulRingOrForceShield && item.slot === 'secondary',
      };

      const isUsefulPotentialLine = (line: PotentialOption): boolean => {
        if (line.value <= 0) return false;
        switch (line.statKind) {
          case 'attPct':
            return profile.attackType === 'ATT';
          case 'mattPct':
            return profile.attackType === 'MATT';
          case 'bossDmgPct':
            return evalCtx.isBoss !== false;
          case 'dmgPct':
          case 'critDmgPct':
          case 'cdrSec':
          case 'allStatPct':
            return true;
          case 'iedPct':
            return (evalCtx.enemyPdrPct ?? 300) > 0;
          case 'strPct':
            return profile.primaryStats.includes('STR') || profile.secondaryStats.includes('STR');
          case 'dexPct':
            return profile.primaryStats.includes('DEX') || profile.secondaryStats.includes('DEX');
          case 'intPct':
            return profile.primaryStats.includes('INT') || profile.secondaryStats.includes('INT');
          case 'lukPct':
            return profile.primaryStats.includes('LUK') || profile.secondaryStats.includes('LUK');
          case 'hpPct':
            return profile.primaryStats.includes('HP') || profile.secondaryStats.includes('HP');
          default:
            return false;
        }
      };

      const formatCleanPotentialLines = (
        lines: readonly [PotentialOption, PotentialOption, PotentialOption],
      ): string => {
        const useful: string[] = [];
        let anyCount = 0;
        for (const l of lines) {
          if (isUsefulPotentialLine(l)) {
            useful.push(l.label ?? `${l.statKind}+${l.value}`);
          } else {
            anyCount += 1;
          }
        }
        const parts = [...useful, ...Array.from({ length: anyCount }, () => 'Any')];
        return parts.join(' / ');
      };

      const bestFrontierByBucket = new Map<
        number,
        {
          readonly fdGainPct: number;
          readonly thresholdGainPct: number;
          readonly expectedRolls: number;
          readonly expectedCost: number;
          readonly cubeType: CubeType;
          readonly modalLines: readonly [PotentialOption, PotentialOption, PotentialOption];
          readonly applyLines: readonly [PotentialOption, PotentialOption, PotentialOption];
        }
      >();

      const gainByTripleKey = new Map<string, number>();

      for (const cubeType of cubeChoices) {
        const cfg = potRuleset.getCubeConfig(cubeType);
        const buckets = getCachedPotentialBuckets(
          item.slot,
          targetTier,
          item.itemLevel,
          cfg,
          poolOpts,
        );

        // Group tied-gain triples so cumulative tail probability never slices through equal-gain outcomes
        const groupedByGain = new Map<
          number,
          {
            gain: number;
            prob: number;
            bestProb: number;
            lines: readonly [PotentialOption, PotentialOption, PotentialOption];
          }
        >();

        for (const entry of buckets) {
          let gain = gainByTripleKey.get(entry.key);
          if (gain === undefined) {
            const delta = combinePotentialTripleDelta(entry.lines, profile.attackType);
            const candidateSnap = applyStatDelta(baseWithoutPot, delta);
            const nextDps = computeRelativeDps(candidateSnap, evalCtx).relativeDps;
            gain = baseDps > 0 ? ((nextDps - baseDps) / baseDps) * 100 : 0;
            gainByTripleKey.set(entry.key, gain);
          }
          if (gain > 0.05) {
            const gKey = Math.round(gain * 1000);
            const prev = groupedByGain.get(gKey);
            if (prev) {
              prev.prob += entry.prob;
              if (entry.prob > prev.bestProb) {
                prev.bestProb = entry.prob;
                prev.lines = entry.lines;
              }
            } else {
              groupedByGain.set(gKey, {
                gain,
                prob: entry.prob,
                bestProb: entry.prob,
                lines: entry.lines,
              });
            }
          }
        }

        const rawPositiveBuckets = [...groupedByGain.values()];
        const minThreshold =
          item.potentialTier === targetTier &&
          rawPositiveBuckets.some((b) => b.gain >= 0.25)
            ? 0.25
            : 0.05;
        const evalBuckets = rawPositiveBuckets.filter((b) => b.gain >= minThreshold);
        evalBuckets.sort((a, b) => b.gain - a.gain);

        const currentCubeTierUp =
          item.potentialTier !== 'legendary'
            ? computeTierUpCost(potRuleset, item.potentialTier, targetTier, {
                cubeType,
                doubleMiracleTime: config.dmt,
              })
            : { expectedRolls: 0, expectedCost: 0 };

        let cumProb = 0;
        let cumWeightedGain = 0;
        let modalBucket: (typeof evalBuckets)[number] | null = null;
        const points: Array<{
          fdGainPct: number;
          thresholdGainPct: number;
          expectedRolls: number;
          expectedCost: number;
          modalLines: readonly [PotentialOption, PotentialOption, PotentialOption];
          applyLines: readonly [PotentialOption, PotentialOption, PotentialOption];
        }> = [];
        for (let i = 0; i < evalBuckets.length; i++) {
          const b = evalBuckets[i]!;
          cumProb += b.prob;
          cumWeightedGain += b.prob * b.gain;
          if (!modalBucket || b.prob > modalBucket.prob) {
            modalBucket = b;
          }
          const expectedGain = cumWeightedGain / cumProb;
          const rollCount = 1 / cumProb + currentCubeTierUp.expectedRolls;
          const totalCost = rollCount * cfg.costPerRoll;

          // Pick representative triple in the stopping region whose gain is closest to expectedGain
          let bestRep = b;
          let bestDiff = Math.abs(b.gain - expectedGain);
          for (let j = 0; j <= i; j++) {
            const cand = evalBuckets[j]!;
            const diff = Math.abs(cand.gain - expectedGain);
            if (diff < bestDiff - 1e-6 || (Math.abs(diff - bestDiff) <= 1e-6 && cand.prob > bestRep.prob)) {
              bestRep = cand;
              bestDiff = diff;
            }
          }

          points.push({
            fdGainPct: expectedGain,
            thresholdGainPct: b.gain,
            expectedRolls: rollCount,
            expectedCost: totalCost,
            modalLines: modalBucket.lines,
            applyLines: bestRep.lines,
          });
        }
        points.reverse();

        let maxThreshold = -Infinity;
        for (const pt of points) {
          if (pt.thresholdGainPct > maxThreshold + 0.05) {
            maxThreshold = pt.thresholdGainPct;
            const key = Math.round(pt.thresholdGainPct * 10);
            const prevBest = bestFrontierByBucket.get(key);
            if (!prevBest || pt.expectedCost < prevBest.expectedCost) {
              bestFrontierByBucket.set(key, {
                ...pt,
                cubeType,
              });
            }
          }
        }
      }

      const sortedFrontier = [...bestFrontierByBucket.values()].sort(
        (a, b) => a.thresholdGainPct - b.thresholdGainPct,
      );
      if (sortedFrontier.length > 0) {
        // Maximize guaranteed threshold FD% per unit cost so stopping rules never collapse to tiny noise rolls
        let bestEffIdx = 0;
        let bestEffRatio = -1;
        for (let i = 0; i < sortedFrontier.length; i++) {
          const pt = sortedFrontier[i]!;
          const eff = pt.expectedCost > 0 ? pt.thresholdGainPct / pt.expectedCost : 0;
          if (eff > bestEffRatio) {
            bestEffRatio = eff;
            bestEffIdx = i;
          }
        }
        const bestEffPt = sortedFrontier[bestEffIdx]!;

        const pickedIndices = new Set<number>([bestEffIdx]);

        // Optional lower-cost stepping stone (cheaper than bestEff by >=35% with meaningful >=0.5% threshold)
        let bestBudgetIdx = -1;
        let bestBudgetEff = -1;
        for (let i = 0; i < bestEffIdx; i++) {
          const pt = sortedFrontier[i]!;
          if (pt.expectedCost < bestEffPt.expectedCost * 0.65 && pt.thresholdGainPct >= 0.5) {
            const eff = pt.expectedCost > 0 ? pt.thresholdGainPct / pt.expectedCost : 0;
            if (eff > bestBudgetEff) {
              bestBudgetEff = eff;
              bestBudgetIdx = i;
            }
          }
        }
        if (bestBudgetIdx >= 0) pickedIndices.add(bestBudgetIdx);

        // Optional higher-gain stretch target (>=35% higher threshold than bestEff, highest threshold efficiency)
        let bestStretchIdx = -1;
        let bestStretchEff = -1;
        for (let i = bestEffIdx + 1; i < sortedFrontier.length; i++) {
          const pt = sortedFrontier[i]!;
          if (pt.thresholdGainPct >= bestEffPt.thresholdGainPct * 1.35) {
            const eff = pt.expectedCost > 0 ? pt.thresholdGainPct / pt.expectedCost : 0;
            if (eff > bestStretchEff) {
              bestStretchEff = eff;
              bestStretchIdx = i;
            }
          }
        }
        if (bestStretchIdx >= 0) pickedIndices.add(bestStretchIdx);

        for (const idx of pickedIndices) {
          const pt = sortedFrontier[idx]!;
          const cubeName =
            pt.cubeType === 'quanah_qc'
              ? 'Quanah QC (20/roll)'
              : pt.cubeType === 'bright'
                ? 'Bright Cube'
                : 'Glowing Cube';

          const newLines: readonly PotentialLineEntry[] = pt.applyLines.map((l) => ({
            statKind: l.statKind,
            value: l.value,
            label: l.label,
          }));

          const applyPot = (s: CharacterState): CharacterState => {
            let nextSw = s.statWindow;
            if (nextSw) {
              for (const oldLine of item.potentialLines) {
                nextSw = applyStatDeltaToStatWindow(
                  nextSw,
                  profile,
                  buildPotentialLineDelta(oldLine, profile.attackType, -1),
                );
              }
              nextSw = applyStatDeltaToStatWindow(
                nextSw,
                profile,
                combinePotentialTripleDelta(newLines, profile.attackType),
              );
            }
            return {
              ...s,
              statWindow: nextSw,
              equipped: s.equipped.map((eq) =>
                eq.id === item.id
                  ? { ...eq, potentialTier: targetTier, potentialLines: newLines }
                  : eq,
              ),
            };
          };
          const afterState = applyPot(state);
          const currency = potRuleset.currency as UpgradeCurrency;

          candidates.push(
            makeCandidateObject({
              state,
              afterState,
              reconciled,
              config,
              id: `pot:${item.id}:${idx}:${pt.cubeType}`,
              itemId: item.id,
              itemName: item.name,
              slot: item.slot,
              system: 'potential',
              trackId: 'potential',
              objectiveSystem: 'potential',
              title:
                item.potentialTier !== targetTier
                  ? `Potential ${item.potentialTier} → Legendary`
                  : `Reroll Potential`,
              detail: `Stop ≥ +${pt.thresholdGainPct.toFixed(1)}% FD · e.g. ${formatCleanPotentialLines(pt.modalLines)}`,
              fdGainPct: pt.fdGainPct,
              currency,
              expectedCost: pt.expectedCost,
              p50Cost: pt.expectedCost * 0.693,
              p90Cost: pt.expectedCost * 2.303,
              expectedRollsOrAttempts: pt.expectedRolls,
              expectedBooms: 0,
              zeroBoomProbability: 1,
              sparesOwned: item.ownedSpares,
              sparesNeeded: 0,
              recommendedModeSummary: cubeName,
              itemRef: item,
              apply: applyPot,
            }),
          );
        }
      }
    }

    // 3. Bonus Stat (Exact Flame Lines) Candidates
    if ((item.canFlame ?? caps.canFlame) && !isMapae) {
      const flameRuleset =
        state.serverMode === 'quanah' ? quanahRuleset : heroicRuleset;
      const flameType =
        state.serverMode === 'quanah'
          ? 'quanah_qc'
          : config.heroicFlameType ?? 'eternal';
      const flameCfg = flameRuleset.getFlameConfig(flameType, item.isFlameAdvantaged);

      const secEqRatio = Math.max(0.01, equivalences.secondaryStatInScaledPrimaryStat);
      const attEqRatio = Math.max(1, equivalences.attackInScaledPrimaryStat);
      const allStatEqRatio = Math.max(
        1,
        equivalences.pctAllStatInScaledPrimaryStat,
      );
      const bossEqRatio = Math.max(
        1,
        equivalences.pctBossOrDamageInScaledPrimaryStat,
      );

      let currentScore = item.flameStat[primaryStat] ?? 0;
      for (const s of profile.secondaryStats) {
        currentScore += (item.flameStat[s] ?? 0) * secEqRatio;
      }
      currentScore += item.flameAttack * attEqRatio;
      currentScore += (item.flameAllStatPct ?? 0) * allStatEqRatio;
      currentScore +=
        ((item.flameBossDmgPct ?? 0) + (item.flameDmgPct ?? 0)) * bossEqRatio;

      const scoreLine = (opt: FlameOptionDef, _tier: number, value: number): number => {
        switch (opt.id) {
          case 'str':
          case 'dex':
          case 'int':
          case 'luk': {
            const key = opt.id.toUpperCase() as StatType;
            if (key === primaryStat) return value;
            if (profile.secondaryStats.includes(key)) return value * secEqRatio;
            return 0;
          }
          case 'str_dex':
          case 'str_int':
          case 'str_luk':
          case 'dex_int':
          case 'dex_luk':
          case 'int_luk': {
            const parts = opt.id.toUpperCase().split('_') as [StatType, StatType];
            let s = 0;
            for (const p of parts) {
              if (p === primaryStat) s += value;
              else if (profile.secondaryStats.includes(p)) s += value * secEqRatio;
            }
            return s;
          }
          case 'hp':
            return primaryStat === 'HP' ? value : 0;
          case 'att':
            return profile.attackType === 'ATT' ? value * attEqRatio : 0;
          case 'matt':
            return profile.attackType === 'MATT' ? value * attEqRatio : 0;
          case 'all_stat_pct':
            return value * allStatEqRatio;
          case 'boss_dmg_pct':
          case 'dmg_pct':
            return value * bossEqRatio;
          default:
            return 0;
        }
      };

      const flameCacheKey = `${item.slot === 'weapon' ? 'weapon' : 'armor'}|${item.itemLevel}|${item.isFlameAdvantaged}|${flameType}|${item.baseWeaponAttack ?? item.baseAttack}|${allStatEqRatio.toFixed(2)}|${attEqRatio.toFixed(2)}`;
      let dist = flameDistCache.get(flameCacheKey);
      if (!dist) {
        dist = evaluateFlameDistribution(flameRuleset, {
          slot: item.slot === 'weapon' ? 'weapon' : 'armor',
          itemLevel: item.itemLevel,
          baseWeaponAttack: item.baseWeaponAttack ?? item.baseAttack,
          isFlameAdvantaged: item.isFlameAdvantaged,
          flameType,
          scoreQuantizationScale: item.slot === 'weapon' ? 2 : 5,
          scoreLine,
        });
        flameDistCache.set(flameCacheKey, dist);
      }

      const targets = [
        { label: 'p80 Flame', score: dist.percentiles.p80 },
        { label: 'p95 Flame', score: dist.percentiles.p95 },
        { label: 'p99 Flame', score: dist.percentiles.p99 },
      ];
      const seenScores = new Set<number>();

      for (const tgt of targets) {
        const roundedScore = Math.round(tgt.score);
        if (roundedScore <= currentScore + 3 || seenScores.has(roundedScore)) {
          continue;
        }
        seenScores.add(roundedScore);

        let hitProb = 0;
        for (const e of dist.entries) {
          if (e.score >= tgt.score - 1e-9) hitProb += e.probability;
        }
        if (hitProb <= 1e-6) continue;

        const expectedRolls = 1 / hitProb;
        const expectedCost = expectedRolls * flameCfg.costPerRoll;
        const gainEquivStat = roundedScore - currentScore;

        const flameDelta: StatDelta = {
          scaledStat: { [primaryStat]: gainEquivStat },
        };

        const applyFlame = (s: CharacterState): CharacterState => ({
          ...s,
          statWindow: s.statWindow
            ? applyStatDeltaToStatWindow(s.statWindow, profile, flameDelta)
            : undefined,
          equipped: s.equipped.map((eq) =>
            eq.id === item.id
              ? {
                  ...eq,
                  flameStat: {
                    ...eq.flameStat,
                    [primaryStat]: (eq.flameStat[primaryStat] ?? 0) + gainEquivStat,
                  },
                }
              : eq,
          ),
        });

        const afterState = applyFlame(state);
        const fdGainPct = gainEquivStat * equivalences.fdPctPer1ScaledPrimaryStat;

        if (fdGainPct > 0.01) {
          candidates.push(
            makeCandidateObject({
              state,
              afterState,
              reconciled,
              config,
              id: `flame:${item.id}:${roundedScore}`,
              itemId: item.id,
              itemName: item.name,
              slot: item.slot,
              system: 'flame',
              trackId: 'flame',
              objectiveSystem: 'flame',
              title: `Flame → ${roundedScore} Score (${tgt.label})`,
              detail: `+${Math.round(gainEquivStat)} equiv ${primaryStat} above current (${Math.round(currentScore)})`,
              fdGainPct,
              currency: flameRuleset.currency as UpgradeCurrency,
              expectedCost,
              p50Cost: expectedCost * 0.693,
              p90Cost: expectedCost * 2.303,
              expectedRollsOrAttempts: expectedRolls,
              expectedBooms: 0,
              zeroBoomProbability: 1,
              sparesOwned: item.ownedSpares,
              sparesNeeded: 0,
              recommendedModeSummary:
                state.serverMode === 'quanah'
                  ? '10 QC Eternal Flame'
                  : flameType === 'eternal'
                    ? 'Eternal Flame'
                    : 'Powerful Flame',
              itemRef: item,
              apply: applyFlame,
            }),
          );
        }
      }
    }
  }

  const sortBy = config.sortBy ?? getDefaultSortMetric(state.serverMode);
  candidates.sort((a, b) => getSortValue(b, sortBy) - getSortValue(a, sortBy));

  const { trackSummaries, bestTrack } = buildTrackSummaries(
    candidates,
    state.serverMode,
    sortBy,
  );

  return {
    reconciled,
    candidates,
    trackSummaries,
    bestTrack,
    blockedNotices,
    elapsedMs: performance.now() - startMs,
  };
}

export function getCandidateCurrencyRatePerHour(
  currency: UpgradeCurrency,
  config: OptimizerConfig,
): number {
  return currencyRatePerHour(currency, config);
}
