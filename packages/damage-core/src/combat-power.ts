import {
  computeWeaponBowConversion,
  getClassProfile,
  type ClassProfile,
  type StatType,
  type WeaponBowConversionInput,
  type WeaponBowConversionResult,
} from '@maple-opt/rate-data';
import { applyStatDelta } from './calculator.ts';
import type { CharacterSnapshot, StatDelta, StatMap } from './types.ts';

/**
 * Temporary Bossing Doping / Consumables & Guild Skills (MapleScouter-style).
 * Users enter their Stat Window with DCO + DSE + sustained class buffs already active in-game;
 * these toggles layer temporary bossing consumables/Guild Skills onto DPS & Upgrade Advisor only
 * (ignored by Combat Power, matching in-game CP).
 */
export interface CombatBuffsConfig {
  /** Master toggle: apply bossing doping/buffs to DPS & Upgrade Advisor. */
  readonly enabled?: boolean;
  /** Noblesse Guild Skills (15/15/15): +30% Boss Damage, +30% Damage, +30% Crit Damage (Bossing only). */
  readonly guildSkills?: boolean;
  /** Sparkling Red Star / Boss Rush Potion: +20% Boss Damage (Bossing only). */
  readonly bossRushPotion?: boolean;
  /** Guild Blessing: +30 Base ATT/MATT. */
  readonly guildBlessing?: boolean;
  /** MVP Superpower Buff: +30 Base ATT/MATT. */
  readonly mvpSuperpower?: boolean;
  /** Monster Park Red/Blue Potion: +30 Base ATT/MATT. */
  readonly monsterParkPotion?: boolean;
  /** Echo of Hero: +4% ATT/MATT. */
  readonly echoOfHero?: boolean;
  /** Legacy/optional Decent Sharp Eyes (+10% Crit Rate, +8% Crit Damage) for unbuffed imports. */
  readonly decentSharpEyes?: boolean;
  /** Extra custom doping / event / Hyper Stat deltas. */
  readonly flatMainStat?: number;
  readonly flatAttack?: number;
  readonly attackPct?: number;
  readonly damagePct?: number;
  readonly bossDamagePct?: number;
  readonly critRatePct?: number;
  readonly critDamagePct?: number;
  readonly extraIedSources?: readonly number[];
}

/**
 * Verified sustained self-buffs for Erel Light (DSE + DCO + Erel active/toggle buffs),
 * kept exported for backward compatibility / unbuffed snapshot comparisons.
 */
export const EREL_SUSTAINED_COMBAT_BUFFS: CombatBuffsConfig = {
  enabled: true,
  decentSharpEyes: true,
  guildSkills: false,
  flatMainStat: 58,
  flatAttack: 55,
  attackPct: 0,
  damagePct: 31,
  bossDamagePct: 0,
  critRatePct: 11,
  critDamagePct: 4,
};

export function resolveCombatBuffsDelta(
  buffs: CombatBuffsConfig | undefined,
  profile: ClassProfile,
  options: { readonly isBoss?: boolean } = {},
): StatDelta {
  if (!buffs?.enabled) return {};

  const primary = profile.primaryStats[0] ?? 'STR';
  const isBoss = options.isBoss !== false;

  const flatMain = buffs.flatMainStat ?? 0;
  const flatAttack =
    (buffs.flatAttack ?? 0) +
    (buffs.guildBlessing ? 30 : 0) +
    (buffs.mvpSuperpower ? 30 : 0) +
    (buffs.monsterParkPotion ? 30 : 0);
  const attackPct = (buffs.attackPct ?? 0) + (buffs.echoOfHero ? 4 : 0);
  const damagePct =
    (buffs.damagePct ?? 0) + (buffs.guildSkills && isBoss ? 30 : 0);
  const bossDamagePct =
    (buffs.bossDamagePct ?? 0) +
    (buffs.guildSkills && isBoss ? 30 : 0) +
    (buffs.bossRushPotion && isBoss ? 20 : 0);
  const critRatePct =
    (buffs.critRatePct ?? 0) + (buffs.decentSharpEyes ? 10 : 0);
  const critDamagePct =
    (buffs.critDamagePct ?? 0) +
    (buffs.decentSharpEyes ? 8 : 0) +
    (buffs.guildSkills && isBoss ? 30 : 0);

  return {
    unaffectedStat: flatMain !== 0 ? { [primary]: flatMain } : undefined,
    attack: flatAttack !== 0 ? flatAttack : undefined,
    attackPct: attackPct !== 0 ? attackPct : undefined,
    damagePct: damagePct !== 0 ? damagePct : undefined,
    bossDamagePct: bossDamagePct !== 0 ? bossDamagePct : undefined,
    critRatePct: critRatePct !== 0 ? critRatePct : undefined,
    critDamagePct: critDamagePct !== 0 ? critDamagePct : undefined,
    addIedSources:
      buffs.extraIedSources && buffs.extraIedSources.length > 0
        ? buffs.extraIedSources
        : undefined,
  };
}

