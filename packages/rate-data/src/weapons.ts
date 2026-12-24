import { getWeaponFlameLineValue } from './flames.ts';
import { getStarForceStatDelta } from './starforce.ts';

export interface BowTierPreset {
  readonly id: string;
  readonly label: string;
  readonly itemLevel: number;
  readonly bowBaseAtt: number;
  readonly isFlameAdvantaged: boolean;
}

/**
 * Standardized "Bow" Base ATT reference table used by MapleStory's in-game
 * Combat Power weapon conversion (normalized to a Bow of the same set/tier).
 */
export const BOW_TIER_PRESETS: readonly BowTierPreset[] = [
  { id: 'destiny', label: 'Destiny (Lv. 250)', itemLevel: 250, bowBaseAtt: 349, isFlameAdvantaged: true },
  { id: 'genesis', label: 'Genesis (Lv. 200 Standard)', itemLevel: 200, bowBaseAtt: 318, isFlameAdvantaged: true },
  { id: 'arcane', label: 'Arcane / Genesis Gram & Ren (Lv. 200)', itemLevel: 200, bowBaseAtt: 276, isFlameAdvantaged: true },
  { id: 'libae', label: 'Libae Supercharged / AbsoLab (Lv. 160)', itemLevel: 160, bowBaseAtt: 192, isFlameAdvantaged: true },
  { id: 'fafnir', label: 'Fafnir / CRA (Lv. 150)', itemLevel: 150, bowBaseAtt: 160, isFlameAdvantaged: true },
  { id: 'utgard', label: 'Utgard / Pensalir (Lv. 140)', itemLevel: 140, bowBaseAtt: 118, isFlameAdvantaged: false },
];

export function inferBowBaseAttack(weaponName: string, itemLevel: number): number {
  const n = weaponName.toLowerCase();
  if (n.includes('destiny')) return 349;
  // Verified to Diff=0 in GMS: newer/GMS-exclusive Genesis weapons (Erel Genesis Gram,
  // Ren Genesis Illusory Sword) fall back to the Lv. 200 Arcane Bow (276) in CP conversion.
  if (n.includes('genesis')) {
    if (n.includes('gram') || n.includes('illusory')) return 276;
    return 318;
  }
  // Verified to Diff=0 on both 2★ (-108) and 21★ (-179): Lv. 160 Libae converts to Lv. 160 Bow (192).
  if (n.includes('libae')) return 192;
  if (n.includes('arcane')) return 276;
  if (n.includes('absolab') || n.includes('sweetwater')) return 192;
  if (n.includes('fafnir')) return 160;
  if (n.includes('utgard') || n.includes('pensalir')) return 118;

  if (itemLevel >= 250) return 349;
  if (itemLevel >= 200) return 276;
  if (itemLevel >= 160) return 192;
  if (itemLevel >= 150) return 160;
  if (itemLevel >= 140) return 118;
  return 100;
}

export interface WeaponBowConversionInput {
  readonly itemLevel: number;
  readonly stars: number;
  readonly weaponBaseAtt: number;
  readonly weaponSfAtt: number;
  readonly weaponFlameAtt: number;
  readonly weaponOtherAtt?: number;
  readonly isFlameAdvantaged: boolean;
  /** Optional explicit weapon ATT flame tier (1..7); inferred from weaponFlameAtt if omitted. */
  readonly weaponFlameTier?: number;
  /** Equivalent Bow Base ATT for this weapon tier (e.g., 276 Arcane/Libae, 318 Genesis, 349 Destiny). */
  readonly bowBaseAtt: number;
  /** Optional manual override for (Bow Total ATT - Weapon Total ATT) when verifying exact CP. */
  readonly manualAttDeltaOverride?: number;
}

export interface WeaponBowConversionResult {
  readonly weaponTotalAtt: number;
  readonly bowBaseAtt: number;
  readonly bowSfAtt: number;
  readonly bowFlameAtt: number;
  readonly bowTotalAtt: number;
  readonly inferredFlameTier: number;
  /** Exact flat ATT delta applied to CP base ATT: bowTotalAtt - weaponTotalAtt */
  readonly attDelta: number;
}

