import type {
  EnhancementMode,
  EquipSlot,
  OptimizationMode,
  PotentialStatKind,
  PotentialTier,
  StarForcePresetId,
} from '@maple-opt/rate-data';
import type { SpareCount, StarForceEventFlags } from '@maple-opt/prob-core';
import type {
  CharacterSnapshot,
  CombatContext,
  CombatPowerEvaluation,
  DamageEvaluation,
  StatEquivalences,
  StatMap,
  StatWindowInput,
} from '@maple-opt/damage-core';

export type ServerMode = 'quanah' | 'heroic';

export type EquipmentRole = 'damage' | 'bossing' | 'mobbing' | 'drop';

export interface SharedItemConfig {
  readonly spares?: SpareCount;
  readonly sfPreset?: StarForcePresetId;
  readonly sfCustomModes?: Readonly<Record<number, EnhancementMode>>;
}

export type SpareCategory =
  | 'libae'
  | 'cra'
  | 'gollux'
  | 'dawn'
  | 'arcane'
  | 'eternal'
  | 'pitched'
  | 'mapae'
  | 'default';

export type UpgradeCurrency =
  | 'quanah_crystal'
  | 'mapae_fragment'
  | 'meso';

export type UpgradeSystem =
  | 'starforce'
  | 'potential'
  | 'flame';

export type UpgradeTrackId =
  | 'starforce'
  | 'potential'
  | 'flame'
  | 'mapae';

export type UpgradeSortMetric =
  | 'fdPer1kQc'
  | 'fdPer1BMeso'
  | 'fdPerMapaeFrag'
  | 'fdPerHour'
  | 'fdGainPct'
  | 'expectedCost';

export interface PotentialLineEntry {
  readonly statKind: PotentialStatKind;
  readonly value: number;
  readonly label?: string;
}

export interface EquipmentItem {
  readonly id: string;
  readonly name: string;
  readonly slot: EquipSlot;
  readonly itemLevel: number;
  readonly stars: number;
  readonly maxStars?: number;
  readonly baseStat: StatMap;
  readonly sfStat: StatMap;
  readonly flameStat: StatMap;
  readonly flameAllStatPct?: number;
  readonly flameBossDmgPct?: number;
  readonly flameDmgPct?: number;
  readonly baseAttack: number;
  readonly sfAttack: number;
  readonly flameAttack: number;
  readonly baseWeaponAttack?: number;
  readonly isFlameAdvantaged: boolean;
  readonly potentialTier: PotentialTier | 'none';
  readonly potentialLines: readonly PotentialLineEntry[];
  readonly ownedSpares: number;
  readonly gearRole?: EquipmentRole;
  readonly canStarForce?: boolean;
  readonly canPotential?: boolean;
  readonly canFlame?: boolean;
  /** Keep current Potential lines (e.g., Drop/Meso hybrid) while still optimizing Star Force & Flames. */
  readonly lockPotential?: boolean;
  readonly isSpecialSkillRing?: boolean;
  readonly sfPreset?: StarForcePresetId;
  readonly sfCustomModes?: Readonly<Record<number, EnhancementMode>>;
  readonly isLibae?: boolean;
  readonly isHologram?: boolean;
  readonly isMapaeBadge?: boolean;
  readonly expiresAtIso?: string;
  readonly spareCategory?: SpareCategory;
}

export interface ObservedStatWindow {
  readonly combatPower?: number;
  readonly str?: number;
  readonly dex?: number;
  readonly int?: number;
  readonly luk?: number;
  readonly hp?: number;
  readonly attack?: number;
  readonly attackPct?: number;
  readonly damagePct?: number;
  readonly bossDamagePct?: number;
  readonly iedPct?: number;
  readonly critRatePct?: number;
  readonly critDamagePct?: number;
}

export interface FarmRates {
  readonly qcPerHour: number;
  readonly mapaeFragmentsPerHour: number;
  readonly mesosPerHour: number;
  readonly spareHoursByCategory: Readonly<Record<string, number>>;
}

