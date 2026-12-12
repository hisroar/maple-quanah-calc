import type { EnhancementMode, EnhancementModeSpec, EquipSlot, StarForceRateRow } from './types.ts';

const RAW_STARS: readonly { star: number; s: number; b: number; trace: number }[] = [
  { star: 0, s: 0.95, b: 0, trace: 0 },
  { star: 1, s: 0.90, b: 0, trace: 0 },
  { star: 2, s: 0.85, b: 0, trace: 0 },
  { star: 3, s: 0.85, b: 0, trace: 0 },
  { star: 4, s: 0.80, b: 0, trace: 0 },
  { star: 5, s: 0.75, b: 0, trace: 0 },
  { star: 6, s: 0.70, b: 0, trace: 0 },
  { star: 7, s: 0.65, b: 0, trace: 0 },
  { star: 8, s: 0.60, b: 0, trace: 0 },
  { star: 9, s: 0.55, b: 0, trace: 0 },
  { star: 10, s: 0.50, b: 0, trace: 0 },
  { star: 11, s: 0.45, b: 0, trace: 0 },
  { star: 12, s: 0.40, b: 0, trace: 0 },
  { star: 13, s: 0.35, b: 0, trace: 0 },
  { star: 14, s: 0.30, b: 0, trace: 0 },
  { star: 15, s: 0.30, b: 0.021, trace: 12 },
  { star: 16, s: 0.30, b: 0.021, trace: 12 },
  { star: 17, s: 0.15, b: 0.068, trace: 12 },
  { star: 18, s: 0.15, b: 0.068, trace: 12 },
  { star: 19, s: 0.15, b: 0.085, trace: 12 },
  { star: 20, s: 0.30, b: 0.105, trace: 15 },
  { star: 21, s: 0.15, b: 0.1275, trace: 17 },
  { star: 22, s: 0.15, b: 0.17, trace: 17 },
  { star: 23, s: 0.10, b: 0.18, trace: 19 },
  { star: 24, s: 0.10, b: 0.18, trace: 19 },
  { star: 25, s: 0.10, b: 0.18, trace: 19 },
  { star: 26, s: 0.07, b: 0.186, trace: 20 },
  { star: 27, s: 0.05, b: 0.19, trace: 20 },
  { star: 28, s: 0.03, b: 0.194, trace: 20 },
  { star: 29, s: 0.01, b: 0.198, trace: 20 },
];

export const STARFORCE_BASE_RATES_V271: readonly StarForceRateRow[] = RAW_STARS.map(
  ({ star, s, b, trace }) => {
    const bakedSuccess = Math.min(1, s * 1.05);
    const bakedDestroy = b === 0 ? 0 : (b * (1 - bakedSuccess)) / (1 - s);
    return {
      star,
      rawSuccess: s,
      rawDestroy: b,
      bakedSuccess,
      bakedDestroy,
      traceStar: trace,
    };
  },
);

/**
 * GMS v.269 Enhancement Modes (15★..21★) with v.271 permanently baked-in Star Catching.
 * Exact conditional boom ratios:
 *  - 15–16★: 3% / 2% / 1% / 0% of fail probability
 *  - 17★:    8% / 5% / 2.5% / 0% of fail probability
 *  - 18★:    8% / 5% / 2% / 0% of fail probability (with 15%/12%/10%/8% raw success)
 *  - 19★:    10% / 7% / 4% / 0% of fail probability (with 15%/12%/10%/8% raw success)
 *  - 20–21★: 15% / 10% / 5% / 0% of fail probability (with 30/25/20/15% at 20★; 15/12/10/8% at 21★)
 */
