import { getClassProfile } from '@maple-opt/rate-data';
import type { ClassProfile, StatType } from '@maple-opt/rate-data';
import type {
  CharacterSnapshot,
  CombatContext,
  DamageEvaluation,
  EffectiveStatBreakdown,
  StatDelta,
  StatEquivalences,
  StatMap,
} from './types.ts';

const ALL_STAT_TYPES: readonly StatType[] = ['STR', 'DEX', 'INT', 'LUK', 'HP'];
const EPS = 1e-9;

export function aggregateIed(sources: readonly number[]): number {
  let missFraction = 1;
  for (const s of sources) {
    const clamped = Math.max(0, Math.min(100, s));
    missFraction *= 1 - clamped / 100;
  }
  return 1 - missFraction;
}

export function aggregateFinalDamageMultiplier(sources: readonly number[]): number {
  let mult = 1;
  for (const f of sources) {
    mult *= Math.max(0, 1 + f / 100);
  }
  return mult;
}

export function computeEffectiveStat(
  snapshot: CharacterSnapshot,
  classProfile: ClassProfile,
): EffectiveStatBreakdown {
  const jewelsScale = snapshot.jewelsAffectedByStatPct ?? true;
  const allStatPct = snapshot.allStatPct ?? 0;

  const byStat: Record<StatType, number> = {
    STR: 0,
    DEX: 0,
    INT: 0,
    LUK: 0,
    HP: 0,
  };

  for (const stat of ALL_STAT_TYPES) {
    const scaledBase = snapshot.scaledStat[stat] ?? 0;
    const unaffectedBase = snapshot.unaffectedStat[stat] ?? 0;
    const jewelBase = snapshot.jewelFlatStat?.[stat] ?? 0;
    const jewelScaled = jewelsScale ? jewelBase : 0;
    const jewelUnaffected = jewelsScale ? 0 : jewelBase;
    const pctBonus = (snapshot.statPct[stat] ?? 0) + (stat === 'HP' ? 0 : allStatPct);

    byStat[stat] =
      (scaledBase + jewelScaled) * (1 + pctBonus / 100) +
      unaffectedBase +
      jewelUnaffected;
  }

  let primaryStatTotal = 0;
  for (const stat of classProfile.primaryStats) {
    primaryStatTotal += byStat[stat];
  }

  let secondaryStatTotal = 0;
  for (const stat of classProfile.secondaryStats) {
    secondaryStatTotal += byStat[stat];
  }

  let statFactor: number;
  switch (classProfile.statModel) {
    case 'standard':
    case 'dual_secondary': {
      statFactor = 4 * primaryStatTotal + secondaryStatTotal;
      break;
    }
    case 'xenon': {
      statFactor = 3.5 * primaryStatTotal + secondaryStatTotal;
      break;
    }
    case 'demon_avenger': {
      const effHp = byStat.HP;
      const pureHp = Math.max(0, Math.min(snapshot.pureHp ?? 0, effHp));
      statFactor =
        pureHp / 3.5 +
        (0.8 * Math.max(0, effHp - pureHp)) / 3.5 +
        secondaryStatTotal;
      break;
    }
  }

  const attackBase = snapshot.attack + (snapshot.jewelAttack ?? 0);
  const unaffectedAttack = snapshot.unaffectedAttack ?? 0;
  const effectiveAttack = attackBase * (1 + snapshot.attackPct / 100) + unaffectedAttack;

  return {
    byStat,
    primaryStatTotal,
    secondaryStatTotal,
    statFactor,
    effectiveAttack,
  };
}

