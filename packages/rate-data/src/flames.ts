import type { FlameOptionDef, FlameOptionId, FlameTierDistribution } from './types.ts';

export const FLAME_TIER_WEIGHTS: {
  readonly eternal: FlameTierDistribution;
  readonly powerful: FlameTierDistribution;
} = {
  eternal: {
    advantaged: { 4: 0.29, 5: 0.45, 6: 0.25, 7: 0.01 },
    nonAdvantaged: { 2: 0.29, 3: 0.45, 4: 0.25, 5: 0.01 },
    provenance: 'kms-official',
  },
  powerful: {
    advantaged: { 3: 0.20, 4: 0.30, 5: 0.36, 6: 0.14 },
    nonAdvantaged: { 1: 0.20, 2: 0.30, 3: 0.36, 4: 0.14 },
    provenance: 'kms-official',
  },
};

export const NON_ADVANTAGED_LINE_COUNT_PROBS: Readonly<Record<number, number>> = {
  1: 0.40,
  2: 0.40,
  3: 0.16,
  4: 0.04,
};

export const ARMOR_FLAME_OPTIONS: readonly FlameOptionDef[] = [
  { id: 'str', label: 'STR', minLevel: 0, isArmorOnly: true },
  { id: 'dex', label: 'DEX', minLevel: 0, isArmorOnly: true },
  { id: 'int', label: 'INT', minLevel: 0, isArmorOnly: true },
  { id: 'luk', label: 'LUK', minLevel: 0, isArmorOnly: true },
  { id: 'str_dex', label: 'STR + DEX', minLevel: 0, isArmorOnly: true },
  { id: 'str_int', label: 'STR + INT', minLevel: 0, isArmorOnly: true },
  { id: 'str_luk', label: 'STR + LUK', minLevel: 0, isArmorOnly: true },
  { id: 'dex_int', label: 'DEX + INT', minLevel: 0, isArmorOnly: true },
  { id: 'dex_luk', label: 'DEX + LUK', minLevel: 0, isArmorOnly: true },
  { id: 'int_luk', label: 'INT + LUK', minLevel: 0, isArmorOnly: true },
  { id: 'hp', label: 'Max HP', minLevel: 10, isArmorOnly: true },
  { id: 'mp', label: 'Max MP', minLevel: 10, isArmorOnly: true },
  { id: 'req_lv', label: 'Required Level Reduction', minLevel: 1, isArmorOnly: true },
  { id: 'def', label: 'DEF', minLevel: 0, isArmorOnly: true },
  { id: 'att', label: 'Attack Power', minLevel: 60, isArmorOnly: true },
  { id: 'matt', label: 'Magic ATT', minLevel: 60, isArmorOnly: true },
  { id: 'speed', label: 'Speed', minLevel: 0, isArmorOnly: true },
  { id: 'jump', label: 'Jump', minLevel: 0, isArmorOnly: true },
  { id: 'all_stat_pct', label: 'All Stats %', minLevel: 70, isArmorOnly: true },
];

export const WEAPON_FLAME_OPTIONS: readonly FlameOptionDef[] = [
  { id: 'str', label: 'STR', minLevel: 0, isWeaponOnly: true },
  { id: 'dex', label: 'DEX', minLevel: 0, isWeaponOnly: true },
  { id: 'int', label: 'INT', minLevel: 0, isWeaponOnly: true },
  { id: 'luk', label: 'LUK', minLevel: 0, isWeaponOnly: true },
  { id: 'str_dex', label: 'STR + DEX', minLevel: 0, isWeaponOnly: true },
  { id: 'str_int', label: 'STR + INT', minLevel: 0, isWeaponOnly: true },
  { id: 'str_luk', label: 'STR + LUK', minLevel: 0, isWeaponOnly: true },
  { id: 'dex_int', label: 'DEX + INT', minLevel: 0, isWeaponOnly: true },
  { id: 'dex_luk', label: 'DEX + LUK', minLevel: 0, isWeaponOnly: true },
  { id: 'int_luk', label: 'INT + LUK', minLevel: 0, isWeaponOnly: true },
  { id: 'hp', label: 'Max HP', minLevel: 10, isWeaponOnly: true },
  { id: 'mp', label: 'Max MP', minLevel: 10, isWeaponOnly: true },
  { id: 'req_lv', label: 'Required Level Reduction', minLevel: 1, isWeaponOnly: true },
  { id: 'def', label: 'DEF', minLevel: 0, isWeaponOnly: true },
  { id: 'att', label: 'Attack Power', minLevel: 0, isWeaponOnly: true },
  { id: 'matt', label: 'Magic ATT', minLevel: 0, isWeaponOnly: true },
  { id: 'boss_dmg_pct', label: 'Boss Damage %', minLevel: 90, isWeaponOnly: true },
  { id: 'dmg_pct', label: 'Damage %', minLevel: 0, isWeaponOnly: true },
  { id: 'all_stat_pct', label: 'All Stats %', minLevel: 0, isWeaponOnly: true },
];