export const ENHANCEMENT_MODES_V269: Readonly<Record<number, readonly EnhancementModeSpec[]>> = {
  15: [
    { mode: 1, costMultiplier: 1.0, successRate: 0.315, destroyRate: 0.02055, label: 'Mode 1 (Standard)' },
    { mode: 2, costMultiplier: 1.5, successRate: 0.315, destroyRate: 0.0137, label: 'Mode 2 (1.5× Cost)' },
    { mode: 3, costMultiplier: 2.25, successRate: 0.315, destroyRate: 0.00685, label: 'Mode 3 (2.25× Cost)' },
    { mode: 4, costMultiplier: 3.0, successRate: 0.315, destroyRate: 0, label: 'Mode 4 (Safeguard 3×)' },
  ],
  16: [
    { mode: 1, costMultiplier: 1.0, successRate: 0.315, destroyRate: 0.02055, label: 'Mode 1 (Standard)' },
    { mode: 2, costMultiplier: 1.5, successRate: 0.315, destroyRate: 0.0137, label: 'Mode 2 (1.5× Cost)' },
    { mode: 3, costMultiplier: 2.25, successRate: 0.315, destroyRate: 0.00685, label: 'Mode 3 (2.25× Cost)' },
    { mode: 4, costMultiplier: 3.0, successRate: 0.315, destroyRate: 0, label: 'Mode 4 (Safeguard 3×)' },
  ],
  17: [
    { mode: 1, costMultiplier: 1.0, successRate: 0.1575, destroyRate: 0.0674, label: 'Mode 1 (Standard)' },
    { mode: 2, costMultiplier: 1.5, successRate: 0.1575, destroyRate: 0.042125, label: 'Mode 2 (1.5× Cost)' },
    { mode: 3, costMultiplier: 2.25, successRate: 0.1575, destroyRate: 0.0210625, label: 'Mode 3 (2.25× Cost)' },
    { mode: 4, costMultiplier: 3.0, successRate: 0.1575, destroyRate: 0, label: 'Mode 4 (Safeguard 3×)' },
  ],
  18: [
    { mode: 1, costMultiplier: 1.0, successRate: 0.1575, destroyRate: 0.0674, label: 'Mode 1 (Standard)' },
    { mode: 2, costMultiplier: 2.0, successRate: 0.126, destroyRate: 0.0437, label: 'Mode 2 (2.0× Cost)' },
    { mode: 3, costMultiplier: 3.5, successRate: 0.105, destroyRate: 0.0179, label: 'Mode 3 (3.5× Cost)' },
    { mode: 4, costMultiplier: 6.5, successRate: 0.084, destroyRate: 0, label: 'Mode 4 (No Boom 6.5×)' },
  ],
  19: [
    { mode: 1, costMultiplier: 1.0, successRate: 0.1575, destroyRate: 0.08425, label: 'Mode 1 (Standard)' },
    { mode: 2, costMultiplier: 2.0, successRate: 0.126, destroyRate: 0.06118, label: 'Mode 2 (2.0× Cost)' },
    { mode: 3, costMultiplier: 3.5, successRate: 0.105, destroyRate: 0.0358, label: 'Mode 3 (3.5× Cost)' },
    { mode: 4, costMultiplier: 6.5, successRate: 0.084, destroyRate: 0, label: 'Mode 4 (No Boom 6.5×)' },
  ],
  20: [
    { mode: 1, costMultiplier: 1.0, successRate: 0.315, destroyRate: 0.10275, label: 'Mode 1 (Standard)' },
    { mode: 2, costMultiplier: 2.0, successRate: 0.2625, destroyRate: 0.07375, label: 'Mode 2 (2.0× Cost)' },
    { mode: 3, costMultiplier: 3.5, successRate: 0.21, destroyRate: 0.0395, label: 'Mode 3 (3.5× Cost)' },
    { mode: 4, costMultiplier: 6.5, successRate: 0.1575, destroyRate: 0, label: 'Mode 4 (No Boom 6.5×)' },
  ],
  21: [
    { mode: 1, costMultiplier: 1.0, successRate: 0.1575, destroyRate: 0.126375, label: 'Mode 1 (Standard)' },
    { mode: 2, costMultiplier: 2.0, successRate: 0.126, destroyRate: 0.0874, label: 'Mode 2 (2.0× Cost)' },
    { mode: 3, costMultiplier: 3.5, successRate: 0.105, destroyRate: 0.04475, label: 'Mode 3 (3.5× Cost)' },
    { mode: 4, costMultiplier: 6.5, successRate: 0.084, destroyRate: 0, label: 'Mode 4 (No Boom 6.5×)' },
  ],
};

