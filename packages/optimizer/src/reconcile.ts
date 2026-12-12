import {
  QUANAH_LIBAE_SKILL_SLOTS,
  QUANAH_MAPAE_MODULES,
  QUANAH_WORLD_BUFF,
  getClassProfile,
  type LibaeArmorSlot,
  type QuanahEquipSkillId,
  type StatType,
} from '@maple-opt/rate-data';
import {
  aggregateFinalDamageMultiplier,
  applyStatDelta,
  calibrateBaseline,
  computeRelativeDps,
  computeStatEquivalences,
  type CharacterSnapshot,
  type CombatContext,
  type DamageEvaluation,
  type StatMap,
} from '@maple-opt/damage-core';
import {
  evaluateActiveEquipSkills,
  evaluateJewelStatDelta,
  type ActiveEquipSkillsEvaluation,
  type JewelInstance,
  type LibaeEquipSlotSkills,
  type PrismaticSkillBonus,
} from '@maple-opt/quanah-rules';
import { getHeroicPassiveFdPct } from '@maple-opt/heroic-rules';
import type {
  CharacterState,
  EquipmentItem,
  ReconciledCharacter,
} from './types.ts';

const ALL_STAT_TYPES: readonly StatType[] = ['STR', 'DEX', 'INT', 'LUK', 'HP'];
const LIBAE_SLOT_SET = new Set<string>(QUANAH_LIBAE_SKILL_SLOTS);

function addIntoStatMap(target: Record<StatType, number>, src?: StatMap): void {
  if (!src) return;
  for (const s of ALL_STAT_TYPES) {
    target[s] += src[s] ?? 0;
  }
}

export interface SnapshotBuildResult {
  readonly snapshot: CharacterSnapshot;
  readonly snapshotWithoutHiddenSkills: CharacterSnapshot;
  readonly activeEquipSkills: ActiveEquipSkillsEvaluation;
  readonly totalComputedBossDmgPct: number;
  readonly totalComputedCritDmgPct: number;
}