export interface StatWindowInput {
  readonly classId: string;
  readonly level: number;
  readonly serverMode: 'quanah' | 'heroic';

  // Observed in-game values for exact 1:1 verification
  readonly observedCombatPower?: number;
  readonly observedMaxDamageRange?: number;

  // Displayed Stat Window totals (full combat state, including Skills/Passives/Events)
  readonly str: number;
  readonly dex: number;
  readonly int: number;
  readonly luk: number;
  readonly hp: number;

  // Stat % & Unaffected (Final) Stat split for accurate marginal %Stat / %AllStat / Flat Stat derivatives
  readonly mainStatPct: number;
  readonly secondaryStatPct: number;
  readonly allStatPct: number;
  readonly unaffectedMainStat: number;
  readonly unaffectedSecondaryStat: number;
  readonly unaffectedHp?: number;
  readonly pureHp?: number;

  // Attack / Damage / Crit / IED / FD as displayed in the Stat Window
  readonly attack: number;
  readonly attackPct: number;
  readonly damagePct: number;
  readonly bossDamagePct: number;
  readonly normalDamagePct?: number;
  readonly critRatePct: number;
  readonly critDamagePct: number;
  readonly iedPct: number;
  readonly finalDamagePct: number;
  readonly cdrHatSec?: number;

  // Optional exact [Applied Value] -> Base Value from hovering STR/DEX/ATT in-game
  // (eliminates floor-inversion rounding drift and allows direct pre-% Skill Base subtraction)
  readonly baseMainStat?: number;
  readonly baseSecondaryStat?: number;
  readonly baseAttack?: number;

  // Skill & Consumable exclusions for Combat Power (from hovering each Stat Window row)
  /** Pre-% [Base Value] -> Skills line (e.g. 514 STR). Preferred over post-% excludedSkillMainStat. */
  readonly excludedSkillBaseMainStat?: number;
  /** Pre-% [Base Value] -> Skills line for secondary stat (e.g. 231 DEX). */
  readonly excludedSkillBaseSecondaryStat?: number;
  /** Excluded [% Value] -> Skills line for main stat %, if any. */
  readonly excludedSkillMainStatPct?: number;
  /** Excluded [% Value] -> Skills line for secondary stat %, if any. */
  readonly excludedSkillSecondaryStatPct?: number;
  /** Excluded [% Value Not Applied] -> Skills/Event line for final main stat, if any. */
  readonly excludedSkillUnaffectedMainStat?: number;
  /** Excluded [% Value Not Applied] -> Skills/Event line for final secondary stat, if any. */
  readonly excludedSkillUnaffectedSecondaryStat?: number;

  /** Legacy post-% Skill exclusion for main stat (used only when excludedSkillBaseMainStat is omitted). */
  readonly excludedSkillMainStat?: number;
  /** Legacy post-% Skill exclusion for secondary stat (used only when excludedSkillBaseSecondaryStat is omitted). */
  readonly excludedSkillSecondaryStat?: number;
  readonly excludedSkillTertiaryStat?: number;
  readonly excludedSkillFlatAttack?: number;
  readonly excludedSkillAttackPct?: number;
  readonly excludedSkillDamagePct?: number;
  readonly excludedSkillBossDamagePct?: number;
  readonly excludedSkillCritDamagePct?: number;

