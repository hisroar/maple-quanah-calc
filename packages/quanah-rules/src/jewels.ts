import {
  QUANAH_ENHANCEMENT_COSTS,
  QUANAH_JEWEL_TABLE,
  getUsableJewelColors,
  type ClassProfile,
  type JewelColor,
  type QuanahEquipSkillId,
  type StatType,
} from '@maple-opt/rate-data';
import type { StatDelta, StatMap } from '@maple-opt/damage-core';

export type JewelLevel = 1 | 2 | 3 | 4 | 5;
export type JewelStatKind =
  | 'STR'
  | 'DEX'
  | 'INT'
  | 'LUK'
  | 'HP'
  | 'MP'
  | 'ATT'
  | 'MATT'
  | 'SKILL_LV';

export interface JewelInstance {
  readonly color: JewelColor;
  readonly level: JewelLevel;
  readonly statKind: JewelStatKind;
  readonly targetSkillId?: QuanahEquipSkillId;
}

export interface JewelEvaluationResult {
  readonly statDelta: StatDelta;
  readonly totals: {
    readonly stat: StatMap;
    readonly mp: number;
    readonly att: number;
    readonly matt: number;
    readonly prismaticSkills: Readonly<Partial<Record<QuanahEquipSkillId, number>>>;
    readonly affectedByStatPct: boolean;
  };
}

export function evaluateJewelStatDelta(
  jewels: readonly JewelInstance[],
  classProfile: ClassProfile,
  options: { readonly affectedByStatPct?: boolean } = {},
): JewelEvaluationResult {
  const affectedByStatPct =
    options.affectedByStatPct ?? QUANAH_JEWEL_TABLE.defaultAffectedByStatPct;

  const statTotals: Record<StatType, number> = {
    STR: 0,
    DEX: 0,
    INT: 0,
    LUK: 0,
    HP: 0,
  };
  let mp = 0;
  let att = 0;
  let matt = 0;
  const prismaticSkills: Partial<Record<QuanahEquipSkillId, number>> = {};

  for (const j of jewels) {
    const lv = j.level;
    switch (j.statKind) {
      case 'STR':
      case 'DEX':
      case 'INT':
      case 'LUK': {
        statTotals[j.statKind] += QUANAH_JEWEL_TABLE.flatStatByLevel[lv] ?? 0;
        break;
      }
      case 'HP': {
        statTotals.HP += QUANAH_JEWEL_TABLE.hpMpByLevel[lv] ?? 0;
        break;
      }
      case 'MP': {
        mp += QUANAH_JEWEL_TABLE.hpMpByLevel[lv] ?? 0;
        break;
      }
      case 'ATT': {
        att += QUANAH_JEWEL_TABLE.attMattByLevel[lv] ?? 0;
        break;
      }
      case 'MATT': {
        matt += QUANAH_JEWEL_TABLE.attMattByLevel[lv] ?? 0;
        break;
      }
      case 'SKILL_LV': {
        if (j.targetSkillId) {
          prismaticSkills[j.targetSkillId] =
            (prismaticSkills[j.targetSkillId] ?? 0) +
            (QUANAH_JEWEL_TABLE.prismaticSkillByLevel[lv] ?? 0);
        }
        break;
      }
    }
  }

  const classAttack = classProfile.attackType === 'MATT' ? matt : att;
  const statDelta: StatDelta = affectedByStatPct
    ? { scaledStat: { ...statTotals }, attack: classAttack }
    : { unaffectedStat: { ...statTotals }, attack: classAttack };

  return {
    statDelta,
    totals: {
      stat: statTotals,
      mp,
      att,
      matt,
      prismaticSkills,
      affectedByStatPct,
    },
  };
}

export function getSocketedJewelDustValue(
  kind: 'colored' | 'prismatic' | JewelColor,
  level: JewelLevel,
): number {
  const isPrismatic = kind === 'prismatic';
  if (isPrismatic) {
    const copies = QUANAH_JEWEL_TABLE.socketedCopyCountPrismatic[level] ?? 0;
    return (
      copies * QUANAH_JEWEL_TABLE.looseDismantleDust.prismatic +
      QUANAH_JEWEL_TABLE.socketedDismantleBonusDust
    );
  }
  const copies = QUANAH_JEWEL_TABLE.socketedCopyCountColored[level] ?? 0;
  return (
    copies * QUANAH_JEWEL_TABLE.looseDismantleDust.colored +
    QUANAH_JEWEL_TABLE.socketedDismantleBonusDust
  );
}

export function getIncrementalJewelCopies(
  kind: 'colored' | 'prismatic' | JewelColor,
  fromLevel: 0 | JewelLevel,
  toLevel: JewelLevel,
): number {
  if (toLevel <= fromLevel) return 0;
  const table =
    kind === 'prismatic'
      ? QUANAH_JEWEL_TABLE.socketedCopyCountPrismatic
      : QUANAH_JEWEL_TABLE.socketedCopyCountColored;
  return Math.max(0, (table[toLevel] ?? 0) - (table[fromLevel] ?? 0));
}