export function inferWeaponAttFlameTier(
  weaponBaseAtt: number,
  weaponFlameAtt: number,
  itemLevel: number,
  isFlameAdvantaged: boolean,
): number {
  if (weaponFlameAtt <= 0 || weaponBaseAtt <= 0) return 0;
  const minTier = isFlameAdvantaged ? 3 : 1;
  const maxTier = isFlameAdvantaged ? 7 : 5;
  let bestTier = 0;
  let bestDiff = Infinity;
  for (let t = minTier; t <= maxTier; t++) {
    const val = getWeaponFlameLineValue('att', t, itemLevel, weaponBaseAtt, isFlameAdvantaged);
    const diff = Math.abs(val - weaponFlameAtt);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestTier = t;
    }
  }
  return bestTier;
}

/**
 * Converts an equipped weapon's Base + Star Force + Flame ATT into the equivalent
 * Bow's ATT with matching stars and flame tier, as required by MapleStory's
 * in-game Combat Power formula.
 */
export function computeWeaponBowConversion(
  input: WeaponBowConversionInput,
): WeaponBowConversionResult {
  const otherAtt = input.weaponOtherAtt ?? 0;
  const weaponTotalAtt =
    input.weaponBaseAtt + input.weaponSfAtt + input.weaponFlameAtt + otherAtt;

  if (input.manualAttDeltaOverride !== undefined) {
    const bowTotalAtt = weaponTotalAtt + input.manualAttDeltaOverride;
    return {
      weaponTotalAtt,
      bowBaseAtt: input.bowBaseAtt,
      bowSfAtt: input.weaponSfAtt,
      bowFlameAtt: input.weaponFlameAtt,
      bowTotalAtt,
      inferredFlameTier: input.weaponFlameTier ?? 0,
      attDelta: input.manualAttDeltaOverride,
    };
  }

  // If the weapon already matches the bow's base ATT, delta is strictly 0
  if (input.weaponBaseAtt <= 0 || input.bowBaseAtt <= 0 || input.weaponBaseAtt === input.bowBaseAtt) {
    return {
      weaponTotalAtt,
      bowBaseAtt: input.bowBaseAtt,
      bowSfAtt: input.weaponSfAtt,
      bowFlameAtt: input.weaponFlameAtt,
      bowTotalAtt: weaponTotalAtt,
      inferredFlameTier:
        input.weaponFlameTier ??
        inferWeaponAttFlameTier(
          input.weaponBaseAtt,
          input.weaponFlameAtt,
          input.itemLevel,
          input.isFlameAdvantaged,
        ),
      attDelta: 0,
    };
  }

  const bowSfAtt = getStarForceStatDelta(
    input.itemLevel,
    0,
    input.stars,
    'weapon',
    input.bowBaseAtt,
  ).attack;

  const inferredFlameTier =
    input.weaponFlameTier !== undefined
      ? input.weaponFlameTier
      : inferWeaponAttFlameTier(
          input.weaponBaseAtt,
          input.weaponFlameAtt,
          input.itemLevel,
          input.isFlameAdvantaged,
        );

  const bowFlameAtt =
    inferredFlameTier > 0
      ? getWeaponFlameLineValue(
          'att',
          inferredFlameTier,
          input.itemLevel,
          input.bowBaseAtt,
          input.isFlameAdvantaged,
        )
      : 0;

  const bowTotalAtt = input.bowBaseAtt + bowSfAtt + bowFlameAtt + otherAtt;
  return {
    weaponTotalAtt,
    bowBaseAtt: input.bowBaseAtt,
    bowSfAtt,
    bowFlameAtt,
    bowTotalAtt,
    inferredFlameTier,
    attDelta: bowTotalAtt - weaponTotalAtt,
  };
}
