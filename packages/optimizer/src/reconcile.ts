import {
  QUANAH_MAPAE_MODULES,
  QUANAH_WORLD_BUFF,
  getClassProfile,
  inferBowBaseAttack,
  type ClassProfile,
  type StatType,
  type WeaponBowConversionInput,
} from '@maple-opt/rate-data';
import {
  aggregateIed,
  applyStatDelta,
  buildSnapshotFromStatWindow,
  calibrateBaseline,
  computeEffectiveStat,
  computeExactCombatPower,
  computeRelativeDps,
  computeStatEquivalences,
  type CharacterSnapshot,
  type CombatContext,
  type CombatPowerEvaluation,
  type DamageEvaluation,
  type StatDelta,
  type StatMap,
  type StatWindowInput,
} from '@maple-opt/damage-core';
import { getHeroicPassiveFdPct } from '@maple-opt/heroic-rules';
import type {
  CharacterState,
  EquipmentItem,
  ReconciledCharacter,
} from './types.ts';

const ALL_STAT_TYPES: readonly StatType[] = ['STR', 'DEX', 'INT', 'LUK', 'HP'];

function addIntoStatMap(target: Record<StatType, number>, src?: StatMap): void {
  if (!src) return;
  for (const s of ALL_STAT_TYPES) {
    target[s] += src[s] ?? 0;
  }
}

/**
 * Resolves the effective StatWindowInput by auto-wiring the equipped weapon's
 * Base/SF/Flame ATT into weaponConversion when not manually overridden.
 */
export function resolveEffectiveStatWindow(
  state: CharacterState,
): StatWindowInput | undefined {
  if (!state.statWindow) return undefined;
  const sw = state.statWindow;
  const equippedWeapon = state.equipped.find(
    (e) => e.slot === 'weapon' && e.gearRole !== 'drop',
  );

  let weaponConversion: WeaponBowConversionInput | undefined = sw.weaponConversion;
  if (!weaponConversion && equippedWeapon) {
    const wBase = equippedWeapon.baseWeaponAttack ?? equippedWeapon.baseAttack;
    weaponConversion = {
      itemLevel: equippedWeapon.itemLevel,
      stars: equippedWeapon.stars,
      weaponBaseAtt: wBase,
      weaponSfAtt: equippedWeapon.sfAttack,
      weaponFlameAtt: equippedWeapon.flameAttack,
      isFlameAdvantaged: equippedWeapon.isFlameAdvantaged,
      bowBaseAtt: inferBowBaseAttack(equippedWeapon.name, equippedWeapon.itemLevel),
    };
  }

  return {
    ...sw,
    classId: state.classId,
    level: state.level,
    serverMode: state.serverMode,
    weaponConversion,
  };
}

/**
 * Applies a marginal StatDelta directly onto a StatWindowInput so that simulated
 * multi-step budget roadmaps and "Mark Upgraded" actions accurately compound
 * diminishing returns on top of the Stat Window baseline.
 */
export function applyStatDeltaToStatWindow(
  sw: StatWindowInput,
  profile: ClassProfile,
  delta: StatDelta,
): StatWindowInput {
  const beforeSnap = buildSnapshotFromStatWindow(sw, profile);
  const afterSnap = applyStatDelta(beforeSnap, delta);
  const afterEff = computeEffectiveStat(afterSnap, profile);

  const primary = profile.primaryStats[0] ?? 'STR';
  const secondary = profile.secondaryStats[0];

  const mainStatPct = Math.max(
    0,
    sw.mainStatPct + (delta.statPct?.[primary] ?? 0),
  );
  const secondaryStatPct = Math.max(
    0,
    sw.secondaryStatPct + (secondary ? (delta.statPct?.[secondary] ?? 0) : 0),
  );
  const allStatPct = Math.max(0, sw.allStatPct + (delta.allStatPct ?? 0));
  const attackPct = Math.max(0, sw.attackPct + (delta.attackPct ?? 0));
  const nextIedPct = aggregateIed(afterSnap.iedSources) * 100;

  const nextBaseMain =
    sw.baseMainStat !== undefined
      ? sw.baseMainStat + (delta.scaledStat?.[primary] ?? 0)
      : undefined;
  const nextBaseSec =
    sw.baseSecondaryStat !== undefined
      ? sw.baseSecondaryStat + (secondary ? (delta.scaledStat?.[secondary] ?? 0) : 0)
      : undefined;
  const nextBaseAtt =
    sw.baseAttack !== undefined ? sw.baseAttack + (delta.attack ?? 0) : undefined;

  return {
    ...sw,
    str: Math.round(afterEff.byStat.STR),
    dex: Math.round(afterEff.byStat.DEX),
    int: Math.round(afterEff.byStat.INT),
    luk: Math.round(afterEff.byStat.LUK),
    hp: Math.round(afterEff.byStat.HP),
    baseMainStat: nextBaseMain,
    baseSecondaryStat: nextBaseSec,
    baseAttack: nextBaseAtt,
    mainStatPct,
    secondaryStatPct,
    allStatPct,
    attack: Math.round(afterEff.effectiveAttack),
    attackPct,
    damagePct: sw.damagePct + (delta.damagePct ?? 0),
    bossDamagePct: sw.bossDamagePct + (delta.bossDamagePct ?? 0),
    normalDamagePct: (sw.normalDamagePct ?? 0) + (delta.normalDamagePct ?? 0),
    critRatePct: sw.critRatePct + (delta.critRatePct ?? 0),
    critDamagePct: sw.critDamagePct + (delta.critDamagePct ?? 0),
    iedPct: nextIedPct,
    cdrHatSec: Math.max(0, (sw.cdrHatSec ?? 0) + (delta.cdrHatSec ?? 0)),
  };
}