  /**
   * Direct CP-eligible Final Damage % (e.g. 45 for Heroic Lv. 250+ passive, 59.5 with Genesis Tanadian Ruin, 0 for Interactive).
   * If omitted and excludedSkillFdSources is supplied, derived by dividing them out of finalDamagePct.
   */
  readonly cpFinalDamagePct?: number;
  /** Whether the character has liberated a Genesis Weapon (Tanadian Ruin +10% FD counts in Combat Power). */
  readonly genesisLiberated?: boolean;
  readonly excludedSkillFdSources?: readonly number[];

  // Optional direct CP-eligible overrides if user already read exact CP totals
  readonly cpMainStatOverride?: number;
  readonly cpSecondaryStatOverride?: number;
  readonly cpEffectiveAttackOverride?: number;

  // Weapon normalization ("Bow conversion") & weapon constant ratio
  readonly weaponConversion?: WeaponBowConversionInput;
  readonly weaponConstantRatio?: number;
  readonly specialClassCpConstant?: number;

  /** Active/toggle combat buffs (DSE, DCO, class buffs, Guild Skills) applied to DPS/Advisor only. */
  readonly combatBuffs?: CombatBuffsConfig;
}

export interface CombatPowerDiagnostics {
  readonly observedCombatPower: number;
  readonly computedCombatPower: number;
  /** Exact integer difference: computed - observed (0 = exact to the ones place). */
  readonly diff: number;
  readonly pctDiff: number;
  readonly isExactMatch: boolean;
  /** How much effective CP ATT change would close the gap (negative = computed is too high). */
  readonly impliedEffectiveAttDelta: number;
  /** How much CP Main Stat change would close the gap. */
  readonly impliedMainStatDelta: number;
  /** How much Damage%/Boss% change would close the gap. */
  readonly impliedDmgOrBossPctDelta: number;
  /** How much Crit Damage% change would close the gap. */
  readonly impliedCritDmgPctDelta: number;
  /** Ratio observed / computed (helpful to spot missing FD multipliers like 1.45× Heroic passive). */
  readonly observedToComputedRatio: number;
}

export interface CombatPowerEvaluation {
  /** Exact integer Combat Power (floored to the ones place). */
  readonly combatPower: number;
  /** Unfloored Combat Power prior to final Math.floor. */
  readonly combatPowerRaw: number;
  /** Exact integer Max Damage Range computed from displayed Stat Window totals. */
  readonly maxDamageRange: number;
  readonly maxDamageRangeDiff?: number;

  // Term-by-term Combat Power breakdown
  readonly cpMainStat: number;
  readonly cpSecondaryStat: number;
  readonly cpTertiaryStat: number;
  readonly cpStatFactor: number;
  readonly cpRawFlatAttack: number;
  readonly cpBowAttDelta: number;
  readonly cpAttackPct: number;
  readonly cpEffectiveAttack: number;
  readonly cpDamagePct: number;
  readonly cpBossDamagePct: number;
  readonly cpDamageMultiplier: number;
  readonly cpFinalDamageMultiplier: number;
  readonly cpFinalDamagePct: number;
  readonly cpCritDamagePct: number;
  readonly cpCritMultiplier: number;
  readonly weaponConstantRatio: number;
  readonly specialClassCpConstant: number;
  readonly bowConversion?: WeaponBowConversionResult;
  readonly diagnostics?: CombatPowerDiagnostics;
}

function getStatValueFromWindow(sw: StatWindowInput, stat: StatType): number {
  switch (stat) {
    case 'STR':
      return sw.str;
    case 'DEX':
      return sw.dex;
    case 'INT':
      return sw.int;
    case 'LUK':
      return sw.luk;
    case 'HP':
      return sw.hp;
  }
}

