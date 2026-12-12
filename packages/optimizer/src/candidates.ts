import {
  CUBE_CONFIGS,
  QUANAH_ENHANCEMENT_COSTS,
  QUANAH_EQUIP_SKILLS,
  QUANAH_LIBAE_SKILL_SLOTS,
  classifyEquipmentCapabilities,
  getClassProfile,
  getMaxStarForLevel,
  getPotentialLinePool,
  getStarForceStatDelta,
  resolveStarForcePresetModes,
  type CubeConfig,
  type CubeType,
  type EnhancementMode,
  type EquipSlot,
  type FlameOptionDef,
  type JewelColor,
  type LibaeArmorSlot,
  type PotentialOption,
  type PotentialPoolOptions,
  type PotentialTier,
  type QuanahEquipSkillId,
  type StarForcePresetId,
  type StatType,
} from '@maple-opt/rate-data';
import {
  computeTierUpCost,
  enumeratePotentialDistribution,
  evaluateFlameDistribution,
  optimizeStarForceModes,
  simulateStarForceMonteCarlo,
  solveStarForceMarkov,
  type EnhancementRuleset,
  type PotentialOutcome,
} from '@maple-opt/prob-core';
import {
  applyStatDelta,
  computeFinalDamageGainPct,
  computeRelativeDps,
  type CombatContext,
  type StatDelta,
  type StatEquivalences,
  type StatMap,
} from '@maple-opt/damage-core';
import {
  classifyQuanahItem,
  evaluateJewelStatDelta,
  mapaeBadgeRuleset,
  planJewelUpgrade,
  quanahRuleset,
  scoreSocketCompatibility,
  scoreUpgradeObjective,
  solve18of18,
  type ArmorPieceCandidate,
  type JewelInstance,
  type JewelLevel,
  type UpgradeSystemKind,
} from '@maple-opt/quanah-rules';
import { heroicRuleset } from '@maple-opt/heroic-rules';
import {
  buildCharacterSnapshotParts,
  computeProxyCp,
  reconcileCharacterState,
} from './reconcile.ts';
import type {
  BlockedItemNotice,
  CharacterState,
  EquipmentItem,
  OptimizationReport,
  OptimizerConfig,
  PotentialLineEntry,
  ReconciledCharacter,
  UpgradeCandidate,
  UpgradeCurrency,
  UpgradeSortMetric,
  UpgradeSystem,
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
  const map = new Map<string, { prob: number; lines: readonly [PotentialOption, PotentialOption, PotentialOption] }>();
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

const LIBAE_SLOT_SET = new Set<string>([
  'hat',
  'top',
  'bottom',
  'shoes',
  'gloves',
  'cape',
]);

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
    case 'dust':
      return Math.max(1, fr.dustPerHour);
    case 'bytes':
      return Math.max(1, fr.bytesPerHour);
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
      return { critRatePct: v };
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
  let critRatePct = 0;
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
        critRatePct += line.value;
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
    critRatePct,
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
  if (system === 'jewel' || system === 'equip_skill' || system === 'mapae_badge' || system === 'hologram') {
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
  sparesNeeded: number;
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
  const isCpTrap = fdGainPct > 0.1 && cpDeltaPct < -0.001;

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
    title: params.title,
    detail: params.detail,
    fdGainPct,
    postLeapFdGainPct,
    effectiveFdGainPct,
    cpDeltaPct,
    isCpTrap,
    currency,
    expectedCost,
    p50Cost: params.p50Cost,
    p90Cost: params.p90Cost,
    expectedRollsOrAttempts: params.expectedRollsOrAttempts,
    expectedBooms,
    zeroBoomProbability: params.zeroBoomProbability,
    farmingHours,
    sparesOwned: params.sparesOwned,
    sparesNeeded: params.sparesNeeded,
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

export function enumerateUpgradeCandidates(
  state: CharacterState,
  config: OptimizerConfig,
): OptimizationReport {
  const startMs = performance.now();
  const profile = getClassProfile(state.classId);
  const reconciled = reconcileCharacterState(state, config.combatContext);
  const evalCtx: CombatContext = {
    isBoss: true,
    enemyPdrPct: 300,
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

  for (const item of state.equipped) {
    // 0. Exclude Drop/Farm gear from Bossing FD & upgrade candidates
    if (item.gearRole === 'drop') {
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

    // 1. Policy Screening: Special Skill Rings (Oz) & Quanah Hologram / Mapae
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

    // 2. Star Force Candidates (strictly gated by curated capabilities + OCR flags)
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
        const spareValue = spareHours * sfRate;

        const effectivePreset: StarForcePresetId =
          item.sfPreset ?? (isMapae ? 'auto' : caps.defaultSfPreset);
        const fixedModes = resolveStarForcePresetModes(
          effectivePreset,
          item.sfCustomModes,
        );

        const targets = [...milestoneSet].sort((a, b) => a - b).slice(0, 3);
        for (const targetStar of targets) {
          let expectedCost: number;
          let expectedBooms: number;
          let expectedAttempts: number;
          let zeroBoomProbability: number;
          let modeSummary: string;
          let mcModesByStar: Readonly<Record<number, EnhancementMode>>;
          let mcSafeguard = false;

          if (fixedModes !== null) {
            const solvedFixed = solveStarForceMarkov(sfRuleset, {
              itemLevel: item.itemLevel,
              currentStar: item.stars,
              targetStar,
              modesByStar: fixedModes,
              safeguard: false,
              events: config.sfEvents,
            });
            expectedCost = solvedFixed.expectedCost;
            expectedBooms = solvedFixed.expectedBooms;
            expectedAttempts = solvedFixed.expectedAttempts;
            zeroBoomProbability = solvedFixed.zeroBoomProbability;
            mcModesByStar = fixedModes;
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
              events: config.sfEvents,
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
          }

          const mc = simulateStarForceMonteCarlo(
            sfRuleset,
            {
              itemLevel: item.itemLevel,
              currentStar: item.stars,
              targetStar,
              modesByStar: mcModesByStar,
              safeguard: mcSafeguard,
              events: config.sfEvents,
            },
            { trials: mcTrials, seed: 1000 + targetStar * 31 },
          );

          const sfDelta = getStarForceStatDelta(
            item.itemLevel,
            item.stars,
            targetStar,
            item.slot,
            item.baseWeaponAttack ?? 0,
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

          const applySf = (s: CharacterState): CharacterState => ({
            ...s,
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
          const nextSnapshot = applyStatDelta(reconciled.snapshot, {
            scaledStat: statAdd,
            attack: sfDelta.attack,
          });
          const fdGainPct = computeFinalDamageGainPct(
            reconciled.snapshot,
            nextSnapshot,
            evalCtx,
          );

          if (fdGainPct > 0.001) {
            const sparesNeeded = Math.max(
              0,
              Math.ceil(expectedBooms) - item.ownedSpares,
            );
            const excessBoomHours =
              Math.max(0, expectedBooms - item.ownedSpares) * spareHours;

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
                sparesOwned: item.ownedSpares,
                sparesNeeded,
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

    // 3. Potential Candidates
    if (
      (item.canPotential ?? caps.canPotential) &&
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
      const tierUp =
        item.potentialTier !== 'legendary'
          ? computeTierUpCost(potRuleset, item.potentialTier, targetTier, {
              cubeType: cubeChoices[0],
              doubleMiracleTime: config.dmt,
            })
          : { expectedRolls: 0, expectedCost: 0 };

      // Subtract current item's potential lines cleanly to build baseline without this item's pot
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

      // Deduplicate order-independent triples via cached enumeration per cube choice
      const bestFrontierByBucket = new Map<
        number,
        {
          readonly fdGainPct: number;
          readonly expectedRolls: number;
          readonly expectedCost: number;
          readonly cubeType: CubeType;
          readonly lines: readonly [PotentialOption, PotentialOption, PotentialOption];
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

        const evalBuckets: Array<{
          gain: number;
          prob: number;
          lines: readonly [PotentialOption, PotentialOption, PotentialOption];
        }> = [];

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
            evalBuckets.push({ gain, prob: entry.prob, lines: entry.lines });
          }
        }

        evalBuckets.sort((a, b) => b.gain - a.gain);

        const currentCubeTierUp =
          item.potentialTier !== 'legendary'
            ? computeTierUpCost(potRuleset, item.potentialTier, targetTier, {
                cubeType,
                doubleMiracleTime: config.dmt,
              })
            : { expectedRolls: 0, expectedCost: 0 };

        let cumProb = 0;
        const points: Array<{
          fdGainPct: number;
          expectedRolls: number;
          expectedCost: number;
          lines: readonly [PotentialOption, PotentialOption, PotentialOption];
        }> = [];
        for (const b of evalBuckets) {
          cumProb += b.prob;
          const rollCount = 1 / cumProb + currentCubeTierUp.expectedRolls;
          const totalCost = rollCount * cfg.costPerRoll;
          points.push({
            fdGainPct: b.gain,
            expectedRolls: rollCount,
            expectedCost: totalCost,
            lines: b.lines,
          });
        }
        points.reverse();

        let maxGain = -Infinity;
        for (const pt of points) {
          if (pt.fdGainPct > maxGain + 0.05) {
            maxGain = pt.fdGainPct;
            const key = Math.round(pt.fdGainPct * 10); // 0.1% FD resolution buckets across cube choices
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
        (a, b) => a.fdGainPct - b.fdGainPct,
      );
      if (sortedFrontier.length > 0) {
        const pickedIndices = new Set<number>([
          0,
          Math.floor(sortedFrontier.length / 2),
          sortedFrontier.length - 1,
        ]);
        for (const idx of pickedIndices) {
          const pt = sortedFrontier[idx]!;
          const cubeName =
            pt.cubeType === 'quanah_qc'
              ? 'Quanah QC'
              : pt.cubeType === 'bright'
                ? 'Bright Cube'
                : 'Glowing Cube';

          const newLines: readonly PotentialLineEntry[] = pt.lines.map((l) => ({
            statKind: l.statKind,
            value: l.value,
            label: l.label,
          }));

          const applyPot = (s: CharacterState): CharacterState => ({
            ...s,
            equipped: s.equipped.map((eq) =>
              eq.id === item.id
                ? { ...eq, potentialTier: targetTier, potentialLines: newLines }
                : eq,
            ),
          });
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
              objectiveSystem: 'potential',
              title:
                item.potentialTier !== targetTier
                  ? `Potential ${item.potentialTier} → Legendary`
                  : `Reroll Potential`,
              detail: newLines.map((l) => l.label ?? `${l.statKind}+${l.value}`).join(' / '),
              fdGainPct: pt.fdGainPct,
              currency,
              expectedCost: pt.expectedCost,
              p50Cost: pt.expectedCost * 0.693,
              p90Cost: pt.expectedCost * 2.303,
              expectedRollsOrAttempts: pt.expectedRolls + (tierUp.expectedRolls > 0 ? 0 : 0),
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

    // 4. Bonus Stat (Flame) Candidates
    if ((item.canFlame ?? caps.canFlame) && !isMapae) {
      const flameRuleset =
        state.serverMode === 'quanah' ? quanahRuleset : heroicRuleset;
      const flameType =
        state.serverMode === 'quanah'
          ? 'quanah_qc'
          : config.heroicFlameType ?? 'eternal';
      const flameCfg = flameRuleset.getFlameConfig(flameType, item.isFlameAdvantaged);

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
        currentScore += (item.flameStat[s] ?? 0) * 0.1;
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
            if (profile.secondaryStats.includes(key)) return value * 0.1;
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
              else if (profile.secondaryStats.includes(p)) s += value * 0.1;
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

      const flameCacheKey = `${item.slot === 'weapon' ? 'weapon' : 'armor'}|${item.itemLevel}|${item.isFlameAdvantaged}|${flameType}|${item.baseWeaponAttack ?? 0}`;
      let dist = flameDistCache.get(flameCacheKey);
      if (!dist) {
        dist = evaluateFlameDistribution(flameRuleset, {
          slot: item.slot === 'weapon' ? 'weapon' : 'armor',
          itemLevel: item.itemLevel,
          baseWeaponAttack: item.baseWeaponAttack,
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

        const applyFlame = (s: CharacterState): CharacterState => ({
          ...s,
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

  // 5. Quanah-Only Upgrades: Jewels & 18/18 Equipment Skill / Orb Transfers
  if (state.serverMode === 'quanah') {
    const libaeSlotSet = new Set<string>(QUANAH_LIBAE_SKILL_SLOTS);
    // 5a. Jewel Socketing & Level-Ups
    for (const item of state.equipped) {
      if (!libaeSlotSet.has(item.slot)) continue;
      if (!item.socketColors || item.socketColors.length === 0) continue;
      if (!item.socketedJewels) continue;
      const nonLockedColors = item.socketColors.filter(
        (c): c is JewelColor => c !== 'locked',
      );
      const compat = scoreSocketCompatibility(nonLockedColors, profile);

      for (let idx = 0; idx < item.socketColors.length; idx++) {
        const sColor = item.socketColors[idx]!;
        if (sColor === 'locked') continue;
        const currentJewel = item.socketedJewels?.[idx] ?? null;

        if (!currentJewel) {
          if (sColor !== 'prismatic' && !compat.usableColors.includes(sColor)) {
            continue;
          }
          const newJewel: JewelInstance =
            sColor === 'prismatic'
              ? { color: 'prismatic', level: 1, statKind: primaryStat }
              : { color: sColor, level: 1, statKind: primaryStat };
          const plan = planJewelUpgrade({
            color: sColor,
            currentLevel: 0,
            targetLevel: 1,
            currentDust: state.dustHeld,
          });
          const jDelta = evaluateJewelStatDelta([newJewel], profile, {
            affectedByStatPct: state.jewelsAffectedByStatPct,
          });
          const nextSnap = applyStatDelta(reconciled.snapshot, jDelta.statDelta);
          const fdGainPct = computeFinalDamageGainPct(
            reconciled.snapshot,
            nextSnap,
            evalCtx,
          );
          const applySock = (s: CharacterState): CharacterState => ({
            ...s,
            equipped: s.equipped.map((eq) => {
              if (eq.id !== item.id) return eq;
              const arr: Array<JewelInstance | null> = eq.socketedJewels
                ? [...eq.socketedJewels]
                : new Array(eq.socketColors!.length).fill(null);
              arr[idx] = newJewel;
              return { ...eq, socketedJewels: arr };
            }),
          });
          if (fdGainPct > 0.01) {
            candidates.push(
              makeCandidateObject({
                state,
                afterState: applySock(state),
                reconciled,
                config,
                id: `jewel:socket:${item.id}:${idx}`,
                itemId: item.id,
                itemName: item.name,
                slot: item.slot,
                system: 'jewel',
                objectiveSystem: 'jewel',
                title: `Socket ${sColor.toUpperCase()} Jewel Lv.1 (${primaryStat})`,
                detail: `Fill empty ${sColor} socket #${idx + 1}`,
                fdGainPct,
                currency: 'dust',
                expectedCost: plan.exchangeDustCostPerCopy,
                p50Cost: plan.exchangeDustCostPerCopy,
                p90Cost: plan.exchangeDustCostPerCopy,
                expectedRollsOrAttempts: 1,
                expectedBooms: 0,
                zeroBoomProbability: 1,
                sparesOwned: 0,
                sparesNeeded: 1,
                recommendedModeSummary: `${plan.exchangeDustCostPerCopy} Dust`,
                itemRef: item,
                apply: applySock,
              }),
            );
          }
        } else if (currentJewel.level < 5) {
          // Prismatic skill jewel upgrades only score if 3/3 gate is already met
          if (
            currentJewel.statKind === 'SKILL_LV' &&
            currentJewel.targetSkillId &&
            !reconciled.activeEquipSkills.bySkill[currentJewel.targetSkillId]?.gateMet
          ) {
            continue;
          }

          const nextLv = (currentJewel.level + 1) as JewelLevel;
          const ownedMatching = state.looseJewels.filter(
            (lj) =>
              lj.color === currentJewel.color &&
              lj.statKind === currentJewel.statKind &&
              lj.targetSkillId === currentJewel.targetSkillId,
          ).length;

          const plan = planJewelUpgrade({
            color: currentJewel.color,
            currentLevel: currentJewel.level,
            targetLevel: nextLv,
            ownedDuplicateCopies: ownedMatching,
            currentDust: state.dustHeld,
          });

          const upgradedJewel: JewelInstance = { ...currentJewel, level: nextLv };
          const oldEval = evaluateJewelStatDelta([currentJewel], profile, {
            affectedByStatPct: state.jewelsAffectedByStatPct,
          });
          const newEval = evaluateJewelStatDelta([upgradedJewel], profile, {
            affectedByStatPct: state.jewelsAffectedByStatPct,
          });

          let fdGainPct = 0;
          if (currentJewel.statKind === 'SKILL_LV' && currentJewel.targetSkillId) {
            const def = QUANAH_EQUIP_SKILLS[currentJewel.targetSkillId];
            const baseLv =
              reconciled.activeEquipSkills.bySkill[currentJewel.targetSkillId]
                ?.activeLevel ?? 3;
            const prevFd = def.fdPctByLevel[baseLv] ?? 0;
            const nextFd = def.fdPctByLevel[Math.min(8, baseLv + 1)] ?? 0;
            const nextSnap = applyStatDelta(reconciled.snapshot, {
              removeFinalDamageSources: prevFd > 0 ? [prevFd] : [],
              addFinalDamageSources: nextFd > 0 ? [nextFd] : [],
            });
            fdGainPct = computeFinalDamageGainPct(
              reconciled.snapshot,
              nextSnap,
              evalCtx,
            );
          } else {
            const diffDelta: StatDelta = {
              scaledStat: {
                STR: (newEval.statDelta.scaledStat?.STR ?? 0) - (oldEval.statDelta.scaledStat?.STR ?? 0),
                DEX: (newEval.statDelta.scaledStat?.DEX ?? 0) - (oldEval.statDelta.scaledStat?.DEX ?? 0),
                INT: (newEval.statDelta.scaledStat?.INT ?? 0) - (oldEval.statDelta.scaledStat?.INT ?? 0),
                LUK: (newEval.statDelta.scaledStat?.LUK ?? 0) - (oldEval.statDelta.scaledStat?.LUK ?? 0),
                HP: (newEval.statDelta.scaledStat?.HP ?? 0) - (oldEval.statDelta.scaledStat?.HP ?? 0),
              },
              unaffectedStat: {
                STR: (newEval.statDelta.unaffectedStat?.STR ?? 0) - (oldEval.statDelta.unaffectedStat?.STR ?? 0),
                DEX: (newEval.statDelta.unaffectedStat?.DEX ?? 0) - (oldEval.statDelta.unaffectedStat?.DEX ?? 0),
                INT: (newEval.statDelta.unaffectedStat?.INT ?? 0) - (oldEval.statDelta.unaffectedStat?.INT ?? 0),
                LUK: (newEval.statDelta.unaffectedStat?.LUK ?? 0) - (oldEval.statDelta.unaffectedStat?.LUK ?? 0),
                HP: (newEval.statDelta.unaffectedStat?.HP ?? 0) - (oldEval.statDelta.unaffectedStat?.HP ?? 0),
              },
              attack: (newEval.statDelta.attack ?? 0) - (oldEval.statDelta.attack ?? 0),
            };
            const nextSnap = applyStatDelta(reconciled.snapshot, diffDelta);
            fdGainPct = computeFinalDamageGainPct(
              reconciled.snapshot,
              nextSnap,
              evalCtx,
            );
          }

          const dustNeeded = plan.additionalCopiesAfterOwned * plan.exchangeDustCostPerCopy;
          const applyJwl = (s: CharacterState): CharacterState => ({
            ...s,
            equipped: s.equipped.map((eq) => {
              if (eq.id !== item.id) return eq;
              const arr = [...(eq.socketedJewels ?? [])];
              arr[idx] = upgradedJewel;
              return { ...eq, socketedJewels: arr };
            }),
          });

          if (fdGainPct > 0.01) {
            candidates.push(
              makeCandidateObject({
                state,
                afterState: applyJwl(state),
                reconciled,
                config,
                id: `jewel:up:${item.id}:${idx}:${nextLv}`,
                itemId: item.id,
                itemName: item.name,
                slot: item.slot,
                system: 'jewel',
                objectiveSystem: 'jewel',
                title: `Jewel Lv.${currentJewel.level} → Lv.${nextLv} (${currentJewel.statKind})`,
                detail: `${plan.additionalCopiesAfterOwned} copies (${dustNeeded.toLocaleString()} Dust)`,
                fdGainPct,
                currency: 'dust',
                expectedCost: dustNeeded,
                p50Cost: dustNeeded,
                p90Cost: dustNeeded,
                expectedRollsOrAttempts: plan.additionalCopiesAfterOwned,
                expectedBooms: 0,
                zeroBoomProbability: 1,
                sparesOwned: ownedMatching,
                sparesNeeded: plan.additionalCopiesAfterOwned,
                recommendedModeSummary: `${plan.totalCopiesRequired} total copies`,
                itemRef: item,
                apply: applyJwl,
              }),
            );
          }
        }
      }
    }

    // 5b. 18/18 Equipment Skill Swaps & Dimensional Orb Transfers
    const libaeSlots: LibaeArmorSlot[] = [
      'hat',
      'top',
      'bottom',
      'shoes',
      'gloves',
      'cape',
    ];
    const poolBySlot: Partial<Record<LibaeArmorSlot, ArmorPieceCandidate[]>> = {};
    let hasAllLibae = true;

    for (const slot of libaeSlots) {
      const eq = state.equipped.find((i) => i.slot === slot);
      if (!eq || !eq.equipSkills) {
        hasAllLibae = false;
        break;
      }
      const eqCompat = scoreSocketCompatibility(
        (eq.socketColors ?? []).filter((c): c is JewelColor => c !== 'locked'),
        profile,
      );
      const list: ArmorPieceCandidate[] = [
        {
          id: eq.id,
          slot,
          skills: eq.equipSkills,
          usableSocketCount: eqCompat.usableCount,
          isEquipped: true,
          label: eq.name,
        },
      ];
      for (const bag of state.bagKeepers) {
        if (bag.slot === slot) {
          const bCompat = scoreSocketCompatibility(
            bag.socketColors.filter((c): c is JewelColor => c !== 'locked'),
            profile,
          );
          list.push({
            id: bag.id,
            slot,
            skills: bag.equipSkills,
            usableSocketCount: bCompat.usableCount,
            isEquipped: false,
            label: bag.name,
          });
        }
      }
      poolBySlot[slot] = list;
    }

    if (hasAllLibae && state.bagKeepers.length > 0) {
      const solved = solve18of18(
        poolBySlot as Readonly<Record<LibaeArmorSlot, readonly ArmorPieceCandidate[]>>,
        config.targetBuild18of18 ?? 'eu_18_18',
        { classId: state.classId },
      );

      // Check whether applying any winning bag pieces directly OR via Orb transfer improves FD%
      let anyDiff = false;
      for (const slot of libaeSlots) {
        const eq = state.equipped.find((i) => i.slot === slot)!;
        if (solved.bestSet[slot].id !== eq.id) {
          anyDiff = true;
          break;
        }
      }

      if (anyDiff) {
        // Build two realistic options if applicable:
        // Option A: Dimensional Orb transfers (keeps equipped 22★ item's SF/Pot/Sockets, costs 1200 Bytes/Orb)
        // Option B: Direct bag keeper swap (no Orbs, switches stars to bag keeper's stars — demonstrates CP Trap!)
        const changedSlots = libaeSlots.filter((slot) => {
          const eq = state.equipped.find((i) => i.slot === slot)!;
          return solved.bestSet[slot].id !== eq.id;
        });

        const orbCount = changedSlots.length;
        const applyOrbSkills = (s: CharacterState): CharacterState => ({
          ...s,
          equipped: s.equipped.map((eq) => {
            if (!LIBAE_SLOT_SET.has(eq.slot)) return eq;
            const win = solved.bestSet[eq.slot as LibaeArmorSlot];
            return { ...eq, equipSkills: win.skills };
          }),
        });

        const afterOrbState = applyOrbSkills(state);
        const orbNextSnap = reconcileCharacterState(
          afterOrbState,
          config.combatContext,
        ).snapshot;
        const orbFdGain = computeFinalDamageGainPct(
          reconciled.snapshot,
          orbNextSnap,
          evalCtx,
        );

        if (orbFdGain > 0.05) {
          const bytesCost = orbCount * QUANAH_ENHANCEMENT_COSTS.orbBytesCost;
          candidates.push(
            makeCandidateObject({
              state,
              afterState: afterOrbState,
              reconciled,
              config,
              id: `skill:orb:${changedSlots.join('+')}`,
              itemId: changedSlots.join(','),
              itemName: `18/18 Skill Orb Transfer (${changedSlots.join(', ')})`,
              slot: changedSlots[0]!,
              system: 'equip_skill',
              objectiveSystem: 'equip_skill',
              title: `Transfer ${solved.matchedCount}/18 Skills via ${orbCount} Orb(s)`,
              detail: `Keep equipped SF/Sockets; Bytes cost ${bytesCost.toLocaleString()}`,
              fdGainPct: orbFdGain,
              currency: 'bytes',
              expectedCost: bytesCost,
              p50Cost: bytesCost,
              p90Cost: bytesCost,
              expectedRollsOrAttempts: orbCount,
              expectedBooms: 0,
              zeroBoomProbability: 1,
              sparesOwned: Math.floor(state.bytesHeld / QUANAH_ENHANCEMENT_COSTS.orbBytesCost),
              sparesNeeded: orbCount,
              recommendedModeSummary: 'Dimensional Orb',
              apply: applyOrbSkills,
            }),
          );
        }

        // Direct bag swap (e.g., bag 3L piece with lower stars replacing higher-star placeholder)
        const applyDirectSwap = (s: CharacterState): CharacterState => ({
          ...s,
          equipped: s.equipped.map((eq) => {
            if (!LIBAE_SLOT_SET.has(eq.slot)) return eq;
            const slot = eq.slot as LibaeArmorSlot;
            const win = solved.bestSet[slot];
            if (win.id === eq.id) return eq;
            const keeper = s.bagKeepers.find((b) => b.id === win.id);
            if (!keeper) return eq;
            const nextStars = keeper.stars ?? eq.stars;
            const starDiff = getStarForceStatDelta(
              eq.itemLevel,
              Math.min(nextStars, eq.stars),
              Math.max(nextStars, eq.stars),
              eq.slot,
              0,
            );
            const sign = nextStars >= eq.stars ? 1 : -1;
            const pStat = profile.primaryStats[0] ?? 'STR';
            const nextSfStat = {
              ...eq.sfStat,
              [pStat]: Math.max(0, (eq.sfStat[pStat] ?? 0) + sign * starDiff.stat),
            };
            return {
              ...eq,
              name: keeper.name,
              stars: nextStars,
              sfStat: nextSfStat,
              sfAttack: Math.max(0, eq.sfAttack + sign * starDiff.attack),
              equipSkills: keeper.equipSkills,
            };
          }),
        });

        const afterSwapState = applyDirectSwap(state);
        const swapSnap = reconcileCharacterState(
          afterSwapState,
          config.combatContext,
        ).snapshot;
        const swapFdGain = computeFinalDamageGainPct(
          reconciled.snapshot,
          swapSnap,
          evalCtx,
        );

        if (swapFdGain > 0.05) {
          candidates.push(
            makeCandidateObject({
              state,
              afterState: afterSwapState,
              reconciled,
              config,
              id: `skill:swap:${changedSlots.join('+')}`,
              itemId: changedSlots[0]!,
              itemName: `Equip Bag 3L Piece (${changedSlots.join(', ')})`,
              slot: changedSlots[0]!,
              system: 'equip_skill',
              objectiveSystem: 'equip_skill',
              title: `Equip Bag Keeper(s) → ${solved.matchedCount}/18`,
              detail: `Swaps in scanned bag 3L piece(s) directly (free, 0 Orbs)`,
              fdGainPct: swapFdGain,
              currency: 'bytes',
              expectedCost: 0,
              p50Cost: 0,
              p90Cost: 0,
              expectedRollsOrAttempts: 1,
              expectedBooms: 0,
              zeroBoomProbability: 1,
              sparesOwned: 1,
              sparesNeeded: 0,
              recommendedModeSummary: 'Direct Bag Swap',
              apply: applyDirectSwap,
            }),
          );
        }
      }
    }
  }

  const sortBy = config.sortBy ?? 'fdPerHour';
  candidates.sort((a, b) => getSortValue(b, sortBy) - getSortValue(a, sortBy));

  return {
    reconciled,
    candidates,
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