export function computeRelativeDps(
  snapshot: CharacterSnapshot,
  context: CombatContext = {},
): DamageEvaluation {
  const profile = context.classProfile ?? getClassProfile(snapshot.classId);
  const includeInnate =
    context.includeInnateClassStats ?? snapshot.includeInnateClassStats ?? false;
  const isBoss = context.isBoss ?? true;
  const enemyPdrPct = context.enemyPdrPct ?? (isBoss ? 300 : 0);

  const statBreakdown = computeEffectiveStat(snapshot, profile);

  const masteryPct = Math.max(
    0,
    Math.min(100, snapshot.masteryPct ?? profile.baseMasteryPct),
  );
  const masteryMultiplier = (masteryPct / 100 + 1) / 2;

  const dmgPct = snapshot.damagePct + (includeInnate ? profile.innateDmgPct : 0);
  const bossPct = snapshot.bossDamagePct + (includeInnate ? profile.innateBossDmgPct : 0);
  const normalPct = snapshot.normalDamagePct ?? 0;
  const damageMultiplier = Math.max(
    0,
    1 + (dmgPct + (isBoss ? bossPct : normalPct)) / 100,
  );

  const rawCritRate =
    snapshot.critRatePct + (includeInnate ? profile.innateCritRatePct : 0);
  const cr = Math.max(0, Math.min(100, rawCritRate)) / 100;
  const cd =
    snapshot.critDamagePct + (includeInnate ? profile.innateCritDmgPct : 0);
  const critMultiplier = (1 - cr) + cr * (1.35 + cd / 100);

  const iedSources = includeInnate
    ? [...snapshot.iedSources, ...profile.innateIedSources]
    : snapshot.iedSources;
  const totalIed = aggregateIed(iedSources);
  const pdrMultiplier = Math.max(0, 1 - (enemyPdrPct / 100) * (1 - totalIed));

  const fdSources: number[] = [...snapshot.finalDamageSources];
  if (includeInnate && profile.innateFinalDmgPct !== 0) {
    fdSources.push(profile.innateFinalDmgPct);
  }
  if (context.externalFinalDamagePct !== undefined && context.externalFinalDamagePct !== 0) {
    fdSources.push(context.externalFinalDamagePct);
  }
  if (context.externalFinalDamageSources) {
    for (const s of context.externalFinalDamageSources) {
      fdSources.push(s);
    }
  }
  const finalDamageMultiplier = aggregateFinalDamageMultiplier(fdSources);

  const cdrHatSec = Math.max(0, snapshot.cdrHatSec ?? 0);
  const cdrHatMultiplier = 1 + (cdrHatSec * profile.cdrHatFdPerSecPct) / 100;

  const uncalibratedDps =
    profile.weaponMultiplier *
    Math.max(0, statBreakdown.statFactor) *
    (Math.max(0, statBreakdown.effectiveAttack) / 100) *
    masteryMultiplier *
    damageMultiplier *
    critMultiplier *
    pdrMultiplier *
    finalDamageMultiplier *
    cdrHatMultiplier;

  const calibrationFactor = context.calibrationFactor ?? 1;

  return {
    relativeDps: uncalibratedDps * calibrationFactor,
    uncalibratedDps,
    statBreakdown,
    weaponMultiplier: profile.weaponMultiplier,
    masteryMultiplier,
    damageMultiplier,
    critMultiplier,
    iedFraction: totalIed,
    iedPct: totalIed * 100,
    pdrMultiplier,
    finalDamageMultiplier,
    cdrHatMultiplier,
  };
}

function mergeStatMaps(base: StatMap | undefined, delta: StatMap | undefined): StatMap {
  if (!delta) {
    return base ? { ...base } : {};
  }
  const out: Record<string, number> = base ? { ...base } : {};
  for (const stat of ALL_STAT_TYPES) {
    const dv = delta[stat];
    if (dv !== undefined && dv !== 0) {
      out[stat] = (out[stat] ?? 0) + dv;
    }
  }
  return out;
}

function updateMultiplicativeFdSources(
  base: readonly number[],
  toRemove: readonly number[] | undefined,
  toAdd: readonly number[] | undefined,
): number[] {
  const next = [...base];
  if (toRemove) {
    for (const rem of toRemove) {
      const idx = next.findIndex((x) => Math.abs(x - rem) <= EPS);
      if (idx !== -1) {
        next.splice(idx, 1);
      } else {
        const denom = 1 + rem / 100;
        if (denom > EPS) {
          next.push((1 / denom - 1) * 100);
        }
      }
    }
  }
  if (toAdd) {
    for (const add of toAdd) {
      next.push(add);
    }
  }
  return next;
}

