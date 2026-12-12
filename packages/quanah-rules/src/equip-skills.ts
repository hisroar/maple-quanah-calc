import {
  QUANAH_BUILD_PRESETS,
  QUANAH_ENHANCEMENT_COSTS,
  QUANAH_EQUIP_SKILLS,
  QUANAH_LIBAE_SKILL_SLOTS,
  getClassProfile,
  getUsableJewelColors,
  type ClassProfile,
  type JewelColor,
  type LibaeArmorSlot,
  type QuanahBuildId,
  type QuanahBuildPreset,
  type QuanahEquipSkillId,
} from '@maple-opt/rate-data';
import type { StatDelta } from '@maple-opt/damage-core';

export interface LibaeEquipSlotSkills {
  readonly slot: LibaeArmorSlot;
  readonly skills: readonly QuanahEquipSkillId[];
}

export interface PrismaticSkillBonus {
  readonly skillId: QuanahEquipSkillId;
  readonly bonusLevel: number;
}

export interface ActiveSkillBreakdown {
  readonly id: QuanahEquipSkillId;
  readonly name: string;
  readonly rawCount: number;
  readonly baseLevel: number;
  readonly prismaticBonusRequested: number;
  readonly prismaticBonusApplied: number;
  readonly prismaticBonusWasted: number;
  readonly gateMet: boolean;
  readonly activeLevel: number;
  readonly fdPct: number;
  readonly bossDmgPct: number;
  readonly dmgPct: number;
  readonly critDmgPct: number;
  readonly attMattPct: number;
  readonly iedPct: number;
}

export interface ActiveEquipSkillsEvaluation {
  readonly rawCounts: Readonly<Partial<Record<QuanahEquipSkillId, number>>>;
  readonly bySkill: Readonly<Partial<Record<QuanahEquipSkillId, ActiveSkillBreakdown>>>;
  readonly totalActiveSkills: number;
  readonly statDelta: StatDelta;
}

export function evaluateActiveEquipSkills(
  slotSkills: readonly LibaeEquipSlotSkills[],
  equippedPrismatics: readonly PrismaticSkillBonus[] = [],
): ActiveEquipSkillsEvaluation {
  const rawCounts: Partial<Record<QuanahEquipSkillId, number>> = {};
  for (const entry of slotSkills) {
    for (const skillId of entry.skills) {
      rawCounts[skillId] = (rawCounts[skillId] ?? 0) + 1;
    }
  }

  const prismaticBySkill: Partial<Record<QuanahEquipSkillId, number>> = {};
  for (const p of equippedPrismatics) {
    prismaticBySkill[p.skillId] =
      (prismaticBySkill[p.skillId] ?? 0) + Math.max(0, p.bonusLevel);
  }

  const bySkill: Partial<Record<QuanahEquipSkillId, ActiveSkillBreakdown>> = {};
  const addFinalDamageSources: number[] = [];
  const addIedSources: number[] = [];
  let bossDmgPct = 0;
  let dmgPct = 0;
  let critDmgPct = 0;
  let attMattPct = 0;

  const allKeys = new Set<QuanahEquipSkillId>([
    ...(Object.keys(rawCounts) as QuanahEquipSkillId[]),
    ...(Object.keys(prismaticBySkill) as QuanahEquipSkillId[]),
  ]);

  let totalActiveSkills = 0;
  for (const skillId of allKeys) {
    const def = QUANAH_EQUIP_SKILLS[skillId];
    const rawCount = rawCounts[skillId] ?? 0;
    const baseLevel = Math.min(def.baseCap, rawCount);
    const prismaticReq = prismaticBySkill[skillId] ?? 0;

    // Strict Prismatic 3/3 Gate: bonus levels ONLY activate if armor lines hit baseCap (3)
    const gateMet = baseLevel >= def.baseCap;
    const activeLevel = gateMet
      ? Math.min(def.maxPrismaticLevel, baseLevel + prismaticReq)
      : baseLevel;
    const prismaticApplied = activeLevel - baseLevel;
    const prismaticWasted = Math.max(0, prismaticReq - prismaticApplied);

    const fdPct = def.fdPctByLevel[activeLevel] ?? 0;
    const boss = def.bossDmgPctByLevel[activeLevel] ?? 0;
    const dmg = def.dmgPctByLevel[activeLevel] ?? 0;
    const cd = def.critDmgPctByLevel[activeLevel] ?? 0;
    const attPct = def.attMattPctByLevel[activeLevel] ?? 0;
    const ied = def.iedPctByLevel[activeLevel] ?? 0;

    if (fdPct !== 0) addFinalDamageSources.push(fdPct);
    if (ied !== 0) addIedSources.push(ied);
    bossDmgPct += boss;
    dmgPct += dmg;
    critDmgPct += cd;
    attMattPct += attPct;
    if (activeLevel > 0) totalActiveSkills++;

    bySkill[skillId] = {
      id: skillId,
      name: def.name,
      rawCount,
      baseLevel,
      prismaticBonusRequested: prismaticReq,
      prismaticBonusApplied: prismaticApplied,
      prismaticBonusWasted: prismaticWasted,
      gateMet,
      activeLevel,
      fdPct,
      bossDmgPct: boss,
      dmgPct: dmg,
      critDmgPct: cd,
      attMattPct: attPct,
      iedPct: ied,
    };
  }

  return {
    rawCounts,
    bySkill,
    totalActiveSkills,
    statDelta: {
      addFinalDamageSources,
      bossDamagePct: bossDmgPct,
      damagePct: dmgPct,
      critDamagePct: critDmgPct,
      attackPct: attMattPct,
      addIedSources,
    },
  };
}