export interface SnapshotBuildResult {
  readonly snapshot: CharacterSnapshot;
  readonly combatPowerEvaluation?: CombatPowerEvaluation;
  readonly anchoredToStatWindow: boolean;
  readonly totalComputedBossDmgPct: number;
  readonly totalComputedCritDmgPct: number;
}

export function buildCharacterSnapshotParts(
  state: CharacterState,
  context?: CombatContext,
): SnapshotBuildResult {
  const profile = getClassProfile(state.classId);
  const effectiveSw = resolveEffectiveStatWindow(state);

  if (effectiveSw) {
    const snapshot = buildSnapshotFromStatWindow(effectiveSw, profile, {
      includeCombatBuffs: true,
      isBoss: context?.isBoss,
    });
    const combatPowerEvaluation = computeExactCombatPower(effectiveSw, profile);
    return {
      snapshot,
      combatPowerEvaluation,
      anchoredToStatWindow: true,
      totalComputedBossDmgPct: snapshot.bossDamagePct,
      totalComputedCritDmgPct: snapshot.critDamagePct,
    };
  }

  // Fallback sum-of-parts path for states without a StatWindowInput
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

  for (const item of state.equipped) {
    if (item.gearRole === 'drop' || item.gearRole === 'mobbing') continue;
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
  }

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
  } else {
    finalDamageSources.push(getHeroicPassiveFdPct(state.level));
  }

  const snapshot: CharacterSnapshot = {
    classId: state.classId,
    level: state.level,
    scaledStat,
    unaffectedStat,
    statPct,
    allStatPct,
    attack,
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

  return {
    snapshot,
    anchoredToStatWindow: false,
    totalComputedBossDmgPct: snapshot.bossDamagePct + profile.innateBossDmgPct,
    totalComputedCritDmgPct: snapshot.critDamagePct + profile.innateCritDmgPct,
  };
}

export function buildCharacterSnapshotFromState(state: CharacterState): CharacterSnapshot {
  return buildCharacterSnapshotParts(state).snapshot;
}

export function computeProxyCp(
  parts: SnapshotBuildResult,
  context: CombatContext = {},
): number {
  if (parts.combatPowerEvaluation) {
    return parts.combatPowerEvaluation.combatPower;
  }
  const evalNoPdr = computeRelativeDps(parts.snapshot, {
    ...context,
    isBoss: true,
    enemyPdrPct: 0,
    calibrationFactor: 1,
  });
  return evalNoPdr.relativeDps;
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
  const parts = buildCharacterSnapshotParts(state, context);
  const profile = getClassProfile(state.classId);
  const cpBaseline = computeProxyCp(parts, context);

  const observedCp =
    state.statWindow?.observedCombatPower ?? state.observedStats?.combatPower;
  const calibrationFactor =
    !parts.anchoredToStatWindow && observedCp && observedCp > 0
      ? calibrateBaseline(parts.snapshot, observedCp, {
          ...context,
          isBoss: true,
          enemyPdrPct: 0,
        })
      : 1;

  const evalCtx: CombatContext = {
    isBoss: true,
    enemyPdrPct: state.serverMode === 'heroic' ? 380 : 300,
    ...context,
    calibrationFactor,
  };

  const evaluation: DamageEvaluation = computeRelativeDps(parts.snapshot, evalCtx);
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

  const baselineOffset = parts.anchoredToStatWindow
    ? {
        primaryStatDelta: 0,
        attackDelta: 0,
        bossDmgDelta: 0,
        critDmgDelta: 0,
        iedDeltaPct: 0,
      }
    : {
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

  return {
    snapshot: parts.snapshot,
    evaluation,
    equivalences,
    combatPowerEvaluation: parts.combatPowerEvaluation,
    anchoredToStatWindow: parts.anchoredToStatWindow,
    baselineOffset,
    calibrationFactor,
    cpBaseline,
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