function updateMultiplicativeIedSources(
  base: readonly number[],
  toRemove: readonly number[] | undefined,
  toAdd: readonly number[] | undefined,
): number[] {
  let next = [...base];
  if (toRemove) {
    for (const rem of toRemove) {
      const idx = next.findIndex((x) => Math.abs(x - rem) <= EPS);
      if (idx !== -1) {
        next.splice(idx, 1);
      } else {
        const clampedRem = Math.max(0, Math.min(100, rem));
        const denom = 1 - clampedRem / 100;
        // Guard against 100% IED division by zero
        if (denom > EPS) {
          const currentMiss = 1 - aggregateIed(next);
          const adjustedMiss = Math.max(0, Math.min(1, currentMiss / denom));
          next = adjustedMiss < 1 ? [(1 - adjustedMiss) * 100] : [];
        }
      }
    }
  }
  if (toAdd) {
    for (const add of toAdd) {
      next.push(add);
    }
  }
  return next;
}

export function applyStatDelta(
  snapshot: CharacterSnapshot,
  delta: StatDelta,
): CharacterSnapshot {
  return {
    ...snapshot,
    scaledStat: mergeStatMaps(snapshot.scaledStat, delta.scaledStat),
    unaffectedStat: mergeStatMaps(snapshot.unaffectedStat, delta.unaffectedStat),
    jewelFlatStat:
      snapshot.jewelFlatStat || delta.jewelFlatStat
        ? mergeStatMaps(snapshot.jewelFlatStat, delta.jewelFlatStat)
        : undefined,
    statPct: mergeStatMaps(snapshot.statPct, delta.statPct),
    allStatPct: (snapshot.allStatPct ?? 0) + (delta.allStatPct ?? 0),
    attack: snapshot.attack + (delta.attack ?? 0),
    unaffectedAttack: (snapshot.unaffectedAttack ?? 0) + (delta.unaffectedAttack ?? 0),
    jewelAttack: (snapshot.jewelAttack ?? 0) + (delta.jewelAttack ?? 0),
    attackPct: snapshot.attackPct + (delta.attackPct ?? 0),
    damagePct: snapshot.damagePct + (delta.damagePct ?? 0),
    bossDamagePct: snapshot.bossDamagePct + (delta.bossDamagePct ?? 0),
    normalDamagePct: (snapshot.normalDamagePct ?? 0) + (delta.normalDamagePct ?? 0),
    finalDamageSources: updateMultiplicativeFdSources(
      snapshot.finalDamageSources,
      delta.removeFinalDamageSources,
      delta.addFinalDamageSources,
    ),
    iedSources: updateMultiplicativeIedSources(
      snapshot.iedSources,
      delta.removeIedSources,
      delta.addIedSources,
    ),
    critRatePct: snapshot.critRatePct + (delta.critRatePct ?? 0),
    critDamagePct: snapshot.critDamagePct + (delta.critDamagePct ?? 0),
    cdrHatSec: Math.max(0, (snapshot.cdrHatSec ?? 0) + (delta.cdrHatSec ?? 0)),
  };
}

export function computeFinalDamageGainPct(
  beforeSnapshot: CharacterSnapshot,
  afterSnapshot: CharacterSnapshot,
  context: CombatContext = {},
): number {
  const before = computeRelativeDps(beforeSnapshot, context);
  const after = computeRelativeDps(afterSnapshot, context);
  if (before.relativeDps <= 0) {
    return after.relativeDps > 0 ? Infinity : 0;
  }
  return ((after.relativeDps - before.relativeDps) / before.relativeDps) * 100;
}

export function calibrateBaseline(
  snapshot: CharacterSnapshot,
  observedPower: number,
  context: CombatContext = {},
): number {
  const base = computeRelativeDps(snapshot, { ...context, calibrationFactor: 1 });
  if (base.relativeDps <= 0 || observedPower <= 0) {
    return 1;
  }
  return observedPower / base.relativeDps;
}

