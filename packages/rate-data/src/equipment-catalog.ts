import type { RecommendedSpareCategory } from './items.ts';
import type { ClassProfile, EquipSlot, StatType } from './types.ts';

export type EquipmentStatPattern = 'all' | 'pri_sec' | 'fixed';

export interface EquipmentCatalogItem {
  readonly id: string;
  readonly name: string;
  readonly slot: EquipSlot;
  readonly itemLevel: number;
  readonly statPattern: EquipmentStatPattern;
  /** Used when statPattern is 'all' or 'pri_sec'. */
  readonly baseStatValue?: number;
  /** Optional base Max HP (e.g., Android Hearts). */
  readonly baseHp?: number;
  /** Used when statPattern is 'fixed' (e.g., Cursed Spellbooks). */
  readonly fixedBaseStat?: Partial<Record<StatType, number>>;
  readonly baseAttack: number;
  /** For weapons: standard Bow-tier base ATT; class-adjusted by computeCatalogWeaponBaseAttack. */
  readonly baseWeaponAttack?: number;
  readonly maxStars: number;
  readonly canStarForce: boolean;
  readonly canPotential: boolean;
  readonly canFlame: boolean;
  readonly isFlameAdvantaged: boolean;
  readonly isLibae?: boolean;
  readonly isMapaeBadge?: boolean;
  readonly isSpecialSkillRing?: boolean;
  readonly quanahOnly?: boolean;
  readonly spareCategory: RecommendedSpareCategory;
  readonly defaultRole?: 'damage' | 'drop';
  /** Extra lowercase substring patterns to recognize existing item names. */
  readonly matchTerms?: readonly string[];
}