export interface ArmorPieceCandidate {
  readonly id: string;
  readonly slot: LibaeArmorSlot;
  readonly skills: readonly QuanahEquipSkillId[];
  readonly usableSocketCount?: number;
  readonly socketColors?: readonly JewelColor[];
  readonly isEquipped?: boolean;
  readonly label?: string;
}

export interface OneDropSlotCompletion {
  readonly slot: LibaeArmorSlot;
  readonly requiredSkills: readonly QuanahEquipSkillId[];
}

export interface OrbTransferStep {
  readonly slot: LibaeArmorSlot;
  readonly donorId: string;
  readonly recipientId: string;
  readonly orbCount: number;
  readonly bytesCost: number;
  readonly transferredSkills: readonly QuanahEquipSkillId[];
}

export interface OrbTransferPlan {
  readonly transfers: readonly OrbTransferStep[];
  readonly totalOrbs: number;
  readonly totalBytesCost: number;
  readonly slotsMissing3SocketRecipient: readonly LibaeArmorSlot[];
}

export interface Solve18Of18Options {
  readonly classId?: string;
  readonly classProfile?: ClassProfile;
  readonly recipientsBySlot?: Partial<Record<LibaeArmorSlot, readonly ArmorPieceCandidate[]>>;
}

export interface Solve18Of18Result {
  readonly bestSet: Readonly<Record<LibaeArmorSlot, ArmorPieceCandidate>>;
  readonly matchedCount: number;
  readonly targetTotal: number;
  readonly missingLines: Readonly<Partial<Record<QuanahEquipSkillId, number>>>;
  readonly oneDropFinishesIt: {
    readonly possible: boolean;
    readonly slots: readonly OneDropSlotCompletion[];
  };
  readonly orbTransferPlan: OrbTransferPlan;
}

function getEffectiveUsableSockets(
  piece: ArmorPieceCandidate,
  profile: ClassProfile | undefined,
): number {
  if (piece.usableSocketCount !== undefined) {
    return piece.usableSocketCount;
  }
  if (piece.socketColors && profile) {
    const usable = new Set<JewelColor>(getUsableJewelColors(profile));
    return piece.socketColors.filter((c) => c === 'prismatic' || usable.has(c)).length;
  }
  return 0;
}

function resolveTargets(
  targetBuild:
    | QuanahBuildId
    | QuanahBuildPreset
    | Readonly<Partial<Record<QuanahEquipSkillId, number>>>,
): Readonly<Partial<Record<QuanahEquipSkillId, number>>> {
  if (typeof targetBuild === 'string') {
    return QUANAH_BUILD_PRESETS[targetBuild].targets;
  }
  if ('targets' in targetBuild && targetBuild.targets && typeof targetBuild.targets === 'object' && 'id' in targetBuild) {
    return (targetBuild as QuanahBuildPreset).targets;
  }
  return targetBuild as Readonly<Partial<Record<QuanahEquipSkillId, number>>>;
}