export function getDefaultCpFinalDamagePct(
  serverMode: 'quanah' | 'heroic',
  level: number,
  genesisLiberated = false,
): number {
  // GMS Heroic applies the Heroic Passive FD% tier to Combat Power.
  // Event World: Quanah does NOT include the Heroic passive FD% in Combat Power (0% base);
  // liberated Genesis Weapons include Tanadian Ruin (+10% FD, multiplicative) in both worlds.
  let basePct = 0;
  if (serverMode === 'heroic') {
    if (level >= 250) basePct = 45;
    else if (level >= 200) basePct = 35;
    else if (level >= 150) basePct = 25;
    else if (level >= 100) basePct = 20;
    else basePct = 15;
  }
  if (!genesisLiberated) return basePct;
  return Number((((1 + basePct / 100) * 1.1 - 1) * 100).toFixed(4));
}

function computeCpStatFactor(
  profile: ClassProfile,
  mainStat: number,
  secStat: number,
  tertStat: number,
  pureHp?: number,
): number {
  switch (profile.statModel) {
    case 'standard':
      return 4 * mainStat + secStat;
    case 'dual_secondary':
      return 4 * mainStat + secStat + tertStat;
    case 'xenon':
      return Math.floor(3.5 * (mainStat + secStat + tertStat));
    case 'demon_avenger': {
      const pHp = Math.max(0, Math.min(pureHp ?? 0, mainStat));
      return Math.floor(pHp / 3.5) + Math.floor((0.8 * Math.max(0, mainStat - pHp)) / 3.5) + secStat;
    }
  }
}

/**
 * Computes exact MapleStory Combat Power (to the ones place) and Max Damage Range
 * directly from the Character Stat Window & hover breakdowns.
 */