export const EQUIPMENT_CATALOG: readonly EquipmentCatalogItem[] = [
  // ======================== RINGS ========================
  {
    id: 'ring-superior-gollux',
    name: 'Superior Gollux Ring',
    slot: 'ring',
    itemLevel: 150,
    statPattern: 'all',
    baseStatValue: 10,
    baseAttack: 8,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'gollux',
    matchTerms: ['superior gollux ring', 'sup gollux ring'],
  },
  {
    id: 'ring-kanna-treasure',
    name: "Kanna's Treasure",
    slot: 'ring',
    itemLevel: 140,
    statPattern: 'all',
    baseStatValue: 5,
    baseAttack: 1,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ["kanna's treasure", 'kanna treasure', 'kt ring'],
  },
  {
    id: 'ring-guardian-angel',
    name: 'Guardian Angel Ring',
    slot: 'ring',
    itemLevel: 160,
    statPattern: 'all',
    baseStatValue: 5,
    baseAttack: 2,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'dawn',
    matchTerms: ['guardian angel ring', 'slime ring'],
  },
  {
    id: 'ring-endless-terror',
    name: 'Endless Terror',
    slot: 'ring',
    itemLevel: 200,
    statPattern: 'all',
    baseStatValue: 5,
    baseAttack: 4,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'pitched',
    matchTerms: ['endless terror', 'eternal terror'],
  },
  {
    id: 'ring-event-eternal-flame',
    name: 'Eternal Flame Ring',
    slot: 'ring',
    itemLevel: 120,
    statPattern: 'all',
    baseStatValue: 40,
    baseAttack: 25,
    maxStars: 0,
    canStarForce: false,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['eternal flame ring', 'event ring'],
  },
  {
    id: 'ring-event-tenebris',
    name: 'Tenebris Expedition Ring',
    slot: 'ring',
    itemLevel: 120,
    statPattern: 'all',
    baseStatValue: 40,
    baseAttack: 25,
    maxStars: 0,
    canStarForce: false,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['tenebris'],
  },
  {
    id: 'ring-event-awake',
    name: 'Awake Ring',
    slot: 'ring',
    itemLevel: 120,
    statPattern: 'all',
    baseStatValue: 40,
    baseAttack: 25,
    maxStars: 0,
    canStarForce: false,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['awake ring'],
  },
  {
    id: 'ring-event-glory-guard',
    name: 'Glory Guard Ring: Justicar',
    slot: 'ring',
    itemLevel: 120,
    statPattern: 'all',
    baseStatValue: 40,
    baseAttack: 25,
    maxStars: 0,
    canStarForce: false,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['glory guard'],
  },
  {
    id: 'ring-event-master-ss',
    name: 'SS Rank Master Jewel Ring',
    slot: 'ring',
    itemLevel: 120,
    statPattern: 'all',
    baseStatValue: 30,
    baseAttack: 20,
    maxStars: 0,
    canStarForce: false,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['master jewel ring', 'ss ring'],
  },
  {
    id: 'ring-oz-restraint',
    name: 'Ring of Restraint',
    slot: 'ring',
    itemLevel: 110,
    statPattern: 'all',
    baseStatValue: 4,
    baseAttack: 4,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: false,
    isFlameAdvantaged: false,
    isSpecialSkillRing: true,
    spareCategory: 'default',
    matchTerms: ['ring of restraint', 'ror'],
  },
  {
    id: 'ring-oz-continuous',
    name: 'Continuous Ring',
    slot: 'ring',
    itemLevel: 110,
    statPattern: 'all',
    baseStatValue: 4,
    baseAttack: 4,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: false,
    isFlameAdvantaged: false,
    isSpecialSkillRing: true,
    spareCategory: 'default',
    matchTerms: ['continuous ring', 'conti'],
  },

  // ======================== FACE ========================
  {
    id: 'face-twilight-mark',
    name: 'Twilight Mark',
    slot: 'face',
    itemLevel: 140,
    statPattern: 'all',
    baseStatValue: 5,
    baseAttack: 5,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'dawn',
    matchTerms: ['twilight mark'],
  },
  {
    id: 'face-berserked',
    name: 'Berserked',
    slot: 'face',
    itemLevel: 160,
    statPattern: 'all',
    baseStatValue: 10,
    baseAttack: 10,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'pitched',
    matchTerms: ['berserked'],
  },

  // ======================== EYE ========================
  {
    id: 'eye-black-bean-mark',
    name: 'Black Bean Mark',
    slot: 'eye',
    itemLevel: 135,
    statPattern: 'all',
    baseStatValue: 7,
    baseAttack: 1,
    maxStars: 20,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'default',
    matchTerms: ['black bean mark', 'bbm'],
  },
  {
    id: 'eye-papulatus-mark',
    name: 'Papulatus Mark',
    slot: 'eye',
    itemLevel: 145,
    statPattern: 'all',
    baseStatValue: 8,
    baseAttack: 1,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'default',
    matchTerms: ['papulatus mark', 'pap mark'],
  },
  {
    id: 'eye-magic-eyepatch',
    name: 'Magic Eyepatch',
    slot: 'eye',
    itemLevel: 160,
    statPattern: 'all',
    baseStatValue: 15,
    baseAttack: 3,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'pitched',
    matchTerms: ['magic eyepatch', 'eyepatch'],
  },

  // ======================== EARRING ========================
  {
    id: 'earring-superior-gollux',
    name: 'Superior Gollux Earrings',
    slot: 'earring',
    itemLevel: 150,
    statPattern: 'all',
    baseStatValue: 15,
    baseAttack: 10,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: false,
    spareCategory: 'gollux',
    matchTerms: ['superior gollux earring'],
  },
  {
    id: 'earring-estella',
    name: 'Estella Earrings',
    slot: 'earring',
    itemLevel: 160,
    statPattern: 'all',
    baseStatValue: 7,
    baseAttack: 2,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'dawn',
    matchTerms: ['estella'],
  },
  {
    id: 'earring-commanding-force',
    name: 'Commanding Force Earring',
    slot: 'earring',
    itemLevel: 200,
    statPattern: 'all',
    baseStatValue: 7,
    baseAttack: 5,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'pitched',
    matchTerms: ['commanding force', 'cfe'],
  },

  // ======================== PENDANT ========================
  {
    id: 'pendant-greed',
    name: 'Greed Pendant',
    slot: 'pendant',
    itemLevel: 75,
    statPattern: 'all',
    baseStatValue: 3,
    baseAttack: 0,
    maxStars: 5,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    defaultRole: 'drop',
    matchTerms: ['greed pendant'],
  },
  {
    id: 'pendant-mechanator',
    name: 'Mechanator Pendant',
    slot: 'pendant',
    itemLevel: 120,
    statPattern: 'all',
    baseStatValue: 10,
    baseAttack: 1,
    maxStars: 15,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'default',
    matchTerms: ['mechanator'],
  },
  {
    id: 'pendant-dominator',
    name: 'Dominator Pendant',
    slot: 'pendant',
    itemLevel: 140,
    statPattern: 'all',
    baseStatValue: 20,
    baseAttack: 3,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'default',
    matchTerms: ['dominator pendant', 'dom pendant'],
  },
  {
    id: 'pendant-daybreak',
    name: 'Daybreak Pendant',
    slot: 'pendant',
    itemLevel: 140,
    statPattern: 'all',
    baseStatValue: 8,
    baseAttack: 2,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'dawn',
    matchTerms: ['daybreak pendant'],
  },
  {
    id: 'pendant-superior-gollux',
    name: 'Superior Gollux Pendant',
    slot: 'pendant',
    itemLevel: 150,
    statPattern: 'all',
    baseStatValue: 28,
    baseAttack: 5,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: false,
    spareCategory: 'gollux',
    matchTerms: ['superior gollux pendant'],
  },
  {
    id: 'pendant-source-of-suffering',
    name: 'Source of Suffering',
    slot: 'pendant',
    itemLevel: 160,
    statPattern: 'all',
    baseStatValue: 10,
    baseAttack: 3,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'pitched',
    matchTerms: ['source of suffering', 'sos'],
  },

  // ======================== BELT ========================
  {
    id: 'belt-superior-gollux',
    name: 'Superior Gollux Belt',
    slot: 'belt',
    itemLevel: 150,
    statPattern: 'all',
    baseStatValue: 60,
    baseAttack: 35,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: false,
    spareCategory: 'gollux',
    matchTerms: ['superior gollux belt'],
  },
  {
    id: 'belt-dreamy',
    name: 'Dreamy Belt',
    slot: 'belt',
    itemLevel: 200,
    statPattern: 'all',
    baseStatValue: 50,
    baseAttack: 6,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'pitched',
    matchTerms: ['dreamy belt'],
  },
  {
    id: 'belt-golden-clover',
    name: 'Golden Clover Belt',
    slot: 'belt',
    itemLevel: 140,
    statPattern: 'all',
    baseStatValue: 18,
    baseAttack: 1,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'default',
    matchTerms: ['golden clover belt', 'enraged zakum belt'],
  },

  // ======================== POCKET ========================
  {
    id: 'pocket-pink-holy-cup',
    name: 'Pink Holy Cup',
    slot: 'pocket',
    itemLevel: 140,
    statPattern: 'all',
    baseStatValue: 5,
    baseAttack: 5,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'default',
    matchTerms: ['pink holy cup'],
  },
  {
    id: 'pocket-spellbook-red',
    name: 'Cursed Red Spellbook',
    slot: 'pocket',
    itemLevel: 160,
    statPattern: 'fixed',
    fixedBaseStat: { STR: 20, DEX: 10, INT: 10, LUK: 10 },
    baseAttack: 10,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'pitched',
    matchTerms: ['cursed red spellbook', 'red spellbook'],
  },
  {
    id: 'pocket-spellbook-blue',
    name: 'Cursed Blue Spellbook',
    slot: 'pocket',
    itemLevel: 160,
    statPattern: 'fixed',
    fixedBaseStat: { STR: 10, DEX: 10, INT: 20, LUK: 10 },
    baseAttack: 10,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'pitched',
    matchTerms: ['cursed blue spellbook', 'blue spellbook'],
  },
  {
    id: 'pocket-spellbook-green',
    name: 'Cursed Green Spellbook',
    slot: 'pocket',
    itemLevel: 160,
    statPattern: 'fixed',
    fixedBaseStat: { STR: 10, DEX: 20, INT: 10, LUK: 10 },
    baseAttack: 10,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'pitched',
    matchTerms: ['cursed green spellbook', 'green spellbook'],
  },
  {
    id: 'pocket-spellbook-yellow',
    name: 'Cursed Yellow Spellbook',
    slot: 'pocket',
    itemLevel: 160,
    statPattern: 'fixed',
    fixedBaseStat: { STR: 10, DEX: 10, INT: 10, LUK: 20 },
    baseAttack: 10,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'pitched',
    matchTerms: ['cursed yellow spellbook', 'yellow spellbook'],
  },

  // ======================== WEAPON ========================
  {
    id: 'weapon-libae',
    name: "Libae's Supercharged Weapon",
    slot: 'weapon',
    itemLevel: 160,
    statPattern: 'pri_sec',
    baseStatValue: 100,
    baseAttack: 276,
    baseWeaponAttack: 276,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    isLibae: true,
    quanahOnly: true,
    spareCategory: 'libae',
    matchTerms: ['libae'],
  },
  {
    id: 'weapon-arcane',
    name: 'Arcane Umbra Weapon',
    slot: 'weapon',
    itemLevel: 200,
    statPattern: 'pri_sec',
    baseStatValue: 100,
    baseAttack: 276,
    baseWeaponAttack: 276,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'arcane',
    matchTerms: ['arcane umbra'],
  },
  {
    id: 'weapon-genesis',
    name: 'Genesis Weapon',
    slot: 'weapon',
    itemLevel: 200,
    statPattern: 'pri_sec',
    baseStatValue: 150,
    baseAttack: 318,
    baseWeaponAttack: 318,
    maxStars: 22,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'default',
    matchTerms: ['genesis'],
  },

  // ======================== SECONDARY ========================
  {
    id: 'secondary-pno',
    name: 'Princess No Secondary',
    slot: 'secondary',
    itemLevel: 140,
    statPattern: 'pri_sec',
    baseStatValue: 14,
    baseAttack: 9,
    maxStars: 0,
    canStarForce: false,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['princess no', 'p.no', 'pno'],
  },
  {
    id: 'secondary-astra-3',
    name: 'Astra Secondary (Stage III)',
    slot: 'secondary',
    itemLevel: 200,
    statPattern: 'pri_sec',
    baseStatValue: 20,
    baseAttack: 7,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['astra'],
  },
  {
    id: 'secondary-astra-2',
    name: 'Astra Secondary (Stage II)',
    slot: 'secondary',
    itemLevel: 200,
    statPattern: 'pri_sec',
    baseStatValue: 15,
    baseAttack: 7,
    maxStars: 20,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['astra secondary (stage ii)'],
  },
  {
    id: 'secondary-astra-1',
    name: 'Astra Secondary (Stage I)',
    slot: 'secondary',
    itemLevel: 200,
    statPattern: 'pri_sec',
    baseStatValue: 10,
    baseAttack: 7,
    maxStars: 15,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['astra secondary (stage i)'],
  },

  // ======================== EMBLEM ========================
  {
    id: 'emblem-default',
    name: 'Gold Class Emblem (Lv. 100)',
    slot: 'emblem',
    itemLevel: 100,
    statPattern: 'all',
    baseStatValue: 10,
    baseAttack: 2,
    maxStars: 0,
    canStarForce: false,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['gold', 'emblem'],
  },
  {
    id: 'emblem-mitra',
    name: "Mitra's Rage",
    slot: 'emblem',
    itemLevel: 200,
    statPattern: 'pri_sec',
    baseStatValue: 40,
    baseAttack: 5,
    maxStars: 0,
    canStarForce: false,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'pitched',
    matchTerms: ["mitra's rage", 'mitra'],
  },

  // ======================== BADGE ========================
  {
    id: 'badge-genesis',
    name: 'Genesis Badge',
    slot: 'badge',
    itemLevel: 200,
    statPattern: 'all',
    baseStatValue: 15,
    baseAttack: 10,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'pitched',
    matchTerms: ['genesis badge'],
  },
  {
    id: 'badge-mapae',
    name: "Inspector's Mapae",
    slot: 'badge',
    itemLevel: 160,
    statPattern: 'all',
    baseStatValue: 10,
    baseAttack: 10,
    maxStars: 22,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    isMapaeBadge: true,
    quanahOnly: true,
    spareCategory: 'mapae',
    matchTerms: ["inspector's mapae", 'mapae'],
  },

  // ======================== SHOULDER ========================
  {
    id: 'shoulder-libae',
    name: "Libae's Supercharged Shoulder",
    slot: 'shoulder',
    itemLevel: 160,
    statPattern: 'all',
    baseStatValue: 51,
    baseAttack: 28,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    isLibae: true,
    quanahOnly: true,
    spareCategory: 'libae',
    matchTerms: ['libae'],
  },
  {
    id: 'shoulder-arcane',
    name: 'Arcane Umbra Shoulder',
    slot: 'shoulder',
    itemLevel: 200,
    statPattern: 'all',
    baseStatValue: 35,
    baseAttack: 20,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'arcane',
    matchTerms: ['arcane umbra'],
  },
  {
    id: 'shoulder-eternal',
    name: 'Eternal Shoulder',
    slot: 'shoulder',
    itemLevel: 250,
    statPattern: 'all',
    baseStatValue: 51,
    baseAttack: 28,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'eternal',
    matchTerms: ['eternal'],
  },

  // ======================== HAT ========================
  {
    id: 'hat-libae',
    name: "Libae's Supercharged Hat",
    slot: 'hat',
    itemLevel: 160,
    statPattern: 'pri_sec',
    baseStatValue: 80,
    baseHp: 360,
    baseAttack: 10,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    isLibae: true,
    quanahOnly: true,
    spareCategory: 'libae',
    matchTerms: ['libae'],
  },
  {
    id: 'hat-cra',
    name: 'CRA Hat (Royal)',
    slot: 'hat',
    itemLevel: 150,
    statPattern: 'pri_sec',
    baseStatValue: 40,
    baseAttack: 2,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'cra',
    matchTerms: ['cra', 'royal', 'fafnir'],
  },
  {
    id: 'hat-eternal',
    name: 'Eternal Hat',
    slot: 'hat',
    itemLevel: 250,
    statPattern: 'pri_sec',
    baseStatValue: 80,
    baseAttack: 10,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'eternal',
    matchTerms: ['eternal'],
  },

  // ======================== TOP ========================
  {
    id: 'top-libae',
    name: "Libae's Supercharged Top",
    slot: 'top',
    itemLevel: 160,
    statPattern: 'pri_sec',
    baseStatValue: 50,
    baseAttack: 6,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    isLibae: true,
    quanahOnly: true,
    spareCategory: 'libae',
    matchTerms: ['libae'],
  },
  {
    id: 'top-cra',
    name: 'CRA Top (Eagle Eye)',
    slot: 'top',
    itemLevel: 150,
    statPattern: 'pri_sec',
    baseStatValue: 30,
    baseAttack: 2,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'cra',
    matchTerms: ['cra', 'eagle eye'],
  },
  {
    id: 'top-eternal',
    name: 'Eternal Top',
    slot: 'top',
    itemLevel: 250,
    statPattern: 'pri_sec',
    baseStatValue: 50,
    baseAttack: 6,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'eternal',
    matchTerms: ['eternal'],
  },

  // ======================== BOTTOM ========================
  {
    id: 'bottom-libae',
    name: "Libae's Supercharged Bottom",
    slot: 'bottom',
    itemLevel: 160,
    statPattern: 'pri_sec',
    baseStatValue: 50,
    baseAttack: 6,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    isLibae: true,
    quanahOnly: true,
    spareCategory: 'libae',
    matchTerms: ['libae'],
  },
  {
    id: 'bottom-cra',
    name: 'CRA Bottom (Trixter)',
    slot: 'bottom',
    itemLevel: 150,
    statPattern: 'pri_sec',
    baseStatValue: 30,
    baseAttack: 2,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'cra',
    matchTerms: ['cra', 'trixter'],
  },
  {
    id: 'bottom-eternal',
    name: 'Eternal Bottom',
    slot: 'bottom',
    itemLevel: 250,
    statPattern: 'pri_sec',
    baseStatValue: 50,
    baseAttack: 6,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'eternal',
    matchTerms: ['eternal'],
  },

  // ======================== CAPE ========================
  {
    id: 'cape-libae',
    name: "Libae's Supercharged Cape",
    slot: 'cape',
    itemLevel: 160,
    statPattern: 'all',
    baseStatValue: 50,
    baseAttack: 9,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    isLibae: true,
    quanahOnly: true,
    spareCategory: 'libae',
    matchTerms: ['libae'],
  },
  {
    id: 'cape-arcane',
    name: 'Arcane Umbra Cape',
    slot: 'cape',
    itemLevel: 200,
    statPattern: 'all',
    baseStatValue: 35,
    baseAttack: 6,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'arcane',
    matchTerms: ['arcane umbra'],
  },
  {
    id: 'cape-eternal',
    name: 'Eternal Cape',
    slot: 'cape',
    itemLevel: 250,
    statPattern: 'all',
    baseStatValue: 50,
    baseAttack: 9,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'eternal',
    matchTerms: ['eternal'],
  },

  // ======================== GLOVES ========================
  {
    id: 'gloves-libae',
    name: "Libae's Supercharged Gloves",
    slot: 'gloves',
    itemLevel: 160,
    statPattern: 'pri_sec',
    baseStatValue: 55,
    baseAttack: 12,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    isLibae: true,
    quanahOnly: true,
    spareCategory: 'libae',
    matchTerms: ['libae'],
  },
  {
    id: 'gloves-arcane',
    name: 'Arcane Umbra Gloves',
    slot: 'gloves',
    itemLevel: 200,
    statPattern: 'pri_sec',
    baseStatValue: 40,
    baseAttack: 9,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'arcane',
    matchTerms: ['arcane umbra'],
  },
  {
    id: 'gloves-eternal',
    name: 'Eternal Gloves',
    slot: 'gloves',
    itemLevel: 250,
    statPattern: 'pri_sec',
    baseStatValue: 55,
    baseAttack: 12,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'eternal',
    matchTerms: ['eternal'],
  },

  // ======================== SHOES ========================
  {
    id: 'shoes-libae',
    name: "Libae's Supercharged Shoes",
    slot: 'shoes',
    itemLevel: 160,
    statPattern: 'pri_sec',
    baseStatValue: 55,
    baseAttack: 12,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    isLibae: true,
    quanahOnly: true,
    spareCategory: 'libae',
    matchTerms: ['libae'],
  },
  {
    id: 'shoes-arcane',
    name: 'Arcane Umbra Shoes',
    slot: 'shoes',
    itemLevel: 200,
    statPattern: 'pri_sec',
    baseStatValue: 40,
    baseAttack: 9,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'arcane',
    matchTerms: ['arcane umbra'],
  },
  {
    id: 'shoes-eternal',
    name: 'Eternal Shoes',
    slot: 'shoes',
    itemLevel: 250,
    statPattern: 'pri_sec',
    baseStatValue: 55,
    baseAttack: 12,
    maxStars: 25,
    canStarForce: true,
    canPotential: true,
    canFlame: true,
    isFlameAdvantaged: true,
    spareCategory: 'eternal',
    matchTerms: ['eternal'],
  },

  // ======================== HEART ========================
  {
    id: 'heart-fairy',
    name: 'Fairy Heart',
    slot: 'heart',
    itemLevel: 100,
    statPattern: 'fixed',
    fixedBaseStat: { HP: 100 },
    baseAttack: 0,
    maxStars: 8,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['fairy heart'],
  },
  {
    id: 'heart-plasma',
    name: 'Plasma Heart',
    slot: 'heart',
    itemLevel: 130,
    statPattern: 'all',
    baseStatValue: 10,
    baseHp: 500,
    baseAttack: 5,
    maxStars: 20,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['plasma heart'],
  },
  {
    id: 'heart-total-control',
    name: 'Total Control',
    slot: 'heart',
    itemLevel: 200,
    statPattern: 'all',
    baseStatValue: 25,
    baseHp: 1250,
    baseAttack: 15,
    maxStars: 30,
    canStarForce: true,
    canPotential: true,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'pitched',
    matchTerms: ['total control'],
  },

  // ======================== MEDAL & TITLE (UTILITY) ========================
  {
    id: 'medal-seven-day',
    name: 'Seven Day Monster Parker',
    slot: 'medal',
    itemLevel: 100,
    statPattern: 'all',
    baseStatValue: 7,
    baseAttack: 7,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['seven day', 'monster parker'],
  },
  {
    id: 'title-pink-bean',
    name: 'Holy Pink Beanity',
    slot: 'title',
    itemLevel: 100,
    statPattern: 'all',
    baseStatValue: 10,
    baseAttack: 5,
    maxStars: 0,
    canStarForce: false,
    canPotential: false,
    canFlame: false,
    isFlameAdvantaged: false,
    spareCategory: 'default',
    matchTerms: ['pink bean', 'yeti'],
  },
];