export function getQuanahBaseQcCost(itemLevel: number, star: number): number {
  if (star < 0 || star > 29) {
    throw new RangeError(`Invalid star level: ${star}`);
  }
  if (star < 5) return 10;
  if (star < 10) return 20;
  if (star < 15) return 30;
  return Math.round((Math.pow(itemLevel, 3) * Math.pow(star + 1, 2.7)) / 2e8);
}

const GMS_MESO_DIVISORS: Readonly<Record<number, number>> = {
  10: 400,
  11: 220,
  12: 150,
  13: 110,
  14: 75,
  15: 200,
  16: 200,
  17: 150,
  18: 70,
  19: 45,
  20: 200,
  21: 125,
};

export function getGmsBaseMesoCost(itemLevel: number, star: number): number {
  if (star < 0 || star > 29) {
    throw new RangeError(`Invalid star level: ${star}`);
  }
  const L = Math.floor(itemLevel / 10) * 10;
  let raw: number;
  if (star < 10) {
    raw = 1000 + (Math.pow(L, 3) * (star + 1)) / 25;
  } else {
    const div = star <= 21 ? GMS_MESO_DIVISORS[star]! : 200;
    raw = 1000 + (Math.pow(L, 3) * Math.pow(star + 1, 2.7)) / div;
  }
  return Math.round(raw / 100) * 100;
}

export function getMaxStarForLevel(itemLevel: number, customCap?: number): number {
  let levelCap: number;
  if (itemLevel <= 94) levelCap = 5;
  else if (itemLevel <= 107) levelCap = 8;
  else if (itemLevel <= 117) levelCap = 10;
  else if (itemLevel <= 127) levelCap = 15;
  else if (itemLevel <= 137) levelCap = 20;
  else levelCap = 30;

  return customCap !== undefined ? Math.min(levelCap, customCap) : levelCap;
}

export function getModeSpec(star: number, mode: EnhancementMode): EnhancementModeSpec {
  const specs = ENHANCEMENT_MODES_V269[star];
  if (!specs) {
    const row = STARFORCE_BASE_RATES_V271[star];
    if (!row) {
      throw new RangeError(`Invalid star level: ${star}`);
    }
    return {
      mode: 1,
      costMultiplier: 1.0,
      successRate: row.bakedSuccess,
      destroyRate: row.bakedDestroy,
      label: 'Mode 1 (Standard)',
    };
  }
  return specs[mode - 1] ?? specs[0]!;
}

// Per-star gains for stars 16..30 (index 0 = star 15->16, index 14 = star 29->30)
type LevelBracket = 130 | 140 | 150 | 160 | 200 | 250;

const ARMOR_STAT_GAINS_16_30: Readonly<Record<LevelBracket, readonly number[]>> = {
  130: [7, 7, 7, 7, 7, 9, 9, 0, 0, 0, 0, 0, 0, 0, 0],
  140: [9, 9, 9, 9, 9, 11, 11, 0, 0, 0, 0, 0, 0, 0, 0],
  150: [11, 11, 11, 11, 11, 13, 13, 0, 0, 0, 0, 0, 0, 0, 0],
  160: [13, 13, 13, 13, 13, 15, 15, 0, 0, 0, 0, 0, 0, 0, 0],
  200: [15, 15, 15, 15, 15, 17, 17, 0, 0, 0, 0, 0, 0, 0, 0],
  250: [17, 17, 17, 17, 17, 19, 19, 0, 0, 0, 0, 0, 0, 0, 0],
};

