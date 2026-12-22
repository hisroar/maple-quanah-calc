import type { ClassProfile, StatType } from '@maple-opt/rate-data';

export type StatMap = Partial<Record<StatType, number>>;

export interface CharacterSnapshot {
  readonly classId: string;
  readonly level: number;
  /** Base AP + equipment/flame/SF flat stats scaled by %Stat and %AllStat. */
  readonly scaledStat: StatMap;
  /** Symbols, Hyper Stat flat, Legion blocks, etc. NOT scaled by %Stat. */
  readonly unaffectedStat: StatMap;
  /** Jewel flat stats stored separately so jewelsAffectedByStatPct toggle is lossless. */
  readonly jewelFlatStat?: StatMap;
  /** Whether jewel flat stats scale with %Stat (default true). */
  readonly jewelsAffectedByStatPct?: boolean;
  /** Per-stat % bonuses (e.g., { STR: 250, HP: 30 }). */
  readonly statPct: StatMap;
  /** %All Stat bonus (applies to STR/DEX/INT/LUK, never HP). */
  readonly allStatPct?: number;
  /** Demon Avenger optional Pure HP from AP. */
  readonly pureHp?: number;
  /** Total ATT or MATT matching class attackType, scaled by attackPct. */
  readonly attack: number;
  /** Flat ATT or MATT unaffected by %ATT/%MATT. */
  readonly unaffectedAttack?: number;
  /** Jewel flat ATT or MATT. */
  readonly jewelAttack?: number;
  /** Total %ATT or %MATT. */
  readonly attackPct: number;
  /** Total %Damage. */
  readonly damagePct: number;
  /** Total %Boss Damage. */
  readonly bossDamagePct: number;
  /** Total %Normal Monster Damage (applied when combat is non-boss). */
  readonly normalDamagePct?: number;
  /** Multiplicative %Final Damage sources (e.g., [20, 15, 45]). */
  readonly finalDamageSources: readonly number[];
  /** Individual %IED sources in [0, 100]. */
  readonly iedSources: readonly number[];
  /** Critical Rate % (clamped to [0, 100] at evaluation). */
  readonly critRatePct: number;
  /** Critical Damage % (added on top of 35% base crit damage). */
  readonly critDamagePct: number;
  /** Cooldown reduction hat seconds (e.g., 2, 4, 5). */
  readonly cdrHatSec?: number;
  /** Optional mastery % override; defaults to classProfile.baseMasteryPct. */
  readonly masteryPct?: number;
  /** Add classProfile innate stats onto snapshot stats when true (default false). */
  readonly includeInnateClassStats?: boolean;
  /** Optional observed Combat Power / BA baseline for calibration. */
  readonly observedPower?: number;
}

export interface CombatContext {
  /** Boss evaluation includes bossDamagePct instead of normalDamagePct (default true). */
  readonly isBoss?: boolean;
  /** Enemy PDR% (default 300 for boss, 0 for mobbing). */
  readonly enemyPdrPct?: number;
  /** Optional calibration multiplier returned by calibrateBaseline (default 1). */
  readonly calibrationFactor?: number;
  /** Override snapshot.includeInnateClassStats when explicitly specified. */
  readonly includeInnateClassStats?: boolean;
  /** Extra multiplicative FD% (e.g. Heroic passive FD% or Quanah world buff). */
  readonly externalFinalDamagePct?: number;
  /** Optional additional multiplicative FD% sources. */
  readonly externalFinalDamageSources?: readonly number[];
  /** Optional ClassProfile override for testing custom profiles. */
  readonly classProfile?: ClassProfile;
}

export interface StatDelta {
  readonly scaledStat?: StatMap;
  readonly unaffectedStat?: StatMap;
  readonly jewelFlatStat?: StatMap;
  readonly statPct?: StatMap;
  readonly allStatPct?: number;
  readonly attack?: number;
  readonly unaffectedAttack?: number;
  readonly jewelAttack?: number;
  readonly attackPct?: number;
  readonly damagePct?: number;
  readonly bossDamagePct?: number;
  readonly normalDamagePct?: number;
  readonly addFinalDamageSources?: readonly number[];
  readonly removeFinalDamageSources?: readonly number[];
  readonly addIedSources?: readonly number[];
  readonly removeIedSources?: readonly number[];
  readonly critRatePct?: number;
  readonly critDamagePct?: number;
  readonly cdrHatSec?: number;
}

export interface EffectiveStatBreakdown {
  readonly byStat: Readonly<Record<StatType, number>>;
  readonly primaryStatTotal: number;
  readonly secondaryStatTotal: number;
  readonly statFactor: number;
  readonly effectiveAttack: number;
}

export interface DamageEvaluation {
  readonly relativeDps: number;
  readonly uncalibratedDps: number;
  readonly statBreakdown: EffectiveStatBreakdown;
  readonly weaponMultiplier: number;
  readonly masteryMultiplier: number;
  readonly damageMultiplier: number;
  readonly critMultiplier: number;
  readonly iedFraction: number;
  readonly iedPct: number;
  readonly pdrMultiplier: number;
  readonly finalDamageMultiplier: number;
  readonly cdrHatMultiplier: number;
}

export interface StatEquivalences {
  readonly primaryStat: StatType;
  readonly fdPctPer1ScaledPrimaryStat: number;
  readonly fdPctPer1ScaledSecondaryStat: number;
  readonly fdPctPer1UnaffectedPrimaryStat: number;
  readonly fdPctPer1PctPrimaryStat: number;
  readonly fdPctPer1PctAllStat: number;
  readonly fdPctPer1Attack: number;
  readonly fdPctPer1PctAttack: number;
  readonly fdPctPer1PctBossOrDamage: number;
  readonly fdPctPer1PctCritDamage: number;
  readonly fdPctPer30PctIedSource: number;
  readonly fdPctPer1SecCdrHat: number;
  readonly secondaryStatInScaledPrimaryStat: number;
  readonly attackInScaledPrimaryStat: number;
  readonly pctAttackInScaledPrimaryStat: number;
  readonly pctPrimaryStatInScaledPrimaryStat: number;
  readonly pctAllStatInScaledPrimaryStat: number;
  readonly pctBossOrDamageInScaledPrimaryStat: number;
  readonly pctCritDamageInScaledPrimaryStat: number;
  readonly unaffectedStatInScaledPrimaryStat: number;
  readonly jewelFlatStatInScaledPrimaryStat: number;
  readonly scaledPrimaryStatPer1PctFd: number;
  readonly attackPer1PctFd: number;
}