export function buildCharacterSnapshotParts(state: CharacterState): SnapshotBuildResult {
  const profile = getClassProfile(state.classId);

  const scaledStat: Record<StatType, number> = {
    STR: 0,
    DEX: 0,
    INT: 0,
    LUK: 0,
    HP: 0,
  };
  const unaffectedStat: Record<StatType, number> = {
    STR: 0,
    DEX: 0,
    INT: 0,
    LUK: 0,
    HP: 0,
  };
  const statPct: Record<StatType, number> = {
    STR: 0,
    DEX: 0,
    INT: 0,
    LUK: 0,
    HP: 0,
  };

  // Standard AP base estimation (~5 * level + 18 on primary stat if not explicitly overridden)
  if (state.baseScaledStat) {
    addIntoStatMap(scaledStat, state.baseScaledStat);
  } else {
    const primary = profile.primaryStats[0] ?? 'STR';
    if (primary === 'HP') {
      scaledStat.HP += 30_000 + state.level * 120;
    } else {
      scaledStat[primary] += state.level * 5 + 18;
    }
  }
  addIntoStatMap(unaffectedStat, state.baseUnaffectedStat);
  addIntoStatMap(statPct, state.baseStatPct);

  let allStatPct = state.baseAllStatPct ?? 0;
  let attack = state.baseAttack ?? 0;
  let attackPct = state.baseAttackPct ?? 0;
  let damagePct = state.baseDamagePct ?? 0;
  let bossDamagePct = state.baseBossDamagePct ?? 0;
  let critRatePct = state.baseCritRatePct ?? 0;
  let critDamagePct = state.baseCritDamagePct ?? 0;
  let cdrHatSec = 0;

  const iedSources: number[] = [...(state.baseIedSources ?? [])];
  const finalDamageSources: number[] = [...(state.baseFinalDamageSources ?? [])];

  const equippedJewels: JewelInstance[] = [];
  const libaeSlotSkills: LibaeEquipSlotSkills[] = [];

  for (const item of state.equipped) {
    if (item.gearRole === 'drop') continue;
    addIntoStatMap(scaledStat, item.baseStat);
    addIntoStatMap(scaledStat, item.sfStat);
    addIntoStatMap(scaledStat, item.flameStat);

    allStatPct += item.flameAllStatPct ?? 0;
    bossDamagePct += item.flameBossDmgPct ?? 0;
    damagePct += item.flameDmgPct ?? 0;
    attack += item.baseAttack + item.sfAttack + item.flameAttack;

    for (const line of item.potentialLines) {
      switch (line.statKind) {
        case 'strPct':
          statPct.STR += line.value;
          break;
        case 'dexPct':
          statPct.DEX += line.value;
          break;
        case 'intPct':
          statPct.INT += line.value;
          break;
        case 'lukPct':
          statPct.LUK += line.value;
          break;
        case 'hpPct':
          statPct.HP += line.value;
          break;
        case 'allStatPct':
          allStatPct += line.value;
          break;
        case 'attPct':
          if (profile.attackType === 'ATT') attackPct += line.value;
          break;
        case 'mattPct':
          if (profile.attackType === 'MATT') attackPct += line.value;
          break;
        case 'bossDmgPct':
          bossDamagePct += line.value;
          break;
        case 'dmgPct':
          damagePct += line.value;
          break;
        case 'iedPct':
          if (line.value > 0) iedSources.push(line.value);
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

    if (state.serverMode === 'quanah') {
      if (item.socketedJewels && LIBAE_SLOT_SET.has(item.slot)) {
        for (const j of item.socketedJewels) {
          if (j) equippedJewels.push(j);
        }
      }
      if (
        item.equipSkills &&
        item.equipSkills.length > 0 &&
        LIBAE_SLOT_SET.has(item.slot)
      ) {
        libaeSlotSkills.push({
          slot: item.slot as LibaeArmorSlot,
          skills: item.equipSkills,
        });
      }
    }
  }

  let jewelFlatStat: StatMap | undefined;
  let jewelAttack = 0;
  let activeEquipSkills = evaluateActiveEquipSkills([], []);

  if (state.serverMode === 'quanah') {
    if (state.quanahWorldBuffEnabled) {
      scaledStat.STR += QUANAH_WORLD_BUFF.allStatFlat;
      scaledStat.DEX += QUANAH_WORLD_BUFF.allStatFlat;
      scaledStat.INT += QUANAH_WORLD_BUFF.allStatFlat;
      scaledStat.LUK += QUANAH_WORLD_BUFF.allStatFlat;
      scaledStat.HP += QUANAH_WORLD_BUFF.hp;
      attack +=
        profile.attackType === 'MATT'
          ? QUANAH_WORLD_BUFF.matt
          : QUANAH_WORLD_BUFF.att;
      bossDamagePct += QUANAH_WORLD_BUFF.bossDmgPct;
      iedSources.push(QUANAH_WORLD_BUFF.iedPct);
      critRatePct += QUANAH_WORLD_BUFF.critRatePct;
      critDamagePct += QUANAH_WORLD_BUFF.critDmgPct;
    }

    const powerLv = state.mapaeModules?.powerLv ?? 0;
    if (powerLv >= 10) {
      attackPct += QUANAH_MAPAE_MODULES.power.milestones[10].attPct;
    }
    if (powerLv >= 20) {
      critDamagePct += QUANAH_MAPAE_MODULES.power.milestones[20].critDmgPct;
    }
    if (powerLv >= 30) {
      cdrHatSec += QUANAH_MAPAE_MODULES.power.milestones[30].cdrSec;
    }

    const jewelEval = evaluateJewelStatDelta(equippedJewels, profile, {
      affectedByStatPct: state.jewelsAffectedByStatPct,
    });
    jewelFlatStat = jewelEval.totals.stat;
    jewelAttack =
      profile.attackType === 'MATT' ? jewelEval.totals.matt : jewelEval.totals.att;

    const prismatics: PrismaticSkillBonus[] = [];
    for (const [skillId, bonusLevel] of Object.entries(
      jewelEval.totals.prismaticSkills,
    ) as Array<[QuanahEquipSkillId, number | undefined]>) {
      if (bonusLevel && bonusLevel > 0) {
        prismatics.push({ skillId, bonusLevel });
      }
    }
    activeEquipSkills = evaluateActiveEquipSkills(libaeSlotSkills, prismatics);
  } else {
    // GMS Heroic (Reboot) passive Final Damage scaling
    finalDamageSources.push(getHeroicPassiveFdPct(state.level));
  }

  const snapshotWithoutHiddenSkills: CharacterSnapshot = {
    classId: state.classId,
    level: state.level,
    scaledStat,
    unaffectedStat,
    jewelFlatStat,
    jewelsAffectedByStatPct: state.jewelsAffectedByStatPct,
    statPct,
    allStatPct,
    attack,
    jewelAttack,
    attackPct,
    damagePct,
    bossDamagePct,
    finalDamageSources,
    iedSources,
    critRatePct,
    critDamagePct,
    cdrHatSec,
    includeInnateClassStats: true,
    observedPower: state.observedStats?.combatPower,
  };

  const snapshot =
    state.serverMode === 'quanah'
      ? applyStatDelta(snapshotWithoutHiddenSkills, activeEquipSkills.statDelta)
      : snapshotWithoutHiddenSkills;

  const totalComputedBossDmgPct =
    snapshot.bossDamagePct + profile.innateBossDmgPct;
  const totalComputedCritDmgPct =
    snapshot.critDamagePct + profile.innateCritDmgPct;

  return {
    snapshot,
    snapshotWithoutHiddenSkills,
    activeEquipSkills,
    totalComputedBossDmgPct,
    totalComputedCritDmgPct,
  };
}

export function buildCharacterSnapshotFromState(state: CharacterState): CharacterSnapshot {
  return buildCharacterSnapshotParts(state).snapshot;
}

/**
 * Computes proxy Combat Power ignoring hidden Quanah Equipment Skills (matching
 * MapleStory in-game CP UI, which causes swapping a higher-star placeholder for a
 * lower-star 3L EU piece to appear negative in CP even when true FD rises).
 */
export function computeProxyCp(
  parts: SnapshotBuildResult,
  context: CombatContext = {},
): number {
  const evalNoHidden = computeRelativeDps(parts.snapshotWithoutHiddenSkills, {
    ...context,
    isBoss: true,
    enemyPdrPct: 0,
    calibrationFactor: 1,
  });
  return evalNoHidden.relativeDps;
}

export function evaluateProxyCpDeltaPct(
  beforeState: CharacterState,
  afterState: CharacterState,
  context: CombatContext = {},
): number {
  const beforeCp = computeProxyCp(buildCharacterSnapshotParts(beforeState), context);
  const afterCp = computeProxyCp(buildCharacterSnapshotParts(afterState), context);
  if (beforeCp <= 0) return 0;
  return ((afterCp - beforeCp) / beforeCp) * 100;
}

export function reconcileCharacterState(
  state: CharacterState,
  context: CombatContext = {},
): ReconciledCharacter {
  const parts = buildCharacterSnapshotParts(state);
  const profile = getClassProfile(state.classId);
  const cpBaseline = computeProxyCp(parts, context);

  const calibrationFactor =
    state.observedStats?.combatPower && state.observedStats.combatPower > 0
      ? calibrateBaseline(parts.snapshotWithoutHiddenSkills, state.observedStats.combatPower, {
          ...context,
          isBoss: true,
          enemyPdrPct: 0,
        })
      : 1;

  const evalCtx: CombatContext = {
    isBoss: true,
    enemyPdrPct: 300,
    ...context,
    calibrationFactor,
  };

  const evaluation: DamageEvaluation = computeRelativeDps(parts.snapshot, evalCtx);
  const evalWithoutHidden = computeRelativeDps(
    parts.snapshotWithoutHiddenSkills,
    evalCtx,
  );
  const equivalences = computeStatEquivalences(parts.snapshot, evalCtx);

  const primaryStat = profile.primaryStats[0] ?? 'STR';
  const obs = state.observedStats;
  const obsPrimaryVal =
    primaryStat === 'STR'
      ? obs?.str
      : primaryStat === 'DEX'
        ? obs?.dex
        : primaryStat === 'INT'
          ? obs?.int
          : primaryStat === 'LUK'
            ? obs?.luk
            : obs?.hp;

  const baselineOffset = {
    primaryStatDelta:
      obsPrimaryVal !== undefined
        ? obsPrimaryVal - evaluation.statBreakdown.byStat[primaryStat]
        : 0,
    attackDelta:
      obs?.attack !== undefined
        ? obs.attack - evaluation.statBreakdown.effectiveAttack
        : 0,
    bossDmgDelta:
      obs?.bossDamagePct !== undefined
        ? obs.bossDamagePct - parts.totalComputedBossDmgPct
        : 0,
    critDmgDelta:
      obs?.critDamagePct !== undefined
        ? obs.critDamagePct - parts.totalComputedCritDmgPct
        : 0,
    iedDeltaPct:
      obs?.iedPct !== undefined ? obs.iedPct - evaluation.iedPct : 0,
  };

  const hiddenFdMultiplier = aggregateFinalDamageMultiplier(
    parts.activeEquipSkills.statDelta.addFinalDamageSources ?? [],
  );
  const hiddenQuanahFdPct =
    evalWithoutHidden.relativeDps > 0
      ? ((evaluation.relativeDps - evalWithoutHidden.relativeDps) /
          evalWithoutHidden.relativeDps) *
        100
      : (hiddenFdMultiplier - 1) * 100;

  return {
    snapshot: parts.snapshot,
    evaluation,
    equivalences,
    activeEquipSkills: parts.activeEquipSkills,
    baselineOffset,
    calibrationFactor,
    cpBaseline,
    hiddenQuanahFdPct,
  };
}

export function isEquipmentExpired(
  item: EquipmentItem,
  nowMs = Date.now(),
): boolean {
  if (!item.expiresAtIso) return false;
  const ms = Date.parse(item.expiresAtIso);
  return Number.isFinite(ms) && nowMs >= ms;
}

export function pruneExpiredEquipment(
  charState: CharacterState,
  nowMs = Date.now(),
): {
  readonly state: CharacterState;
  readonly removed: readonly EquipmentItem[];
} {
  const kept: EquipmentItem[] = [];
  const removed: EquipmentItem[] = [];
  for (const item of charState.equipped) {
    if (isEquipmentExpired(item, nowMs)) {
      removed.push(item);
    } else {
      kept.push(item);
    }
  }
  if (removed.length === 0) {
    return { state: charState, removed: [] };
  }
  return {
    state: { ...charState, equipped: kept },
    removed,
  };
}
