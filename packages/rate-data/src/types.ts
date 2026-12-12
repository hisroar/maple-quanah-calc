export type StatType = 'STR' | 'DEX' | 'INT' | 'LUK' | 'HP';

export type AttackType = 'ATT' | 'MATT';

export type EquipSlot =
  | 'weapon'
  | 'secondary'
  | 'emblem'
  | 'hat'
  | 'top'
  | 'bottom'
  | 'overall'
  | 'shoes'
  | 'gloves'
  | 'cape'
  | 'shoulder'
  | 'face'
  | 'eye'
  | 'earring'
  | 'ring'
  | 'pendant'
  | 'belt'
  | 'badge'
  | 'heart'
  | 'pocket'
  | 'medal'
  | 'title';

export type LibaeArmorSlot = 'hat' | 'top' | 'bottom' | 'shoes' | 'gloves' | 'cape';

export type PotentialTier = 'rare' | 'epic' | 'unique' | 'legendary';

export type EnhancementMode = 1 | 2 | 3 | 4;

export type RateProvenance =
  | 'kms-official'
  | 'gms-empirical'
  | 'quanah-verified'
  | 'community-calibrated';

export type JewelColor = 'red' | 'green' | 'blue' | 'purple' | 'gray' | 'prismatic';

export type ColoredJewelColor = Exclude<JewelColor, 'prismatic'>;

export type QuanahEquipSkillId =
  | 'white_hole'
  | 'dimensional_leap'
  | 'hologram_registry'
  | 'hologram_att_matt'
  | 'hologram_crit_dmg'
  | 'hologram_dmg'
  | 'hologram_boss_dmg'
  | 'hologram_ied'
  | 'hologram_warrior'
  | 'hologram_magician'
  | 'hologram_bowman'
  | 'hologram_thief'
  | 'hologram_pirate';

export type QuanahBuildId = 'eu_18_18' | 'china_18_18' | 'five_job_18_18';

export type OptimizationMode = 'in_quanah' | 'post_leap' | 'hybrid';

export type ClassStatModel = 'standard' | 'dual_secondary' | 'xenon' | 'demon_avenger';

export type CubeType = 'quanah_qc' | 'bright' | 'glowing' | 'kms_meso';

export type FlameType = 'quanah_qc' | 'eternal' | 'powerful';

export interface StarForceRateRow {
  readonly star: number;
  readonly rawSuccess: number;
  readonly rawDestroy: number;
  readonly bakedSuccess: number;
  readonly bakedDestroy: number;
  readonly traceStar: number;
}

export interface EnhancementModeSpec {
  readonly mode: EnhancementMode;
  readonly costMultiplier: number;
  readonly successRate: number;
  readonly destroyRate: number;
  readonly label: string;
}

export type DuplicateCapGroup =
  | 'bossDmg'
  | 'ied'
  | 'dropRate'
  | 'invincibleChance'
  | 'ignoreDmgChance'
  | 'invincibleSec'
  | 'decentSkill';

export type PotentialStatKind =
  | 'strPct'
  | 'dexPct'
  | 'intPct'
  | 'lukPct'
  | 'allStatPct'
  | 'hpPct'
  | 'mpPct'
  | 'attPct'
  | 'mattPct'
  | 'bossDmgPct'
  | 'dmgPct'
  | 'iedPct'
  | 'critRatePct'
  | 'critDmgPct'
  | 'cdrSec'
  | 'mesoPct'
  | 'dropPct'
  | 'decentSkill'
  | 'utility';

export interface PotentialOption {
  readonly id: string;
  readonly label: string;
  readonly tier: PotentialTier;
  readonly statKind: PotentialStatKind;
  readonly value: number;
  readonly weight: number;
  readonly duplicateGroup?: DuplicateCapGroup;
  readonly per10Lv?: boolean;
  readonly decentSkillName?: string;
}

export interface CubeConfig {
  readonly id: CubeType;
  readonly label: string;
  readonly costPerRoll: number;
  readonly primeRates: readonly [number, number, number];
  readonly tierUpRates: {
    readonly rareToEpic: number;
    readonly epicToUnique: number;
    readonly uniqueToLegendary: number;
  };
  readonly pityThresholds?: {
    readonly rareToEpic: number;
    readonly epicToUnique: number;
    readonly uniqueToLegendary: number;
  };
  readonly provenance: RateProvenance;
}

export type FlameOptionId =
  | 'str'
  | 'dex'
  | 'int'
  | 'luk'
  | 'str_dex'
  | 'str_int'
  | 'str_luk'
  | 'dex_int'
  | 'dex_luk'
  | 'int_luk'
  | 'hp'
  | 'mp'
  | 'att'
  | 'matt'
  | 'def'
  | 'speed'
  | 'jump'
  | 'all_stat_pct'
  | 'req_lv'
  | 'boss_dmg_pct'
  | 'dmg_pct';

export interface FlameOptionDef {
  readonly id: FlameOptionId;
  readonly label: string;
  readonly minLevel: number;
  readonly isWeaponOnly?: boolean;
  readonly isArmorOnly?: boolean;
}

export interface FlameTierDistribution {
  readonly advantaged: Readonly<Record<number, number>>;
  readonly nonAdvantaged: Readonly<Record<number, number>>;
  readonly provenance: RateProvenance;
}

export interface ClassProfile {
  readonly id: string;
  readonly name: string;
  readonly group: string;
  readonly archetype: 'warrior' | 'magician' | 'bowman' | 'thief' | 'pirate' | 'hybrid';
  readonly statModel: ClassStatModel;
  readonly primaryStats: readonly StatType[];
  readonly secondaryStats: readonly StatType[];
  readonly attackType: AttackType;
  readonly weaponName: string;
  readonly weaponMultiplier: number;
  readonly secondaryName: string;
  readonly isSoulRingOrForceShield: boolean;
  readonly baseMasteryPct: number;
  readonly innateCritRatePct: number;
  readonly innateCritDmgPct: number;
  readonly innateDmgPct: number;
  readonly innateBossDmgPct: number;
  readonly innateFinalDmgPct: number;
  readonly innateIedSources: readonly number[];
  readonly usableJewelColors: readonly ColoredJewelColor[];
  readonly cdrHatFdPerSecPct: number;
  readonly hologramBaseFdBonusNote?: string;
}

export interface QuanahEquipSkillDef {
  readonly id: QuanahEquipSkillId;
  readonly name: string;
  readonly category: 'dimension' | 'passive_enhancement' | 'job_hologram';
  readonly baseCap: number;
  readonly maxPrismaticLevel: number;
  readonly fdPctByLevel: readonly number[];
  readonly bossDmgPctByLevel: readonly number[];
  readonly dmgPctByLevel: readonly number[];
  readonly critDmgPctByLevel: readonly number[];
  readonly attMattPctByLevel: readonly number[];
  readonly iedPctByLevel: readonly number[];
}

export interface QuanahBuildPreset {
  readonly id: QuanahBuildId;
  readonly name: string;
  readonly description: string;
  readonly targets: Readonly<Partial<Record<QuanahEquipSkillId, number>>>;
  readonly recommendedPrismatics: readonly QuanahEquipSkillId[];
}