/**
 * Returns the selectable equipment catalog entries for a given slot and server mode.
 * Quanah-only items (Libae's Supercharged, Inspector's Mapae) are excluded in Heroic mode.
 */
export function getEquipmentCatalogForSlot(
  slot: EquipSlot,
  serverMode: 'quanah' | 'heroic',
): readonly EquipmentCatalogItem[] {
  return EQUIPMENT_CATALOG.filter(
    (entry) => entry.slot === slot && (serverMode === 'quanah' || !entry.quanahOnly),
  );
}

/**
 * Attempts to match an existing equipment item name + slot to a catalog entry.
 */
export function findMatchingCatalogItem(
  itemName: string,
  slot: EquipSlot,
): EquipmentCatalogItem | undefined {
  const lower = itemName.trim().toLowerCase();
  if (!lower) return undefined;

  const slotItems = EQUIPMENT_CATALOG.filter((e) => e.slot === slot);
  // Exact name match first
  const exact = slotItems.find((e) => e.name.toLowerCase() === lower);
  if (exact) return exact;

  // Match terms (longest term first so specific items beat generic ones)
  let best: EquipmentCatalogItem | undefined;
  let bestLen = 0;
  for (const item of slotItems) {
    const terms = item.matchTerms ?? [item.name.toLowerCase()];
    for (const t of terms) {
      if (lower.includes(t) && t.length > bestLen) {
        best = item;
        bestLen = t.length;
      }
    }
  }
  return best;
}