export function computeExactCombatPower(
  input: StatWindowInput,
  classProfileOverride?: ClassProfile,
): CombatPowerEvaluation {
  const profile = classProfileOverride ?? getClassProfile(input.classId);

  // 1. Displayed stats for Damage Range
  const primaryStats = profile.primaryStats;
  const secondaryStats = profile.secondaryStats;
  const displayedMain = primaryStats.reduce(
    (sum, s) => sum + getStatValueFromWindow(input, s),
    0,
  );
  const displayedSec = secondaryStats[0]
    ? getStatValueFromWindow(input, secondaryStats[0])
    : 0;
  const displayedTert = secondaryStats[1]
    ? getStatValueFromWindow(input, secondaryStats[1])
    : 0;

  const displayedStatFactor =
    profile.statModel === 'xenon'
      ? 3.5 * displayedMain
      : profile.statModel === 'demon_avenger'
        ? (() => {
            const pHp = Math.max(0, Math.min(input.pureHp ?? 0, displayedMain));
            return (
              Math.floor(pHp / 3.5) +
              Math.floor((0.8 * Math.max(0, displayedMain - pHp)) / 3.5) +
              displayedSec
            );
          })()
        : 4 * displayedMain + displayedSec + displayedTert;

  const maxDamageRange = Math.floor(
    0.01 *
      profile.weaponMultiplier *
      displayedStatFactor *
      Math.max(0, input.attack) *
      (1 + input.damagePct / 100) *
      (1 + input.finalDamagePct / 100) +
      1e-9,
  );

  // 2. Combat Power Stat Factor (excluding skill/consumable stat boosts)
  const isHpPrimary = profile.primaryStats[0] === 'HP';
  const totalMainPct = isHpPrimary
    ? Math.max(0, input.mainStatPct)
    : Math.max(0, input.mainStatPct + input.allStatPct);
  const totalSecPct = Math.max(0, input.secondaryStatPct + input.allStatPct);

  const usesBaseMainExclusion =
    input.excludedSkillBaseMainStat !== undefined ||
    input.excludedSkillMainStatPct !== undefined ||
    input.excludedSkillUnaffectedMainStat !== undefined;

  let cpMainStat: number;
  if (input.cpMainStatOverride !== undefined) {
    cpMainStat = input.cpMainStatOverride;
  } else if (usesBaseMainExclusion) {
    const baseMain =
      input.baseMainStat !== undefined
        ? input.baseMainStat
        : Math.max(0, displayedMain - input.unaffectedMainStat) /
          Math.max(1e-6, 1 + totalMainPct / 100);
    const cpBaseMain = Math.max(0, baseMain - (input.excludedSkillBaseMainStat ?? 0));
    const cpMainPct = Math.max(0, totalMainPct - (input.excludedSkillMainStatPct ?? 0));
    const cpUnafMain = Math.max(
      0,
      input.unaffectedMainStat - (input.excludedSkillUnaffectedMainStat ?? 0),
    );
    cpMainStat = Math.floor(cpBaseMain * (1 + cpMainPct / 100) + 1e-9) + cpUnafMain;
  } else {
    cpMainStat = Math.max(0, displayedMain - (input.excludedSkillMainStat ?? 0));
  }

  const usesBaseSecExclusion =
    input.excludedSkillBaseSecondaryStat !== undefined ||
    input.excludedSkillSecondaryStatPct !== undefined ||
    input.excludedSkillUnaffectedSecondaryStat !== undefined;

  let cpSecondaryStat: number;
  if (input.cpSecondaryStatOverride !== undefined) {
    cpSecondaryStat = input.cpSecondaryStatOverride;
  } else if (usesBaseSecExclusion) {
    const baseSec =
      input.baseSecondaryStat !== undefined
        ? input.baseSecondaryStat
        : Math.max(0, displayedSec - input.unaffectedSecondaryStat) /
          Math.max(1e-6, 1 + totalSecPct / 100);
    const cpBaseSec = Math.max(0, baseSec - (input.excludedSkillBaseSecondaryStat ?? 0));
    const cpSecPct = Math.max(0, totalSecPct - (input.excludedSkillSecondaryStatPct ?? 0));
    const cpUnafSec = Math.max(
      0,
      input.unaffectedSecondaryStat - (input.excludedSkillUnaffectedSecondaryStat ?? 0),
    );
    cpSecondaryStat = Math.floor(cpBaseSec * (1 + cpSecPct / 100) + 1e-9) + cpUnafSec;
  } else {
    cpSecondaryStat = Math.max(0, displayedSec - (input.excludedSkillSecondaryStat ?? 0));
  }

  const cpTertiaryStat = Math.max(
    0,
    displayedTert - (input.excludedSkillTertiaryStat ?? 0),
  );

  const cpStatFactor =
    profile.statModel === 'xenon'
      ? Math.floor(
          3.5 *
            Math.max(
              0,
              input.str +
                input.dex +
                input.luk -
                (input.excludedSkillMainStat ?? 0) -
                (input.excludedSkillSecondaryStat ?? 0) -
                (input.excludedSkillTertiaryStat ?? 0),
            ) +
            1e-9,
        )
      : computeCpStatFactor(profile, cpMainStat, cpSecondaryStat, cpTertiaryStat, input.pureHp);

  // 3. Weapon Bow-Conversion & CP Effective ATT (inner Math.floor per MapleStory formula)
  const bowConversion = input.weaponConversion
    ? computeWeaponBowConversion(input.weaponConversion)
    : undefined;
  const cpBowAttDelta = bowConversion?.attDelta ?? 0;

  const totalAttMult = Math.max(1e-6, 1 + input.attackPct / 100);
  const inferredTotalFlatAtt =
    input.baseAttack !== undefined ? input.baseAttack : input.attack / totalAttMult;
  const cpRawFlatAttack = Math.max(
    0,
    inferredTotalFlatAtt - (input.excludedSkillFlatAttack ?? 0),
  );
  const cpAttackPct = Math.max(
    0,
    input.attackPct - (input.excludedSkillAttackPct ?? 0),
  );

  const cpEffectiveAttack =
    input.cpEffectiveAttackOverride !== undefined
      ? Math.floor(input.cpEffectiveAttackOverride + 1e-9)
      : Math.floor((cpRawFlatAttack + cpBowAttDelta) * (1 + cpAttackPct / 100) + 1e-9);

  // 4. Damage + Boss Damage (excluding skills/consumables)
  const cpDamagePct = Math.max(
    0,
    input.damagePct - (input.excludedSkillDamagePct ?? 0),
  );
  const cpBossDamagePct = Math.max(
    0,
    input.bossDamagePct - (input.excludedSkillBossDamagePct ?? 0),
  );
  const cpDamageMultiplier = 1 + (cpDamagePct + cpBossDamagePct) / 100;

  // 5. Final Damage (divide out skill FD% or use explicit CP FD%)
  let cpFinalDamageMultiplier: number;
  if (input.cpFinalDamagePct !== undefined) {
    cpFinalDamageMultiplier = Math.max(0, 1 + input.cpFinalDamagePct / 100);
  } else if (input.excludedSkillFdSources && input.excludedSkillFdSources.length > 0) {
    let mult = 1 + input.finalDamagePct / 100;
    for (const s of input.excludedSkillFdSources) {
      const denom = 1 + s / 100;
      if (denom > 1e-9) {
        mult /= denom;
      }
    }
    cpFinalDamageMultiplier = Math.max(0, mult);
  } else {
    cpFinalDamageMultiplier =
      1 +
      getDefaultCpFinalDamagePct(
        input.serverMode,
        input.level,
        Boolean(input.genesisLiberated),
      ) /
        100;
  }
  const cpFinalDamagePct = (cpFinalDamageMultiplier - 1) * 100;

  // 6. Critical Damage (always 1.35 + CP Crit Damage% — CP assumes 100% crit)
  const cpCritDamagePct = Math.max(
    0,
    input.critDamagePct - (input.excludedSkillCritDamagePct ?? 0),
  );
  const cpCritMultiplier = 1.35 + cpCritDamagePct / 100;

  // 7. Weapon Constant Ratio & Special Class Constant
  const weaponConstantRatio = input.weaponConstantRatio ?? 1.0;
  const specialClassCpConstant = input.specialClassCpConstant ?? 1.0;

  const combatPowerRaw =
    0.01 *
    weaponConstantRatio *
    specialClassCpConstant *
    cpStatFactor *
    cpEffectiveAttack *
    cpDamageMultiplier *
    cpFinalDamageMultiplier *
    cpCritMultiplier;

  const combatPower = Math.floor(combatPowerRaw + 1e-9);

  // 8. Diagnostics against observed in-game Combat Power
  let diagnostics: CombatPowerDiagnostics | undefined;
  if (input.observedCombatPower !== undefined && input.observedCombatPower > 0) {
    const obs = input.observedCombatPower;
    const diff = combatPower - obs;
    const pctDiff = (diff / obs) * 100;
    const ratio = combatPowerRaw > 0 ? obs / combatPowerRaw : 0;

    // Single-term delta needed to shift computed -> observed (target - current)
    const impliedEffectiveAttDelta =
      combatPowerRaw > 0 ? cpEffectiveAttack * (ratio - 1) : 0;
    const impliedMainStatDelta =
      combatPowerRaw > 0 ? (cpStatFactor * (ratio - 1)) / 4 : 0;
    const impliedDmgOrBossPctDelta =
      combatPowerRaw > 0 ? cpDamageMultiplier * 100 * (ratio - 1) : 0;
    const impliedCritDmgPctDelta =
      combatPowerRaw > 0 ? cpCritMultiplier * 100 * (ratio - 1) : 0;

    diagnostics = {
      observedCombatPower: obs,
      computedCombatPower: combatPower,
      diff,
      pctDiff,
      isExactMatch: diff === 0,
      impliedEffectiveAttDelta,
      impliedMainStatDelta,
      impliedDmgOrBossPctDelta,
      impliedCritDmgPctDelta,
      observedToComputedRatio: ratio,
    };
  }

  return {
    combatPower,
    combatPowerRaw,
    maxDamageRange,
    maxDamageRangeDiff:
      input.observedMaxDamageRange !== undefined
        ? maxDamageRange - input.observedMaxDamageRange
        : undefined,
    cpMainStat,
    cpSecondaryStat,
    cpTertiaryStat,
    cpStatFactor,
    cpRawFlatAttack,
    cpBowAttDelta,
    cpAttackPct,
    cpEffectiveAttack,
    cpDamagePct,
    cpBossDamagePct,
    cpDamageMultiplier,
    cpFinalDamageMultiplier,
    cpFinalDamagePct,
    cpCritDamagePct,
    cpCritMultiplier,
    weaponConstantRatio,
    specialClassCpConstant,
    bowConversion,
    diagnostics,
  };
}

