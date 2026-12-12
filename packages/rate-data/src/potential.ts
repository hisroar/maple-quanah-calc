import type {
  CubeConfig,
  CubeType,
  DuplicateCapGroup,
  EquipSlot,
  PotentialOption,
  PotentialTier,
} from './types.ts';

export const CUBE_CONFIGS: Readonly<Record<CubeType, CubeConfig>> = {
  quanah_qc: {
    id: 'quanah_qc',
    label: 'Quanah Crystal Potential Reset',
    costPerRoll: 20,
    primeRates: [1.0, 0.20, 0.05],
    tierUpRates: {
      rareToEpic: 0.15,
      epicToUnique: 0.12,
      uniqueToLegendary: 0.0476,
    },
    provenance: 'gms-empirical',
  },
  bright: {
    id: 'bright',
    label: 'Bright Cube (GMS)',
    costPerRoll: 22_000_000,
    primeRates: [1.0, 0.20, 0.05],
    tierUpRates: {
      rareToEpic: 0.15,
      epicToUnique: 0.12,
      uniqueToLegendary: 0.0476,
    },
    provenance: 'gms-empirical',
  },
  glowing: {
    id: 'glowing',
    label: 'Glowing Cube (GMS)',
    costPerRoll: 12_000_000,
    primeRates: [1.0, 0.10, 0.01],
    tierUpRates: {
      rareToEpic: 0.14,
      epicToUnique: 0.06,
      uniqueToLegendary: 0.025,
    },
    provenance: 'gms-empirical',
  },
  kms_meso: {
    id: 'kms_meso',
    label: 'KMS Meso Potential Reset',
    costPerRoll: 20_000_000,
    primeRates: [1.0, 0.20, 0.05],
    tierUpRates: {
      rareToEpic: 0.15,
      epicToUnique: 0.035,
      uniqueToLegendary: 0.014,
    },
    pityThresholds: {
      rareToEpic: 10,
      epicToUnique: 42,
      uniqueToLegendary: 107,
    },
    provenance: 'kms-official',
  },
};

export const DUPLICATE_LINE_CAPS: Readonly<Record<DuplicateCapGroup, number>> = {
  bossDmg: 2,
  ied: 2,
  dropRate: 2,
  invincibleChance: 2,
  ignoreDmgChance: 2,
  invincibleSec: 1,
  decentSkill: 1,
};

export interface PotentialPoolOptions {
  readonly soulRingOrForceShield?: boolean;
}

function statScale(tier: PotentialTier, itemLevel: number): { main: number; all: number } {
  const highLv = itemLevel >= 160;
  if (tier === 'legendary') return { main: highLv ? 13 : 12, all: highLv ? 10 : 9 };
  if (tier === 'unique') return { main: highLv ? 10 : 9, all: highLv ? 7 : 6 };
  if (tier === 'epic') return { main: highLv ? 7 : 6, all: highLv ? 4 : 3 };
  return { main: highLv ? 4 : 3, all: 0 };
}

function make4MainStatLines(
  tier: PotentialTier,
  pct: number,
  weight: number,
): PotentialOption[] {
  return [
    { id: `${tier}_str_${pct}`, label: `STR +${pct}%`, tier, statKind: 'strPct', value: pct, weight },
    { id: `${tier}_dex_${pct}`, label: `DEX +${pct}%`, tier, statKind: 'dexPct', value: pct, weight },
    { id: `${tier}_int_${pct}`, label: `INT +${pct}%`, tier, statKind: 'intPct', value: pct, weight },
    { id: `${tier}_luk_${pct}`, label: `LUK +${pct}%`, tier, statKind: 'lukPct', value: pct, weight },
  ];
}

function makeHpMpLines(
  tier: PotentialTier,
  pct: number,
  weight: number,
  excludeMp = false,
): PotentialOption[] {
  const out: PotentialOption[] = [
    { id: `${tier}_hp_${pct}`, label: `Max HP +${pct}%`, tier, statKind: 'hpPct', value: pct, weight },
  ];
  if (!excludeMp) {
    out.push({ id: `${tier}_mp_${pct}`, label: `Max MP +${pct}%`, tier, statKind: 'mpPct', value: pct, weight });
  }
  return out;
}