/**
 * Returns a stable canonical key identifying an item type for a character
 * so duplicate equipped instances (e.g. Daybreak Pendant in Bossing + Drop sets)
 * share spare counts and Star Force policy seamlessly.
 */
export function getCanonicalItemKey(itemName: string, slot: EquipSlot): string {
  const trimmed = itemName.trim();
  if (/^\s*\[Hologram\]/i.test(trimmed)) {
    return `hologram:${slot}:${trimmed.toLowerCase().replace(/\s+/g, ' ')}`;
  }
  const match = findMatchingCatalogItem(trimmed, slot);
  if (match) {
    return match.id;
  }
  return `${slot}:${trimmed.toLowerCase().replace(/\s+/g, ' ')}`;
}

/**
 * Builds the item's baseStat map adapted for a specific character's ClassProfile.
 */
export function buildCatalogBaseStats(
  entry: EquipmentCatalogItem,
  profile: ClassProfile,
): Partial<Record<StatType, number>> {
  if (entry.statPattern === 'fixed') {
    return { ...(entry.fixedBaseStat ?? {}) };
  }
  const val = entry.baseStatValue ?? 0;
  const out: Partial<Record<StatType, number>> = {};

  if (entry.statPattern === 'all') {
    if (val > 0) {
      out.STR = val;
      out.DEX = val;
      out.INT = val;
      out.LUK = val;
    }
  } else {
    // 'pri_sec'
    if (val > 0) {
      for (const ps of profile.primaryStats) {
        if (ps !== 'HP') out[ps] = val;
      }
      for (const ss of profile.secondaryStats) {
        if (ss !== 'HP') out[ss] = val;
      }
    }
  }

  if (entry.baseHp && entry.baseHp > 0) {
    out.HP = entry.baseHp;
  }
  return out;
}