export interface MapaeModuleLevels {
  readonly powerLv: number;
  readonly survivalLv: number;
  readonly efficiencyLv: number;
}

export interface CharacterState {
  readonly id: string;
  readonly name: string;
  readonly serverMode: ServerMode;
  readonly classId: string;
  readonly level: number;
  readonly equipped: readonly EquipmentItem[];
  /** Shared per-item spares and Star Force policy keyed by canonical item key (e.g., 'pendant-daybreak'). */
  readonly itemConfigs?: Readonly<Record<string, SharedItemConfig>>;
  /** Primary Stat Window anchor used for exact Combat Power verification & true marginal FD%. */
  readonly statWindow?: StatWindowInput;
  readonly quanahWorldBuffEnabled?: boolean;
  readonly mapaeModules?: MapaeModuleLevels;
  readonly observedStats?: ObservedStatWindow;
  readonly baseUnaffectedStat?: StatMap;
  readonly baseScaledStat?: StatMap;
  readonly baseStatPct?: StatMap;
  readonly baseAllStatPct?: number;
  readonly baseAttack?: number;
  readonly baseAttackPct?: number;
  readonly baseDamagePct?: number;
  readonly baseBossDamagePct?: number;
  readonly baseCritRatePct?: number;
  readonly baseCritDamagePct?: number;
  readonly baseIedSources?: readonly number[];
  readonly baseFinalDamageSources?: readonly number[];
}

export interface OptimizerConfig {
  readonly serverMode: ServerMode;
  readonly optimizationMode: OptimizationMode;
  readonly hybridInQuanahWeight?: number;
  readonly combatContext: CombatContext;
  /** Star Force event flags (only applied in Heroic mode; ignored in post-v.273 Quanah). */
  readonly sfEvents?: StarForceEventFlags;
  readonly sfSafeguard15To17?: boolean;
  readonly heroicCubePreference?: 'auto' | 'bright' | 'glowing';
  readonly heroicFlameType?: 'eternal' | 'powerful';
  readonly dmt?: boolean;
  readonly farmRates: FarmRates;
  readonly mcTrials?: number;
  readonly sortBy?: UpgradeSortMetric;
}

export interface ReconciledCharacter {
  readonly snapshot: CharacterSnapshot;
  readonly evaluation: DamageEvaluation;
  readonly equivalences: StatEquivalences;
  readonly combatPowerEvaluation?: CombatPowerEvaluation;
  readonly anchoredToStatWindow: boolean;
  readonly baselineOffset: {
    readonly primaryStatDelta: number;
    readonly attackDelta: number;
    readonly bossDmgDelta: number;
    readonly critDmgDelta: number;
    readonly iedDeltaPct: number;
  };
  readonly calibrationFactor: number;
  readonly cpBaseline: number;
}

export interface UpgradeCandidate {
  readonly id: string;
  readonly itemId: string;
  readonly itemName: string;
  readonly slot: EquipSlot | 'account';
  readonly system: UpgradeSystem;
  readonly trackId: UpgradeTrackId;
  readonly title: string;
  readonly detail: string;
  readonly fdGainPct: number;
  readonly postLeapFdGainPct: number;
  readonly effectiveFdGainPct: number;
  readonly cpDeltaPct: number;
  readonly currency: UpgradeCurrency;
  readonly expectedCost: number;
  readonly p50Cost: number;
  readonly p90Cost: number;
  readonly expectedRollsOrAttempts: number;
  readonly expectedBooms: number;
  readonly zeroBoomProbability: number;
  readonly farmingHours: number;
  readonly sparesOwned: number;
  readonly sparesCount?: SpareCount;
  readonly sparesNeeded: number;
  readonly survivalProbability?: number;
  readonly sfPolicy?: Readonly<Record<number, EnhancementMode>>;
  readonly recommendedModeSummary: string;
  readonly sfPresetUsed?: StarForcePresetId;
  readonly transfersOnWorldLeap: boolean;
  readonly blocked: boolean;
  readonly blockedReason?: string;
  readonly efficiency: {
    readonly fdPerHour: number;
    readonly fdPer1kQc: number;
    readonly fdPerMapaeFrag: number;
    readonly fdPer1BMeso: number;
  };
  readonly apply: (state: CharacterState) => CharacterState;
}