export interface SocketedDismantleCandidate {
  readonly kind: 'colored' | 'prismatic' | JewelColor;
  readonly level: JewelLevel;
}

export interface JewelUpgradePlanParams {
  readonly color: JewelColor;
  readonly currentLevel: 0 | JewelLevel;
  readonly targetLevel: JewelLevel;
  readonly ownedDuplicateCopies?: number;
  readonly currentDust?: number;
  readonly looseColoredToDismantle?: number;
  readonly loosePrismaticToDismantle?: number;
  readonly socketedToDismantle?: readonly SocketedDismantleCandidate[];
}

export interface JewelUpgradePlanResult {
  readonly totalCopiesRequired: number;
  readonly additionalCopiesAfterOwned: number;
  readonly dustYieldFromDismantle: number;
  readonly uncappedTotalDust: number;
  readonly availableDustCapped: number;
  readonly dustCapExceeded: boolean;
  readonly wastedDust: number;
  readonly exchangeDustCostPerCopy: number;
  readonly copiesFundableFromDust: number;
  readonly dustSpentOnExchanges: number;
  readonly leftoverDust: number;
  readonly shortfallCopies: number;
  readonly shortfallDustForRemainingCopies: number;
  readonly directExchangeBytesValueOfCopies: number;
}

export function planJewelUpgrade(
  params: JewelUpgradePlanParams,
): JewelUpgradePlanResult {
  const isPrismatic = params.color === 'prismatic';
  const totalCopiesRequired = getIncrementalJewelCopies(
    params.color,
    params.currentLevel,
    params.targetLevel,
  );
  const owned = Math.max(0, params.ownedDuplicateCopies ?? 0);
  const additionalCopiesAfterOwned = Math.max(0, totalCopiesRequired - owned);

  let dismantleDust =
    Math.max(0, params.looseColoredToDismantle ?? 0) *
      QUANAH_JEWEL_TABLE.looseDismantleDust.colored +
    Math.max(0, params.loosePrismaticToDismantle ?? 0) *
      QUANAH_JEWEL_TABLE.looseDismantleDust.prismatic;

  for (const sock of params.socketedToDismantle ?? []) {
    dismantleDust += getSocketedJewelDustValue(sock.kind, sock.level);
  }

  const uncappedTotalDust = Math.max(0, params.currentDust ?? 0) + dismantleDust;
  const availableDustCapped = Math.min(QUANAH_JEWEL_TABLE.dustCap, uncappedTotalDust);
  const wastedDust = Math.max(0, uncappedTotalDust - QUANAH_JEWEL_TABLE.dustCap);

  const exchangeDustCostPerCopy = isPrismatic
    ? QUANAH_JEWEL_TABLE.exchangeDustCost.prismatic
    : QUANAH_JEWEL_TABLE.exchangeDustCost.colored;

  const copiesFundableFromDust = Math.min(
    additionalCopiesAfterOwned,
    Math.floor(availableDustCapped / exchangeDustCostPerCopy),
  );
  const dustSpentOnExchanges = copiesFundableFromDust * exchangeDustCostPerCopy;
  const leftoverDust = availableDustCapped - dustSpentOnExchanges;
  const shortfallCopies = additionalCopiesAfterOwned - copiesFundableFromDust;
  const shortfallDustForRemainingCopies =
    shortfallCopies * exchangeDustCostPerCopy;

  const bytesPerBox = isPrismatic
    ? QUANAH_ENHANCEMENT_COSTS.prismaticJewelBytesCost
    : QUANAH_ENHANCEMENT_COSTS.coloredJewelBytesCost;

  return {
    totalCopiesRequired,
    additionalCopiesAfterOwned,
    dustYieldFromDismantle: dismantleDust,
    uncappedTotalDust,
    availableDustCapped,
    dustCapExceeded: wastedDust > 0,
    wastedDust,
    exchangeDustCostPerCopy,
    copiesFundableFromDust,
    dustSpentOnExchanges,
    leftoverDust,
    shortfallCopies,
    shortfallDustForRemainingCopies,
    directExchangeBytesValueOfCopies: additionalCopiesAfterOwned * bytesPerBox,
  };
}

export interface SocketCompatibilityResult {
  readonly usableCount: number;
  readonly totalSockets: number;
  readonly isFullUsable: boolean;
  readonly compatibleByIndex: readonly boolean[];
  readonly usableColors: readonly JewelColor[];
}

export function scoreSocketCompatibility(
  socketColors: readonly JewelColor[],
  classProfile: ClassProfile,
): SocketCompatibilityResult {
  const usable = new Set<JewelColor>(getUsableJewelColors(classProfile));
  const compatibleByIndex = socketColors.map(
    (c) => c === 'prismatic' || usable.has(c),
  );
  const usableCount = compatibleByIndex.filter(Boolean).length;

  return {
    usableCount,
    totalSockets: socketColors.length,
    isFullUsable: usableCount === socketColors.length && socketColors.length > 0,
    compatibleByIndex,
    usableColors: [...usable],
  };
}