/**
 * Computes a realistic class-matched weapon base ATT/MATT for Genesis / Arcane / Libae weapons,
 * plus a friendly class-specific weapon name (e.g., "Libae's Supercharged Gram" for Erel Light).
 */
export function resolveCatalogWeaponDefaults(
  entry: EquipmentCatalogItem,
  profile: ClassProfile,
): { readonly name: string; readonly baseAttack: number } {
  if (entry.slot !== 'weapon') {
    return { name: entry.name, baseAttack: entry.baseAttack };
  }

  const wepName = profile.weaponName || 'Weapon';
  const name = entry.name.replace(/\bWeapon\b/, wepName);

  const isGenesis = entry.id === 'weapon-genesis';
  const isArcaneOrLibae = entry.id === 'weapon-arcane' || entry.id === 'weapon-libae';
  if (!isGenesis && !isArcaneOrLibae) {
    return { name, baseAttack: entry.baseWeaponAttack ?? entry.baseAttack };
  }

  const wLower = wepName.toLowerCase();
  // Staff / Wand / Shining Rod / Psy-limiter / Dominium (Magician high MATT weapons)
  if (wLower.includes('staff')) {
    return { name, baseAttack: isGenesis ? 406 : 353 };
  }
  if (
    wLower.includes('wand') ||
    wLower.includes('shining rod') ||
    wLower.includes('memorial staff') ||
    wLower.includes('lucent gauntlet') ||
    wLower.includes('fan')
  ) {
    return { name, baseAttack: isGenesis ? 395 : 347 };
  }
  // Heavy 2H Warrior weapons (2H Sword, Gram, Axe, Blunt, Spear, Polearm, Arm Cannon)
  if (
    wLower.includes('two-handed') ||
    wLower.includes('2h') ||
    wLower.includes('gram') ||
    wLower.includes('spear') ||
    wLower.includes('polearm') ||
    wLower.includes('bladecaster') ||
    wLower.includes('katana') ||
    wLower.includes('desperado') ||
    wLower.includes('arm cannon') ||
    wLower.includes('ancient bow') ||
    wLower.includes('crossbow') ||
    wLower.includes('hand cannon') ||
    wLower.includes('soul shooter')
  ) {
    return { name, baseAttack: isGenesis ? 340 : 295 };
  }
  // Claw / Knuckle (lower base ATT, higher multiplier)
  if (wLower.includes('claw') || wLower.includes('knuckle')) {
    return { name, baseAttack: isGenesis ? 255 : 221 };
  }

  // Standard Bow / 1H Sword / Dagger / Dual Bowguns / etc.
  return { name, baseAttack: isGenesis ? 318 : 276 };
}