export interface TrackSummary {
  readonly trackId: UpgradeTrackId;
  readonly label: string;
  readonly subtitle: string;
  readonly currency: UpgradeCurrency;
  readonly candidateCount: number;
  readonly bestCandidate: UpgradeCandidate | null;
  readonly topCandidates: readonly UpgradeCandidate[];
  /** Primary efficiency value under the current sort metric (FD%/1k QC, FD%/1B Meso, or FD%/hr). */
  readonly primaryEfficiency: number;
  /** Ratio relative to the #1 overall track (1.0 = best overall). */
  readonly relativeToBest: number;
  readonly isBestOverall: boolean;
}

export interface BlockedItemNotice {
  readonly itemId: string;
  readonly itemName: string;
  readonly slot: EquipSlot;
  readonly category:
    | 'hologram_temporary'
    | 'mapae_badge'
    | 'special_skill_ring'
    | 'mobbing_oz_swap';
  readonly expiresAtIso?: string;
  readonly reason: string;
}

export interface OptimizationReport {
  readonly reconciled: ReconciledCharacter;
  readonly candidates: readonly UpgradeCandidate[];
  readonly trackSummaries: readonly TrackSummary[];
  readonly bestTrack: TrackSummary | null;
  readonly blockedNotices: readonly BlockedItemNotice[];
  readonly elapsedMs: number;
}

export interface RoadmapStep {
  readonly stepNumber: number;
  readonly candidate: UpgradeCandidate;
  readonly costSpent: number;
  readonly hoursSpent: number;
  readonly cumulativeFdGainPct: number;
  readonly remainingBudget: number;
}

export interface BudgetRoadmapResult {
  readonly budgetType: 'hours' | UpgradeCurrency;
  readonly initialBudget: number;
  readonly totalCostSpent: number;
  readonly totalHoursSpent: number;
  readonly cumulativeFdGainPct: number;
  readonly steps: readonly RoadmapStep[];
  readonly initialState: CharacterState;
  readonly finalState: CharacterState;
  readonly initialReconciled: ReconciledCharacter;
  readonly finalReconciled: ReconciledCharacter;
}

export interface DropMesoSlotSummary {
  readonly itemId: string;
  readonly itemName: string;
  readonly slot: EquipSlot;
  readonly dropPct: number;
  readonly mesoPct: number;
  readonly potentialTier: PotentialTier | 'none';
  readonly isGreedPendant: boolean;
  readonly countedTowardCap: boolean;
}

export interface DropMesoCandidate {
  readonly id: string;
  readonly itemId: string | null;
  readonly itemName: string;
  readonly slot: EquipSlot | 'new_slot';
  readonly title: string;
  readonly detail: string;
  readonly addedDropPct: number;
  readonly addedMesoPct: number;
  readonly isDoubleLine: boolean;
  readonly currency: UpgradeCurrency;
  readonly cubeName: string;
  readonly expectedCost: number;
  readonly p50Cost: number;
  readonly p90Cost: number;
  readonly expectedRolls: number;
  readonly farmingHours: number;
  readonly costPer20Pct: number;
  readonly warningNote?: string;
  readonly apply?: (state: CharacterState) => CharacterState;
}

export interface DropMesoProgressionReport {
  readonly serverMode: ServerMode;
  readonly currentDropPct: number;
  readonly rawDropPct: number;
  readonly maxDropPct: number;
  readonly currentMesoPct: number;
  readonly rawMesoPct: number;
  readonly maxMesoPct: number;
  readonly isComplete: boolean;
  readonly hasGreedPendant: boolean;
  readonly equippedDropCount: number;
  readonly maxAccessorySlots: number;
  readonly missingSlotLabels: readonly string[];
  readonly slotSummaries: readonly DropMesoSlotSummary[];
  readonly misplacedDropItems: readonly EquipmentItem[];
  readonly candidates: readonly DropMesoCandidate[];
}