/**
 * Anchors a CharacterSnapshot directly to the verified Stat Window numbers so that
 * every marginal upgrade delta (ΔStat, Δ%Stat, Δ%AllStat, ΔATT, Δ%ATT, ΔBoss%, ΔCritDmg%, ΔIED)
 * is evaluated against the character's exact live state without needing Hyper/Legion/HEXA/Link entries.
 */
export function buildSnapshotFromStatWindow(
  input: StatWindowInput,
  classProfileOverride?: ClassProfile,
  options: { readonly includeCombatBuffs?: boolean; readonly isBoss?: boolean } = {},
): CharacterSnapshot {
  const profile = classProfileOverride ?? getClassProfile(input.classId);
  const allStatPct = Math.max(0, input.allStatPct);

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

  const primarySet = new Set<StatType>(profile.primaryStats);
  const secondarySet = new Set<StatType>(profile.secondaryStats);

  for (const stat of ['STR', 'DEX', 'INT', 'LUK', 'HP'] as const) {
    const displayed = getStatValueFromWindow(input, stat);
    if (primarySet.has(stat)) {
      const pct = Math.max(0, input.mainStatPct);
      statPct[stat] = pct;
      const effPct = stat === 'HP' ? pct : pct + allStatPct;
      const unaf =
        stat === 'HP'
          ? (input.unaffectedHp ?? input.unaffectedMainStat)
          : input.unaffectedMainStat / profile.primaryStats.length;
      unaffectedStat[stat] = unaf;
      scaledStat[stat] = Math.max(0, displayed - unaf) / (1 + effPct / 100);
    } else if (secondarySet.has(stat)) {
      const pct = Math.max(0, input.secondaryStatPct);
      statPct[stat] = pct;
      const effPct = stat === 'HP' ? pct : pct + allStatPct;
      const unaf =
        profile.secondaryStats.length > 0
          ? input.unaffectedSecondaryStat / profile.secondaryStats.length
          : 0;
      unaffectedStat[stat] = unaf;
      scaledStat[stat] = Math.max(0, displayed - unaf) / (1 + effPct / 100);
    } else {
      const effPct = stat === 'HP' ? 0 : allStatPct;
      scaledStat[stat] = displayed / (1 + effPct / 100);
    }
  }

  const attackMult = Math.max(1e-6, 1 + input.attackPct / 100);
  const baseAttack = Math.max(0, input.attack) / attackMult;

  const iedClamped = Math.max(0, Math.min(99.9999, input.iedPct));
  const iedSources = iedClamped > 0 ? [iedClamped] : [];
  const finalDamageSources =
    input.finalDamagePct !== 0 ? [input.finalDamagePct] : [];

  const baseSnapshot: CharacterSnapshot = {
    classId: input.classId,
    level: input.level,
    scaledStat: scaledStat as StatMap,
    unaffectedStat: unaffectedStat as StatMap,
    statPct: statPct as StatMap,
    allStatPct,
    pureHp: input.pureHp,
    attack: baseAttack,
    attackPct: input.attackPct,
    damagePct: input.damagePct,
    bossDamagePct: input.bossDamagePct,
    normalDamagePct: input.normalDamagePct ?? 0,
    finalDamageSources,
    iedSources,
    critRatePct: input.critRatePct,
    critDamagePct: input.critDamagePct,
    cdrHatSec: input.cdrHatSec ?? 0,
    includeInnateClassStats: false,
    observedPower: input.observedCombatPower,
  };

  if (options.includeCombatBuffs && input.combatBuffs?.enabled) {
    const buffDelta = resolveCombatBuffsDelta(input.combatBuffs, profile, {
      isBoss: options.isBoss,
    });
    return applyStatDelta(baseSnapshot, buffDelta);
  }

  return baseSnapshot;
}
