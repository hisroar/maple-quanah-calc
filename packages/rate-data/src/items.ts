import type { EnhancementMode, EquipSlot } from './types.ts';

export const DROP_MESO_ELIGIBLE_SLOTS: readonly EquipSlot[] = [
  'ring',
  'pendant',
  'face',
  'eye',
  'earring',
];

const DROP_MESO_SLOT_SET = new Set<EquipSlot>(DROP_MESO_ELIGIBLE_SLOTS);

export function isDropMesoEligibleSlot(slot: EquipSlot): boolean {
  return DROP_MESO_SLOT_SET.has(slot);
}

export type StarForcePresetId =
  | 'spare_p90'
  | 'spare_p95'
  | 'sanity'
  | 'auto'
  | 'no_safeguard'
  | 'safeguard_15_17'
  | 'safe_step_m3_m4'
  | 'full_safeguard_m4'
  | 'custom';

export const STARFORCE_PRESET_LABELS: Readonly<Record<StarForcePresetId, string>> = {
  spare_p90: 'Spare-Aware P90 (≥90% within Spares)',
  spare_p95: 'Spare-Aware P95 (≥95% within Spares)',
  sanity: 'Sanity (Best Boom/Cost Knee)',
  auto: 'Auto (Expected Cost Optimizer)',
  no_safeguard: 'Raw Tap (Mode 1 · No Safeguard)',
  safeguard_15_17: 'Safeguard 15–17★ (Mode 4 → Mode 1)',
  safe_step_m3_m4: 'Rare Accessory (Mode 3, Mode 4 at 21★)',
  full_safeguard_m4: 'Full Safeguard (Mode 4 All the Way · 0% Boom)',
  custom: 'Custom (Per-Star Mode 1–4)',
};

export function isInfiniteSparesDefaultCategory(
  category: RecommendedSpareCategory | undefined,
): boolean {
  return category === 'libae' || category === 'cra';
}

export type RecommendedSpareCategory =
  | 'libae'
  | 'cra'
  | 'gollux'
  | 'dawn'
  | 'arcane'
  | 'eternal'
  | 'pitched'
  | 'mapae'
  | 'default';

export interface EquipmentCapabilities {
  readonly canStarForce: boolean;
  readonly canPotential: boolean;
  readonly canFlame: boolean;
  readonly isEventRing: boolean;
  readonly isSpecialSkillRing: boolean;
  readonly isPitchedBoss: boolean;
  readonly isRareSafeguardAccessory: boolean;
  readonly isGreedPendant: boolean;
  readonly recommendedSpareCategory: RecommendedSpareCategory;
  readonly defaultSfPreset: StarForcePresetId;
  readonly reason?: string;
}

export interface ClassifyEquipmentOptions {
  readonly isMapaeBadge?: boolean;
  readonly isHologram?: boolean;
  readonly starForceBlockedByOcr?: boolean;
  readonly flameBlockedByOcr?: boolean;
  readonly potentialBlockedByOcr?: boolean;
  readonly serverMode?: 'quanah' | 'heroic';
}

const SLOTS_WITH_STANDARD_STARFORCE = new Set<EquipSlot>([
  'weapon',
  'hat',
  'top',
  'bottom',
  'overall',
  'shoes',
  'gloves',
  'cape',
  'shoulder',
  'face',
  'eye',
  'earring',
  'ring',
  'pendant',
  'belt',
  'heart',
]);

const SLOTS_WITH_STANDARD_POTENTIAL = new Set<EquipSlot>([
  'weapon',
  'secondary',
  'emblem',
  'hat',
  'top',
  'bottom',
  'overall',
  'shoes',
  'gloves',
  'cape',
  'shoulder',
  'face',
  'eye',
  'earring',
  'ring',
  'pendant',
  'belt',
  'heart',
]);

const SLOTS_WITH_STANDARD_FLAME = new Set<EquipSlot>([
  'weapon',
  'hat',
  'top',
  'bottom',
  'overall',
  'shoes',
  'gloves',
  'cape',
  'face',
  'eye',
  'earring',
  'pendant',
  'belt',
  'pocket',
]);

const SPECIAL_SKILL_RING_RE =
  /\b(?:Ring of Restraint|Continuous Ring|Weapon Jump|Risk Taker|Crisis\s*HM|Totalling Ring|Overdrive Ring|Reflective Ring|Ultimate Ring|Tower Enhancement|Ring of Torment|Critical Damage Ring|Levelled\s+Ring|Restraint\s+Ring)\b/i;