const ARMOR_ATT_GAINS_16_30: Readonly<Record<LevelBracket, readonly number[]>> = {
  130: [7, 8, 9, 10, 11, 13, 15, 17, 19, 21, 22, 23, 24, 25, 26],
  140: [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 23, 24, 25, 26, 27],
  150: [9, 10, 11, 12, 13, 15, 17, 19, 21, 23, 24, 25, 26, 27, 28],
  160: [10, 11, 12, 13, 14, 17, 19, 21, 23, 25, 26, 27, 28, 29, 30],
  200: [12, 13, 14, 15, 16, 19, 21, 23, 25, 27, 28, 29, 30, 31, 32],
  250: [14, 15, 16, 17, 18, 21, 23, 25, 27, 29, 30, 31, 32, 33, 34],
};

const WEAPON_ATT_GAINS_16_30: Readonly<Record<LevelBracket, readonly number[]>> = {
  130: [6, 7, 7, 8, 9, 11, 12, 30, 31, 32, 33, 34, 35, 36, 37],
  140: [7, 8, 8, 9, 10, 12, 13, 31, 32, 33, 34, 35, 36, 37, 38],
  150: [8, 9, 9, 10, 11, 13, 14, 32, 33, 34, 35, 36, 37, 38, 39],
  160: [9, 9, 10, 11, 12, 14, 15, 33, 34, 35, 36, 37, 38, 39, 40],
  200: [13, 13, 14, 14, 15, 16, 17, 34, 35, 36, 37, 38, 39, 40, 41],
  250: [16, 16, 17, 17, 18, 20, 21, 36, 37, 38, 39, 40, 41, 42, 43],
};

const GLOVE_EXTRA_ATT_STARS = new Set([4, 6, 8, 10, 12, 13, 14]);

function getLevelBracket(itemLevel: number): LevelBracket {
  if (itemLevel >= 250) return 250;
  if (itemLevel >= 200) return 200;
  if (itemLevel >= 160) return 160;
  if (itemLevel >= 150) return 150;
  if (itemLevel >= 140) return 140;
  return 130;
}

export interface StarForceStatDelta {
  readonly stat: number;
  readonly attack: number;
  readonly hp: number;
}

export function getStarForceStatDelta(
  itemLevel: number,
  fromStar: number,
  toStar: number,
  slot: EquipSlot,
  baseWeaponAttack = 0,
): StarForceStatDelta {
  if (toStar <= fromStar) {
    return { stat: 0, attack: 0, hp: 0 };
  }
  const bracket = getLevelBracket(itemLevel);
  const isWeapon = slot === 'weapon';
  const isGlove = slot === 'gloves';
  const getsHp =
    slot === 'hat' ||
    slot === 'top' ||
    slot === 'bottom' ||
    slot === 'overall' ||
    slot === 'cape' ||
    slot === 'ring' ||
    slot === 'pendant' ||
    slot === 'belt' ||
    slot === 'shoulder' ||
    slot === 'weapon' ||
    slot === 'secondary';

  let totalStat = 0;
  let totalAtt = 0;
  let totalHp = 0;
  let simulatedWeaponAtt = baseWeaponAttack;

  for (let s = fromStar; s < toStar; s++) {
    if (s < 15) {
      totalStat += s < 5 ? 2 : 3;
      if (isGlove && GLOVE_EXTRA_ATT_STARS.has(s)) {
        totalAtt += 1;
      }
      if (isWeapon && simulatedWeaponAtt > 0) {
        const gain = 1 + Math.floor(simulatedWeaponAtt * 0.02);
        totalAtt += gain;
        simulatedWeaponAtt += gain;
      }
      if (getsHp) {
        if (s < 3) totalHp += 5;
        else if (s < 5) totalHp += 10;
        else if (s < 7) totalHp += 15;
        else if (s < 9) totalHp += 20;
        else totalHp += 25;
      }
    } else {
      const idx = s - 15;
      totalStat += ARMOR_STAT_GAINS_16_30[bracket][idx] ?? 0;
      const attGain = isWeapon
        ? (WEAPON_ATT_GAINS_16_30[bracket][idx] ?? 0)
        : (ARMOR_ATT_GAINS_16_30[bracket][idx] ?? 0);
      totalAtt += attGain;
    }
  }

  return { stat: totalStat, attack: totalAtt, hp: totalHp };
}