/**
 * Post-DEF%-removal KMS/GMS official line weight pools across slot categories.
 * Provenance: 'kms-official' (nexon.com Black/Meso potential weights post-2023 DEF removal).
 */
export function getPotentialLinePool(
  slot: EquipSlot,
  tier: PotentialTier,
  itemLevel: number,
  options: PotentialPoolOptions = {},
): readonly PotentialOption[] {
  const { main, all } = statScale(tier, itemLevel);
  const excludeMp = Boolean(options.soulRingOrForceShield);

  if (slot === 'weapon' || slot === 'secondary' || slot === 'emblem') {
    const isEmblem = slot === 'emblem';
    const isSecondary = slot === 'secondary';
    if (tier === 'legendary') {
      // Weapon = 41; Emblem = 35 (no Boss lines); Secondary = 45 (+ ignoreDmg lines)
      const lines: PotentialOption[] = [
        { id: 'leg_att_pct', label: `ATT +${main}%`, tier, statKind: 'attPct', value: main, weight: 2 },
        { id: 'leg_matt_pct', label: `Magic ATT +${main}%`, tier, statKind: 'mattPct', value: main, weight: 2 },
        { id: 'leg_ied_40', label: 'IED +40%', tier, statKind: 'iedPct', value: 40, weight: 2, duplicateGroup: 'ied' },
        { id: 'leg_ied_35', label: 'IED +35%', tier, statKind: 'iedPct', value: 35, weight: 2, duplicateGroup: 'ied' },
        { id: 'leg_dmg', label: `Damage +${main}%`, tier, statKind: 'dmgPct', value: main, weight: 2 },
        { id: 'leg_crit', label: 'Critical Rate +12%', tier, statKind: 'critRatePct', value: 12, weight: 3 },
        ...make4MainStatLines(tier, main, 4),
        { id: 'leg_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 3 },
        { id: 'leg_att_lv', label: 'ATT +1 per 10 Lv', tier, statKind: 'utility', value: 0, weight: 2, per10Lv: true },
        { id: 'leg_matt_lv', label: 'MATT +1 per 10 Lv', tier, statKind: 'utility', value: 0, weight: 1, per10Lv: true },
      ];
      if (!isEmblem) {
        lines.push(
          { id: 'leg_boss_40', label: 'Boss Damage +40%', tier, statKind: 'bossDmgPct', value: 40, weight: 2, duplicateGroup: 'bossDmg' },
          { id: 'leg_boss_35', label: 'Boss Damage +35%', tier, statKind: 'bossDmgPct', value: 35, weight: 2, duplicateGroup: 'bossDmg' },
          { id: 'leg_boss_30', label: 'Boss Damage +30%', tier, statKind: 'bossDmgPct', value: 30, weight: 2, duplicateGroup: 'bossDmg' },
        );
      }
      if (isSecondary) {
        lines.push(
          { id: 'leg_ign_20', label: '10% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
          { id: 'leg_ign_40', label: '10% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        );
      }
      return lines;
    }

    if (tier === 'unique') {
      // Weapon = 45; Emblem = 40; Secondary = 49
      const lines: PotentialOption[] = [
        { id: 'uniq_att_pct', label: `ATT +${main}%`, tier, statKind: 'attPct', value: main, weight: 3 },
        { id: 'uniq_matt_pct', label: `Magic ATT +${main}%`, tier, statKind: 'mattPct', value: main, weight: 3 },
        { id: 'uniq_ied_30', label: 'IED +30%', tier, statKind: 'iedPct', value: 30, weight: 3, duplicateGroup: 'ied' },
        { id: 'uniq_dmg', label: `Damage +${main}%`, tier, statKind: 'dmgPct', value: main, weight: 3 },
        { id: 'uniq_crit', label: 'Critical Rate +9%', tier, statKind: 'critRatePct', value: 9, weight: 4 },
        ...make4MainStatLines(tier, main, 5),
        { id: 'uniq_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 4 },
      ];
      if (!isEmblem) {
        lines.push(
          { id: 'uniq_boss_30', label: 'Boss Damage +30%', tier, statKind: 'bossDmgPct', value: 30, weight: 2, duplicateGroup: 'bossDmg' },
          { id: 'uniq_boss_20', label: 'Boss Damage +20%', tier, statKind: 'bossDmgPct', value: 20, weight: 3, duplicateGroup: 'bossDmg' },
        );
      }
      if (isSecondary) {
        lines.push(
          { id: 'uniq_ign_20', label: '5% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
          { id: 'uniq_ign_40', label: '5% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        );
      }
      return lines;
    }

    // Epic / Rare WSE fallback
    const lines: PotentialOption[] = [
      { id: `${tier}_att_pct`, label: `ATT +${main}%`, tier, statKind: 'attPct', value: main, weight: 3 },
      { id: `${tier}_matt_pct`, label: `Magic ATT +${main}%`, tier, statKind: 'mattPct', value: main, weight: 3 },
      { id: `${tier}_ied_15`, label: 'IED +15%', tier, statKind: 'iedPct', value: 15, weight: 3, duplicateGroup: 'ied' },
      { id: `${tier}_dmg`, label: `Damage +${main}%`, tier, statKind: 'dmgPct', value: main, weight: 3 },
      { id: `${tier}_crit`, label: `Critical Rate +${tier === 'epic' ? 8 : 4}%`, tier, statKind: 'critRatePct', value: tier === 'epic' ? 8 : 4, weight: 4 },
      ...make4MainStatLines(tier, main, 5),
      ...makeHpMpLines(tier, main, 3, excludeMp || tier === 'rare'),
      { id: `${tier}_hp_rec_hit`, label: 'Chance to recover HP on attack', tier, statKind: 'utility', value: 0, weight: 4 },
    ];
    if (all > 0) {
      lines.push({ id: `${tier}_all`, label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 4 });
    }
    return lines;
  }

  // Accessory group: Ring, Pendant, Earring, Face, Eye
  if (
    slot === 'ring' ||
    slot === 'pendant' ||
    slot === 'earring' ||
    slot === 'face' ||
    slot === 'eye'
  ) {
    if (tier === 'legendary') {
      // Exact KMS post-DEF sum = 39 (Meso=3, Drop=3 => 360720 / 59319000 Bright)
      return [
        ...make4MainStatLines(tier, main, 4),
        ...makeHpMpLines(tier, main, 4),
        { id: 'leg_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 3 },
        { id: 'leg_meso', label: 'Mesos Obtained +20%', tier, statKind: 'mesoPct', value: 20, weight: 3 },
        { id: 'leg_drop', label: 'Item Drop Rate +20%', tier, statKind: 'dropPct', value: 20, weight: 3, duplicateGroup: 'dropRate' },
        { id: 'leg_hp_rec', label: 'Skills & Potion HP Recovery +30%', tier, statKind: 'utility', value: 0, weight: 3 },
        { id: 'leg_mp_cost_15', label: 'Skill MP Cost -15%', tier, statKind: 'utility', value: 0, weight: 1 },
        { id: 'leg_mp_cost_30', label: 'Skill MP Cost -30%', tier, statKind: 'utility', value: 0, weight: 2 },
      ];
    }
    if (tier === 'unique') {
      // Exact sum = 30
      return [
        ...make4MainStatLines(tier, main, 4),
        ...makeHpMpLines(tier, main, 4),
        { id: 'uniq_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 3 },
        { id: 'uniq_hp_rec', label: 'Skills & Potion HP Recovery +20%', tier, statKind: 'utility', value: 0, weight: 3 },
      ];
    }
    return [
      ...make4MainStatLines(tier, main, 4),
      ...makeHpMpLines(tier, main, 4),
      { id: `${tier}_all`, label: `All Stats +${Math.max(1, all)}%`, tier, statKind: 'allStatPct', value: Math.max(1, all), weight: 3 },
      { id: `${tier}_rec_mp`, label: 'Recover MP every 4s', tier, statKind: 'utility', value: 0, weight: 4 },
    ];
  }

  // Gloves
  if (slot === 'gloves') {
    if (tier === 'legendary') {
      // Post-DEF KMS sum = 40
      return [
        { id: 'leg_crit_dmg', label: 'Critical Damage +8%', tier, statKind: 'critDmgPct', value: 8, weight: 4 },
        ...make4MainStatLines(tier, main, 4),
        ...makeHpMpLines(tier, main, 4),
        { id: 'leg_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 3 },
        { id: 'leg_ign_20', label: '10% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 3, duplicateGroup: 'ignoreDmgChance' },
        { id: 'leg_ign_40', label: '10% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 3, duplicateGroup: 'ignoreDmgChance' },
        { id: 'leg_dsi', label: 'Decent Speed Infusion', tier, statKind: 'decentSkill', value: 0, weight: 3, duplicateGroup: 'decentSkill', decentSkillName: 'DSI' },
      ];
    }
    if (tier === 'unique') {
      // Sum = 44
      return [
        ...make4MainStatLines(tier, main, 4),
        ...makeHpMpLines(tier, main, 4),
        { id: 'uniq_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 3 },
        { id: 'uniq_str_lv', label: 'STR +1 per 10 Lv', tier, statKind: 'utility', value: 0, weight: 2, per10Lv: true },
        { id: 'uniq_dex_lv', label: 'DEX +1 per 10 Lv', tier, statKind: 'utility', value: 0, weight: 2, per10Lv: true },
        { id: 'uniq_int_lv', label: 'INT +1 per 10 Lv', tier, statKind: 'utility', value: 0, weight: 2, per10Lv: true },
        { id: 'uniq_luk_lv', label: 'LUK +1 per 10 Lv', tier, statKind: 'utility', value: 0, weight: 2, per10Lv: true },
        { id: 'uniq_ign_20', label: '5% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'uniq_ign_40', label: '5% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'uniq_hp_rec', label: 'Skills & Potion HP Recovery +20%', tier, statKind: 'utility', value: 0, weight: 3 },
        { id: 'uniq_dse', label: 'Decent Sharp Eyes', tier, statKind: 'decentSkill', value: 0, weight: 2, duplicateGroup: 'decentSkill', decentSkillName: 'DSE' },
      ];
    }
    return [
      ...make4MainStatLines(tier, main, 4),
      ...makeHpMpLines(tier, main, 4),
      { id: `${tier}_all`, label: `All Stats +${Math.max(1, all)}%`, tier, statKind: 'allStatPct', value: Math.max(1, all), weight: 3 },
      { id: `${tier}_kill_hp`, label: 'Chance to recover HP on kill', tier, statKind: 'utility', value: 0, weight: 6 },
    ];
  }

  // Hat
  if (slot === 'hat') {
    if (tier === 'legendary') {
      // Sum = 42
      return [
        ...make4MainStatLines(tier, main, 4),
        ...makeHpMpLines(tier, main, 4),
        { id: 'leg_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 3 },
        { id: 'leg_cdr_2', label: 'Skill Cooldown -2 sec', tier, statKind: 'cdrSec', value: 2, weight: 3 },
        { id: 'leg_cdr_1', label: 'Skill Cooldown -1 sec', tier, statKind: 'cdrSec', value: 1, weight: 3 },
        { id: 'leg_ign_20', label: '10% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'leg_ign_40', label: '10% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'leg_hp_rec', label: 'Skills & Potion HP Recovery +30%', tier, statKind: 'utility', value: 0, weight: 2 },
        { id: 'leg_dab', label: 'Decent Advanced Blessing', tier, statKind: 'decentSkill', value: 0, weight: 3, duplicateGroup: 'decentSkill', decentSkillName: 'DAB' },
      ];
    }
    if (tier === 'unique') {
      // Sum = 36
      return [
        ...make4MainStatLines(tier, main, 4),
        ...makeHpMpLines(tier, main, 4),
        { id: 'uniq_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 3 },
        { id: 'uniq_ign_20', label: '5% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'uniq_ign_40', label: '5% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'uniq_hp_rec', label: 'Skills & Potion HP Recovery +20%', tier, statKind: 'utility', value: 0, weight: 2 },
        { id: 'uniq_dmd', label: 'Decent Mystic Door', tier, statKind: 'decentSkill', value: 0, weight: 3, duplicateGroup: 'decentSkill', decentSkillName: 'DMD' },
      ];
    }
    return [
      ...make4MainStatLines(tier, main, 4),
      ...makeHpMpLines(tier, main, 4),
      { id: `${tier}_all`, label: `All Stats +${Math.max(1, all)}%`, tier, statKind: 'allStatPct', value: Math.max(1, all), weight: 3 },
      { id: `${tier}_ign`, label: '20% chance ignore dmg', tier, statKind: 'utility', value: 0, weight: 4, duplicateGroup: 'ignoreDmgChance' },
    ];
  }

  // Top / Overall / Bottom / Shoes / Cape / Belt / Shoulder / Badge / Heart
  if (tier === 'legendary') {
    const base: PotentialOption[] = [
      ...make4MainStatLines(tier, main, 4),
      ...makeHpMpLines(tier, main, 4),
      { id: 'leg_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 3 },
      { id: 'leg_hp_rec', label: 'Skills & Potion HP Recovery +30%', tier, statKind: 'utility', value: 0, weight: 3 },
    ];
    if (slot === 'badge' || slot === 'heart') {
      // 24 + 3 + 3 = 30
      return base;
    }
    if (slot === 'top' || slot === 'overall') {
      base.push(
        { id: 'leg_ign_20', label: '10% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'leg_ign_40', label: '10% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'leg_inv_sec', label: 'Invincibility +3s', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'invincibleSec' },
        { id: 'leg_inv_ch', label: '4% chance invincible', tier, statKind: 'utility', value: 0, weight: 3, duplicateGroup: 'invincibleChance' },
      );
      return base;
    }
    if (slot === 'shoes') {
      base.push(
        { id: 'leg_ign_20', label: '10% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'leg_ign_40', label: '10% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'leg_dco', label: 'Decent Combat Orders', tier, statKind: 'decentSkill', value: 0, weight: 3, duplicateGroup: 'decentSkill', decentSkillName: 'DCO' },
      );
      return base;
    }
    // Bottom, Cape, Belt, Shoulder
    base.push(
      { id: 'leg_ign_20', label: '10% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 3, duplicateGroup: 'ignoreDmgChance' },
      { id: 'leg_ign_40', label: '10% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 3, duplicateGroup: 'ignoreDmgChance' },
    );
    return base;
  }

  if (tier === 'unique') {
    const base: PotentialOption[] = [
      ...make4MainStatLines(tier, main, 4),
      ...makeHpMpLines(tier, main, 4),
      { id: 'uniq_all', label: `All Stats +${all}%`, tier, statKind: 'allStatPct', value: all, weight: 3 },
      { id: 'uniq_hp_rec', label: 'Skills & Potion HP Recovery +20%', tier, statKind: 'utility', value: 0, weight: 3 },
    ];
    if (slot === 'badge' || slot === 'heart') {
      return base;
    }
    if (slot === 'bottom') {
      base.push(
        { id: 'uniq_ign_20', label: '5% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'uniq_ign_40', label: '5% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'uniq_dhb', label: 'Decent Hyper Body', tier, statKind: 'decentSkill', value: 0, weight: 2, duplicateGroup: 'decentSkill', decentSkillName: 'DHB' },
      );
      return base;
    }
    if (slot === 'shoes') {
      base.push(
        { id: 'uniq_ign_20', label: '5% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'uniq_ign_40', label: '5% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 2, duplicateGroup: 'ignoreDmgChance' },
        { id: 'uniq_dhaste', label: 'Decent Haste', tier, statKind: 'decentSkill', value: 0, weight: 2, duplicateGroup: 'decentSkill', decentSkillName: 'DHaste' },
      );
      return base;
    }
    base.push(
      { id: 'uniq_ign_20', label: '5% chance ignore 20% dmg', tier, statKind: 'utility', value: 0, weight: 3, duplicateGroup: 'ignoreDmgChance' },
      { id: 'uniq_ign_40', label: '5% chance ignore 40% dmg', tier, statKind: 'utility', value: 0, weight: 3, duplicateGroup: 'ignoreDmgChance' },
    );
    return base;
  }

  return [
    ...make4MainStatLines(tier, main, 4),
    ...makeHpMpLines(tier, main, 4),
    { id: `${tier}_all`, label: `All Stats +${Math.max(1, all)}%`, tier, statKind: 'allStatPct', value: Math.max(1, all), weight: 3 },
    { id: `${tier}_ign`, label: '20% chance ignore dmg', tier, statKind: 'utility', value: 0, weight: 4, duplicateGroup: 'ignoreDmgChance' },
  ];
}