export function solve18of18(
  candidatesBySlot: Readonly<Record<LibaeArmorSlot, readonly ArmorPieceCandidate[]>>,
  targetBuild:
    | QuanahBuildId
    | QuanahBuildPreset
    | Readonly<Partial<Record<QuanahEquipSkillId, number>>> = 'eu_18_18',
  options: Solve18Of18Options = {},
): Solve18Of18Result {
  const targets = resolveTargets(targetBuild);
  const targetKeys = Object.keys(targets) as QuanahEquipSkillId[];
  let targetTotal = 0;
  for (const k of targetKeys) {
    targetTotal += targets[k] ?? 0;
  }

  const profile =
    options.classProfile ??
    (options.classId ? getClassProfile(options.classId) : undefined);

  // Deduplicate by sorted skill triple per slot, preferring high usable sockets + equipped pieces
  const dedupedBySlot = QUANAH_LIBAE_SKILL_SLOTS.map((slot) => {
    const raw = candidatesBySlot[slot] ?? [];
    if (raw.length === 0) {
      throw new Error(`No armor candidates supplied for Libae slot: ${slot}`);
    }
    const recipients = options.recipientsBySlot?.[slot] ?? raw;
    const has3SocketRecipient = recipients.some(
      (r) => getEffectiveUsableSockets(r, profile) >= 3,
    );

    const bySig = new Map<string, ArmorPieceCandidate>();
    for (const piece of raw) {
      const sig = [...piece.skills].sort().join('|');
      const existing = bySig.get(sig);
      if (!existing) {
        bySig.set(sig, piece);
      } else {
        const pieceSockets = getEffectiveUsableSockets(piece, profile);
        const existingSockets = getEffectiveUsableSockets(existing, profile);
        const pieceScore =
          (pieceSockets >= 3 ? 10 : pieceSockets) + (piece.isEquipped ? 2 : 0);
        const existingScore =
          (existingSockets >= 3 ? 10 : existingSockets) + (existing.isEquipped ? 2 : 0);
        if (pieceScore > existingScore) {
          bySig.set(sig, piece);
        }
      }
    }

    // Rank signatures descending by useful target-skill overlap + socket readiness for fast pruning
    const items = [...bySig.values()].sort((a, b) => {
      const aHits = a.skills.filter((s) => (targets[s] ?? 0) > 0).length;
      const bHits = b.skills.filter((s) => (targets[s] ?? 0) > 0).length;
      if (bHits !== aHits) return bHits - aHits;
      const aNoOrb = getEffectiveUsableSockets(a, profile) >= 3 || !has3SocketRecipient ? 1 : 0;
      const bNoOrb = getEffectiveUsableSockets(b, profile) >= 3 || !has3SocketRecipient ? 1 : 0;
      return bNoOrb - aNoOrb;
    });

    return { slot, items, has3SocketRecipient };
  });

  let bestMatched = -1;
  let bestOrbsNeeded = Infinity;
  let bestChoice: ArmorPieceCandidate[] = [];

  const currentCounts: Partial<Record<QuanahEquipSkillId, number>> = {};
  const chosen: ArmorPieceCandidate[] = new Array(QUANAH_LIBAE_SKILL_SLOTS.length);

  function search(slotIdx: number, matchedSoFar: number, orbsSoFar: number): void {
    const remainingSlots = QUANAH_LIBAE_SKILL_SLOTS.length - slotIdx;
    const maxPossible = matchedSoFar + remainingSlots * 3;
    if (maxPossible < bestMatched) {
      return;
    }
    if (maxPossible === bestMatched && orbsSoFar >= bestOrbsNeeded) {
      return;
    }

    if (slotIdx === QUANAH_LIBAE_SKILL_SLOTS.length) {
      if (
        matchedSoFar > bestMatched ||
        (matchedSoFar === bestMatched && orbsSoFar < bestOrbsNeeded)
      ) {
        bestMatched = matchedSoFar;
        bestOrbsNeeded = orbsSoFar;
        bestChoice = [...chosen];
      }
      return;
    }

    const { items, has3SocketRecipient } = dedupedBySlot[slotIdx]!;
    for (const candidate of items) {
      let addedMatches = 0;
      for (const s of candidate.skills) {
        const prev = currentCounts[s] ?? 0;
        const cap = targets[s] ?? 0;
        if (prev < cap) {
          addedMatches++;
        }
        currentCounts[s] = prev + 1;
      }

      const sockets = getEffectiveUsableSockets(candidate, profile);
      const needsOrb = sockets < 3 && has3SocketRecipient ? 1 : 0;
      chosen[slotIdx] = candidate;
      search(slotIdx + 1, matchedSoFar + addedMatches, orbsSoFar + needsOrb);

      for (const s of candidate.skills) {
        currentCounts[s] = (currentCounts[s] ?? 1) - 1;
      }
    }
  }

  search(0, 0, 0);

  const bestSetRecord: Partial<Record<LibaeArmorSlot, ArmorPieceCandidate>> = {};
  const finalCounts: Partial<Record<QuanahEquipSkillId, number>> = {};

  for (let i = 0; i < QUANAH_LIBAE_SKILL_SLOTS.length; i++) {
    const slot = QUANAH_LIBAE_SKILL_SLOTS[i]!;
    const piece = bestChoice[i]!;
    bestSetRecord[slot] = piece;
    for (const s of piece.skills) {
      finalCounts[s] = (finalCounts[s] ?? 0) + 1;
    }
  }

  const bestSet = bestSetRecord as Record<LibaeArmorSlot, ArmorPieceCandidate>;

  const missingLines: Partial<Record<QuanahEquipSkillId, number>> = {};
  for (const k of targetKeys) {
    const deficit = (targets[k] ?? 0) - (finalCounts[k] ?? 0);
    if (deficit > 0) {
      missingLines[k] = deficit;
    }
  }

  // Exact single-slot drop check (flags any slot whose replacement alone can reach targetTotal)
  const completions: OneDropSlotCompletion[] = [];
  if (bestMatched < targetTotal) {
    for (const slot of QUANAH_LIBAE_SKILL_SLOTS) {
      const piece = bestSet[slot];
      const otherCounts: Partial<Record<QuanahEquipSkillId, number>> = { ...finalCounts };
      for (const s of piece.skills) {
        otherCounts[s] = (otherCounts[s] ?? 0) - 1;
      }

      let valid = true;
      for (const [k, cnt] of Object.entries(otherCounts) as [QuanahEquipSkillId, number][]) {
        if (cnt > (targets[k] ?? 0)) {
          valid = false;
          break;
        }
      }

      if (valid) {
        const requiredSkills: QuanahEquipSkillId[] = [];
        for (const k of targetKeys) {
          const need = (targets[k] ?? 0) - (otherCounts[k] ?? 0);
          for (let n = 0; n < need; n++) {
            requiredSkills.push(k);
          }
        }
        if (requiredSkills.length === 3) {
          completions.push({ slot, requiredSkills });
        }
      }
    }
  }

  // Pair skill donors with 3-usable-socket recipients at 1,200 Bytes/Orb
  const transfers: OrbTransferStep[] = [];
  const slotsMissing3SocketRecipient: LibaeArmorSlot[] = [];

  for (const slot of QUANAH_LIBAE_SKILL_SLOTS) {
    const donor = bestSet[slot];
    const donorSockets = getEffectiveUsableSockets(donor, profile);
    if (donorSockets >= 3) {
      continue;
    }

    const pool = options.recipientsBySlot?.[slot] ?? candidatesBySlot[slot] ?? [];
    const recipient = pool
      .filter((p) => p.id !== donor.id && getEffectiveUsableSockets(p, profile) >= 3)
      .sort((a, b) => (b.isEquipped ? 1 : 0) - (a.isEquipped ? 1 : 0))[0];

    if (recipient) {
      transfers.push({
        slot,
        donorId: donor.id,
        recipientId: recipient.id,
        orbCount: 1,
        bytesCost: QUANAH_ENHANCEMENT_COSTS.orbBytesCost,
        transferredSkills: donor.skills,
      });
    } else {
      slotsMissing3SocketRecipient.push(slot);
    }
  }

  return {
    bestSet,
    matchedCount: bestMatched,
    targetTotal,
    missingLines,
    oneDropFinishesIt: {
      possible: completions.length > 0,
      slots: completions,
    },
    orbTransferPlan: {
      transfers,
      totalOrbs: transfers.length,
      totalBytesCost: transfers.length * QUANAH_ENHANCEMENT_COSTS.orbBytesCost,
      slotsMissing3SocketRecipient,
    },
  };
}