export function getSingleStatFlameUnit(itemLevel: number): number {
  if (itemLevel >= 230) return 12;
  if (itemLevel >= 200) return 11;
  return Math.floor(itemLevel / 20) + 1;
}

export function getDualStatFlameUnit(itemLevel: number): number {
  if (itemLevel >= 250) return 7;
  if (itemLevel >= 200) return 6;
  return Math.floor(itemLevel / 40) + 1;
}

export function getHpMpFlameUnit(itemLevel: number): number {
  if (itemLevel < 10) return 3;
  if (itemLevel >= 250) return 700;
  if (itemLevel >= 200) return 600 + Math.floor((itemLevel - 200) / 10) * 20;
  return Math.floor(itemLevel / 10) * 30;
}

export function getArmorFlameLineValue(
  optionId: FlameOptionId,
  tier: number,
  itemLevel: number,
): number {
  switch (optionId) {
    case 'str':
    case 'dex':
    case 'int':
    case 'luk':
    case 'def':
      return getSingleStatFlameUnit(itemLevel) * tier;
    case 'str_dex':
    case 'str_int':
    case 'str_luk':
    case 'dex_int':
    case 'dex_luk':
    case 'int_luk':
      return getDualStatFlameUnit(itemLevel) * tier;
    case 'hp':
    case 'mp':
      return getHpMpFlameUnit(itemLevel) * tier;
    case 'att':
    case 'matt':
      return itemLevel >= 60 ? tier : 0;
    case 'speed':
    case 'jump':
    case 'all_stat_pct':
      return tier;
    case 'req_lv':
      return -5 * tier;
    default:
      return 0;
  }
}

// Weapon Attack/MATT multipliers by tier from StrategyWiki
// Non-advantaged T1..T5 base * tier factor (1.0, 2.2, 3.63, 5.324, 7.3205) / 100
const WEAPON_ATT_NORMAL_PCT_PER_STEP: readonly number[] = [
  0,
  0.01,
  0.022,
  0.0363,
  0.05324,
  0.073205,
  0.087846,
  0.102487,
];

// Flame-advantaged weapon T3..T7 factor per level bracket: [3, 4.4, 6.05, 7.986, 10.2487] * bracketStep / 100
const WEAPON_ATT_ADV_PCT_PER_STEP: Readonly<Record<number, number>> = {
  3: 0.03,
  4: 0.044,
  5: 0.0605,
  6: 0.07986,
  7: 0.102487,
};

function getWeaponLevelStep(itemLevel: number): number {
  if (itemLevel >= 200) return 6;
  return Math.floor(itemLevel / 40) + 1;
}

export function getWeaponFlameLineValue(
  optionId: FlameOptionId,
  tier: number,
  itemLevel: number,
  baseWeaponAttack: number,
  isFlameAdvantaged: boolean,
): number {
  switch (optionId) {
    case 'att':
    case 'matt': {
      const step = getWeaponLevelStep(itemLevel);
      if (isFlameAdvantaged) {
        const pct = (WEAPON_ATT_ADV_PCT_PER_STEP[tier] ?? 0) * step;
        return Math.ceil(baseWeaponAttack * pct);
      }
      const pct = (WEAPON_ATT_NORMAL_PCT_PER_STEP[tier] ?? 0) * step;
      return Math.ceil(baseWeaponAttack * pct);
    }
    case 'boss_dmg_pct':
      return itemLevel >= 90 ? 2 * tier : 0;
    case 'dmg_pct':
      return tier;
    default:
      return getArmorFlameLineValue(optionId, tier, itemLevel);
  }
}