const NON_POT_EVENT_RING_RE =
  /\b(?:Deep Dark Critical|Adventure Deep Dark|Abyss Hunter'?s?)\b/i;

const POTTABLE_NON_SF_EVENT_RING_RE =
  /\b(?:Eternal Flame Ring|(?:Heroic|Reboot)\s+Awake Ring|\bAwake Ring|(?:Heroic|Reboot)\s+Tenebris(?:\s+Expedition)?\s+Ring|Tenebris(?:\s+Expedition)?\s+Ring|Glory Guard Ring(?:\s*:\s*Justicar)?|Chaos Ring|(?:SS\s+Rank\s+)?(?:Master\s+)?Jewel Ring|Synergy Ring|(?:Heroic\s+|Reboot\s+)?Cosmos Ring|(?:Heroic\s+|Reboot\s+)?Vengeful Ring|(?:Complete\s+|Powerful\s+)?Onyx Ring|Sylph Ring)\b/i;

const PITCHED_BOSS_RE =
  /\b(?:Berserked|Magic Eyepatch|Source of Suffering|Commanding Force Earring|Dreamy Belt|Endless Terror|Total Control|Genesis Badge|Mitra'?s Rage|Cursed\s+\w+\s+Spellbook|Black Heart|Whisper of the Source|Oath of Death|Immortal Legacy)\b/i;

const RARE_SAFEGUARD_ACCESSORY_RE =
  /\b(?:Guardian Angel Ring|Slime Ring|Daybreak Pendant)\b/i;

export function classifyEquipmentCapabilities(
  name: string,
  slot: EquipSlot,
  options: ClassifyEquipmentOptions = {},
): EquipmentCapabilities {
  const cleanName = name.trim();
  const isHologram =
    Boolean(options.isHologram) || /^\s*\[Hologram\]/i.test(cleanName);
  const isMapaeBadge =
    Boolean(options.isMapaeBadge) ||
    (slot === 'badge' && /\bmapae\b/i.test(cleanName));

  const isPitchedBoss = !isHologram && PITCHED_BOSS_RE.test(cleanName);
  const isRareSafeguardAccessory =
    !isHologram && RARE_SAFEGUARD_ACCESSORY_RE.test(cleanName);
  const isGreedPendant = /\bGreed\s+Pendant\b/i.test(cleanName);

  const isSpecialSkillRing =
    slot === 'ring' && SPECIAL_SKILL_RING_RE.test(cleanName);
  const isNonPotEventRing =
    slot === 'ring' && !isSpecialSkillRing && NON_POT_EVENT_RING_RE.test(cleanName);
  const isPotEventRing =
    slot === 'ring' &&
    !isSpecialSkillRing &&
    !isNonPotEventRing &&
    POTTABLE_NON_SF_EVENT_RING_RE.test(cleanName);
  const isEventRing = isNonPotEventRing || isPotEventRing;

  let canStarForce = SLOTS_WITH_STANDARD_STARFORCE.has(slot);
  let canPotential = SLOTS_WITH_STANDARD_POTENTIAL.has(slot);
  let canFlame = SLOTS_WITH_STANDARD_FLAME.has(slot);
  let reason: string | undefined;

  if (isHologram) {
    canStarForce = false;
    canPotential = false;
    canFlame = false;
    reason = 'Temporary [Hologram] gear cannot be enhanced with Quanah Crystals.';
  } else if (isSpecialSkillRing) {
    canStarForce = false;
    canPotential = false;
    canFlame = false;
    reason = 'Special Skill Ring (Oz) cannot be star forced, potentialed, or flamed.';
  } else if (isNonPotEventRing) {
    canStarForce = false;
    canPotential = false;
    canFlame = false;
    reason = 'Event ring without Potential or Star Force slots.';
  } else if (isPotEventRing) {
    canStarForce = false;
    canPotential = true;
    canFlame = false;
    reason = 'Event ring cannot be Star Forced.';
  } else if (slot === 'secondary') {
    canPotential = true;
    const isAstra = /\bAstra\b/i.test(cleanName);
    const isKatara = /\b(?:Katara|Rapid Edge)\b/i.test(cleanName);
    const isSfShield =
      /\b(?:Shield|Terminus Defender|Fearless Prelude|Deimos)\b/i.test(cleanName) &&
      !/\b(?:Force|Soul)\s*Shield\b/i.test(cleanName);
    canStarForce = isAstra || isKatara || isSfShield;
    canFlame = isKatara;
    if (!canStarForce) {
      reason = 'Standard Secondary weapon cannot be Star Forced.';
    }
  } else if (slot === 'emblem') {
    canStarForce = false;
    canPotential = true;
    canFlame = false;
    reason = 'Emblems cannot be Star Forced or Flamed.';
  } else if (slot === 'badge') {
    if (isMapaeBadge) {
      canStarForce = true;
      canPotential = false;
      canFlame = false;
      reason = "Inspector's Mapae star forces with Mapae Fragments only.";
    } else if (/\b(?:Ghost Ship Exorcist|Sengoku Hakase)\b/i.test(cleanName)) {
      canStarForce = true;
      canPotential = true;
      canFlame = false;
    } else {
      canStarForce = false;
      canPotential = false;
      canFlame = false;
      reason = 'Standard badges cannot be Star Forced or Potentialed.';
    }
  } else if (slot === 'heart') {
    if (/\bBlack\s*Heart\b/i.test(cleanName)) {
      canStarForce = false;
      canPotential = false;
      canFlame = false;
      reason = 'Black Heart comes pre-scrolled/pre-potentialed and is excluded from progression.';
    } else {
      canStarForce = true;
      canPotential = true;
      canFlame = false;
    }
  } else if (slot === 'pocket' || slot === 'medal' || slot === 'title') {
    canStarForce = false;
    canPotential = false;
    canFlame = slot === 'pocket';
    reason = `${slot} slot cannot be Star Forced or Potentialed.`;
  }

  if (options.starForceBlockedByOcr) {
    canStarForce = false;
  }
  if (options.potentialBlockedByOcr) {
    canPotential = false;
  }
  if (options.flameBlockedByOcr) {
    canFlame = false;
  }

  let recommendedSpareCategory: RecommendedSpareCategory = 'default';
  if (isMapaeBadge) {
    recommendedSpareCategory = 'mapae';
  } else if (isPitchedBoss) {
    recommendedSpareCategory = 'pitched';
  } else if (isRareSafeguardAccessory || /\b(?:Estella|Twilight Mark)\b/i.test(cleanName)) {
    recommendedSpareCategory = 'dawn';
  } else if (/\blibae\b/i.test(cleanName)) {
    recommendedSpareCategory = 'libae';
  } else if (!isEventRing && /\beternal\b/i.test(cleanName)) {
    recommendedSpareCategory = 'eternal';
  } else if (/\barcane\s*umbra\b/i.test(cleanName)) {
    recommendedSpareCategory = 'arcane';
  } else if (/\bgollux\b/i.test(cleanName)) {
    recommendedSpareCategory = 'gollux';
  } else if (/\b(?:fafnir|royal|eagle eye|trixter)\b/i.test(cleanName)) {
    recommendedSpareCategory = 'cra';
  }

  let defaultSfPreset: StarForcePresetId = 'auto';
  if (canStarForce) {
    if (isPitchedBoss) {
      defaultSfPreset = 'full_safeguard_m4';
    } else if (isRareSafeguardAccessory) {
      defaultSfPreset =
        options.serverMode === 'heroic' ? 'safeguard_15_17' : 'full_safeguard_m4';
    }
  }

  return {
    canStarForce,
    canPotential,
    canFlame,
    isEventRing,
    isSpecialSkillRing,
    isPitchedBoss,
    isRareSafeguardAccessory,
    isGreedPendant,
    recommendedSpareCategory,
    defaultSfPreset,
    reason,
  };
}

export function resolveStarForcePresetModes(
  preset: StarForcePresetId,
  customModes?: Readonly<Record<number, EnhancementMode>>,
): Readonly<Record<number, EnhancementMode>> | null {
  switch (preset) {
    case 'auto':
    case 'spare_p90':
    case 'spare_p95':
    case 'sanity':
      return null;
    case 'no_safeguard':
      return { 15: 1, 16: 1, 17: 1, 18: 1, 19: 1, 20: 1, 21: 1 };
    case 'safeguard_15_17':
      return { 15: 4, 16: 4, 17: 4, 18: 1, 19: 1, 20: 1, 21: 1 };
    case 'safe_step_m3_m4':
      return { 15: 3, 16: 3, 17: 3, 18: 3, 19: 3, 20: 3, 21: 4 };
    case 'full_safeguard_m4':
      return { 15: 4, 16: 4, 17: 4, 18: 4, 19: 4, 20: 4, 21: 4 };
    case 'custom': {
      const out: Record<number, EnhancementMode> = {};
      for (let s = 15; s <= 21; s++) {
        out[s] = customModes?.[s] ?? 1;
      }
      return out;
    }
  }
}
