import {
  QUANAH_HOLOGRAM_ITEM_NAMES,
  type EquipSlot,
  type OptimizationMode,
} from '@maple-opt/rate-data';

export type QuanahItemCategory =
  | 'hologram_temporary'
  | 'mapae_badge'
  | 'libae_armor'
  | 'permanent_gear';

export interface QuanahItemInput {
  readonly name: string;
  readonly slot: EquipSlot;
  readonly isHologram?: boolean;
  readonly isMapaeBadge?: boolean;
  readonly isLibae?: boolean;
}

export interface QuanahItemClassification {
  readonly category: QuanahItemCategory;
  readonly allowStarForceWithQc: boolean;
  readonly allowStarForceWithMapaeFragment: boolean;
  readonly allowPotentialWithQc: boolean;
  readonly allowFlameWithQc: boolean;
  readonly sfCurrency: 'quanah_crystal' | 'mapae_fragment' | null;
  readonly transfersOnWorldLeap: boolean;
  readonly blockedReasons: readonly string[];
}

const SLOTS_WITH_STARFORCE = new Set<EquipSlot>([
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

const SLOTS_WITH_POTENTIAL = new Set<EquipSlot>([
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

const SLOTS_WITH_FLAME = new Set<EquipSlot>([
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

const HOLOGRAM_SET = new Set<string>(QUANAH_HOLOGRAM_ITEM_NAMES);

export function classifyQuanahItem(item: QuanahItemInput): QuanahItemClassification {
  const isHologram =
    item.isHologram ||
    HOLOGRAM_SET.has(item.name) ||
    item.name.trim().startsWith('[Hologram]');

  if (isHologram) {
    return {
      category: 'hologram_temporary',
      allowStarForceWithQc: false,
      allowStarForceWithMapaeFragment: false,
      allowPotentialWithQc: false,
      allowFlameWithQc: false,
      sfCurrency: null,
      transfersOnWorldLeap: false,
      blockedReasons: [
        'Quanah Crystals cannot enhance temporary [Hologram] items, and [Hologram] items do not transfer on World Leap.',
      ],
    };
  }

  const isMapae =
    item.isMapaeBadge ||
    (item.slot === 'badge' && /mapae/i.test(item.name));

  if (isMapae) {
    return {
      category: 'mapae_badge',
      allowStarForceWithQc: false,
      allowStarForceWithMapaeFragment: true,
      allowPotentialWithQc: false,
      allowFlameWithQc: false,
      sfCurrency: 'mapae_fragment',
      transfersOnWorldLeap: false,
      blockedReasons: [
        "Inspector's Mapae enhances exclusively with Mapae Fragments, not Quanah Crystals.",
      ],
    };
  }

  const isLibae = item.isLibae || /\blibae\b/i.test(item.name);
  const canSf = SLOTS_WITH_STARFORCE.has(item.slot);

  return {
    category: isLibae ? 'libae_armor' : 'permanent_gear',
    allowStarForceWithQc: canSf,
    allowStarForceWithMapaeFragment: false,
    allowPotentialWithQc: SLOTS_WITH_POTENTIAL.has(item.slot),
    allowFlameWithQc: SLOTS_WITH_FLAME.has(item.slot),
    sfCurrency: canSf ? 'quanah_crystal' : null,
    transfersOnWorldLeap: true,
    blockedReasons: [],
  };
}

export type UpgradeSystemKind =
  | 'starforce'
  | 'potential'
  | 'flame'
  | 'jewel'
  | 'equip_skill'
  | 'mapae_badge'
  | 'hologram';

export interface UpgradeCandidateObjective {
  readonly id: string;
  readonly system: UpgradeSystemKind;
  readonly fdGainPct: number;
  readonly postLeapFdGainPct?: number;
  readonly cost: number;
  readonly item?: QuanahItemInput;
}

export interface ScoredUpgradeObjective {
  readonly id: string;
  readonly eligible: boolean;
  readonly blockedReason?: string;
  readonly mode: OptimizationMode;
  readonly effectiveFdGainPct: number;
  readonly fdPerCost: number;
}

const DEFAULT_PERSISTS_POST_LEAP: Readonly<Record<UpgradeSystemKind, boolean>> = {
  starforce: true,
  potential: true,
  flame: true,
  jewel: false,
  equip_skill: false,
  mapae_badge: false,
  hologram: false,
};

export function scoreUpgradeObjective(
  candidate: UpgradeCandidateObjective,
  mode: OptimizationMode = 'in_quanah',
  options: { readonly hybridInQuanahWeight?: number } = {},
): ScoredUpgradeObjective {
  if (candidate.item) {
    const cls = classifyQuanahItem(candidate.item);
    if (
      cls.category === 'hologram_temporary' &&
      (candidate.system === 'starforce' ||
        candidate.system === 'potential' ||
        candidate.system === 'flame')
    ) {
      return {
        id: candidate.id,
        eligible: false,
        blockedReason: cls.blockedReasons[0],
        mode,
        effectiveFdGainPct: 0,
        fdPerCost: 0,
      };
    }
    if (
      cls.category === 'mapae_badge' &&
      (candidate.system === 'potential' || candidate.system === 'flame')
    ) {
      return {
        id: candidate.id,
        eligible: false,
        blockedReason: cls.blockedReasons[0],
        mode,
        effectiveFdGainPct: 0,
        fdPerCost: 0,
      };
    }
  }

  const persists =
    candidate.item !== undefined
      ? classifyQuanahItem(candidate.item).transfersOnWorldLeap &&
        DEFAULT_PERSISTS_POST_LEAP[candidate.system]
      : DEFAULT_PERSISTS_POST_LEAP[candidate.system];

  const postLeapFd = candidate.postLeapFdGainPct ?? (persists ? candidate.fdGainPct : 0);

  let effectiveFdGainPct: number;
  if (mode === 'in_quanah') {
    effectiveFdGainPct = candidate.fdGainPct;
  } else if (mode === 'post_leap') {
    effectiveFdGainPct = postLeapFd;
  } else {
    const w = Math.max(0, Math.min(1, options.hybridInQuanahWeight ?? 0.5));
    effectiveFdGainPct = w * candidate.fdGainPct + (1 - w) * postLeapFd;
  }

  const fdPerCost = candidate.cost > 0 ? effectiveFdGainPct / candidate.cost : 0;

  return {
    id: candidate.id,
    eligible: true,
    mode,
    effectiveFdGainPct,
    fdPerCost,
  };
}