export function computeStatEquivalences(
  snapshot: CharacterSnapshot,
  context: CombatContext = {},
): StatEquivalences {
  const profile = context.classProfile ?? getClassProfile(snapshot.classId);
  const primaryStat = profile.primaryStats[0] ?? 'STR';
  const baseEval = computeRelativeDps(snapshot, context);
  const baseDps = baseEval.relativeDps;

  const gainFor = (delta: StatDelta): number => {
    if (baseDps <= 0) return 0;
    const nextEval = computeRelativeDps(applyStatDelta(snapshot, delta), context);
    return ((nextEval.relativeDps - baseDps) / baseDps) * 100;
  };

  // Scale small units up to 10/100 where helpful for floating-point stability
  const primaryScaleProbe = primaryStat === 'HP' ? 100 : 10;
  const secondaryStat = profile.secondaryStats[0];
  const fdPctPer1ScaledPrimaryStat =
    gainFor({ scaledStat: { [primaryStat]: primaryScaleProbe } }) / primaryScaleProbe;
  const fdPctPer1ScaledSecondaryStat = secondaryStat
    ? gainFor({ scaledStat: { [secondaryStat]: 10 } }) / 10
    : 0;
  const fdPctPer1UnaffectedPrimaryStat =
    gainFor({ unaffectedStat: { [primaryStat]: primaryScaleProbe } }) / primaryScaleProbe;
  const fdPctPer1PctPrimaryStat = gainFor({ statPct: { [primaryStat]: 1 } });
  const fdPctPer1PctAllStat = gainFor({ allStatPct: 1 });
  const fdPctPer1Attack = gainFor({ attack: 1 });
  const fdPctPer1PctAttack = gainFor({ attackPct: 1 });
  const fdPctPer1PctBossOrDamage = gainFor({ damagePct: 1 });
  const fdPctPer1PctCritDamage = gainFor({ critDamagePct: 1 });
  const fdPctPer30PctIedSource = gainFor({ addIedSources: [30] });
  const fdPctPer1SecCdrHat = gainFor({ cdrHatSec: 1 });

  const jewelsScale = snapshot.jewelsAffectedByStatPct ?? true;
  const jewelProbeFdPer1 = jewelsScale
    ? fdPctPer1ScaledPrimaryStat
    : fdPctPer1UnaffectedPrimaryStat;

  const toPrimaryEq = (fdPerUnit: number): number =>
    fdPctPer1ScaledPrimaryStat > 0 ? fdPerUnit / fdPctPer1ScaledPrimaryStat : 0;

  return {
    primaryStat,
    fdPctPer1ScaledPrimaryStat,
    fdPctPer1ScaledSecondaryStat,
    fdPctPer1UnaffectedPrimaryStat,
    fdPctPer1PctPrimaryStat,
    fdPctPer1PctAllStat,
    fdPctPer1Attack,
    fdPctPer1PctAttack,
    fdPctPer1PctBossOrDamage,
    fdPctPer1PctCritDamage,
    fdPctPer30PctIedSource,
    fdPctPer1SecCdrHat,
    secondaryStatInScaledPrimaryStat: toPrimaryEq(fdPctPer1ScaledSecondaryStat),
    attackInScaledPrimaryStat: toPrimaryEq(fdPctPer1Attack),
    pctAttackInScaledPrimaryStat: toPrimaryEq(fdPctPer1PctAttack),
    pctPrimaryStatInScaledPrimaryStat: toPrimaryEq(fdPctPer1PctPrimaryStat),
    pctAllStatInScaledPrimaryStat: toPrimaryEq(fdPctPer1PctAllStat),
    pctBossOrDamageInScaledPrimaryStat: toPrimaryEq(fdPctPer1PctBossOrDamage),
    pctCritDamageInScaledPrimaryStat: toPrimaryEq(fdPctPer1PctCritDamage),
    unaffectedStatInScaledPrimaryStat: toPrimaryEq(fdPctPer1UnaffectedPrimaryStat),
    jewelFlatStatInScaledPrimaryStat: toPrimaryEq(jewelProbeFdPer1),
    scaledPrimaryStatPer1PctFd:
      fdPctPer1ScaledPrimaryStat > 0 ? 1 / fdPctPer1ScaledPrimaryStat : Infinity,
    attackPer1PctFd: fdPctPer1Attack > 0 ? 1 / fdPctPer1Attack : Infinity,
  };
}
