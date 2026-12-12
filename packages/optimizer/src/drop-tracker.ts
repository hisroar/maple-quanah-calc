import {
  CUBE_CONFIGS,
  DROP_MESO_ELIGIBLE_SLOTS,
  classifyEquipmentCapabilities,
  isDropMesoEligibleSlot,
  type CubeType,
  type EquipSlot,
  type PotentialTier,
} from '@maple-opt/rate-data';
import { computeTierUpCost } from '@maple-opt/prob-core';
import { heroicRuleset } from '@maple-opt/heroic-rules';
import { quanahRuleset } from '@maple-opt/quanah-rules';
import {
  getCachedPotentialBuckets,
  getCandidateCurrencyRatePerHour,
} from './candidates.ts';
import type {
  CharacterState,
  DropMesoCandidate,
  DropMesoProgressionReport,
  DropMesoSlotSummary,
  EquipmentItem,
  OptimizerConfig,
  PotentialLineEntry,
  UpgradeCurrency,
} from './types.ts';

export const EQUIP_DROP_CAP_PCT = 200;
export const EQUIP_MESO_CAP_PCT = 100;
export const MAX_DROP_MESO_ACCESSORIES = 9;

const SLOT_CAPS: Readonly<Record<EquipSlot, number>> = {
  weapon: 0,
  secondary: 0,
  emblem: 0,
  hat: 0,
  top: 0,
  bottom: 0,
  overall: 0,
  shoes: 0,
  gloves: 0,
  cape: 0,
  shoulder: 0,
  face: 1,
  eye: 1,
  earring: 1,
  ring: 4,
  pendant: 2,
  belt: 0,
  badge: 0,
  heart: 0,
  pocket: 0,
  medal: 0,
  title: 0,
};

function sumItemDropMeso(item: EquipmentItem): { dropPct: number; mesoPct: number } {
  let dropPct = 0;
  let mesoPct = 0;
  for (const l of item.potentialLines) {
    if (l.statKind === 'dropPct') dropPct += l.value;
    else if (l.statKind === 'mesoPct') mesoPct += l.value;
  }
  return { dropPct, mesoPct };
}

function getHeroicCubeChoices(config: OptimizerConfig): readonly CubeType[] {
  if (config.heroicCubePreference === 'bright') return ['bright'];
  if (config.heroicCubePreference === 'glowing') return ['glowing'];
  return ['bright', 'glowing'];
}

function formatCubeLabel(cubeType: CubeType): string {
  switch (cubeType) {
    case 'quanah_qc':
      return 'Quanah QC';
    case 'bright':
      return 'Bright Cube';
    case 'glowing':
      return 'Glowing Cube';
    case 'kms_meso':
      return 'KMS Meso Cube';
  }
}

export function evaluateDropMesoProgression(
  state: CharacterState,
  config: OptimizerConfig,
): DropMesoProgressionReport {
  const dropItems = state.equipped.filter(
    (item) => isDropMesoEligibleSlot(item.slot) && item.gearRole === 'drop',
  );

  const misplacedDropItems = state.equipped.filter((item) => {
    if (item.gearRole === 'drop' || !isDropMesoEligibleSlot(item.slot)) {
      return false;
    }
    const { dropPct, mesoPct } = sumItemDropMeso(item);
    const caps = classifyEquipmentCapabilities(item.name, item.slot, {
      serverMode: state.serverMode,
    });
    return dropPct > 0 || mesoPct > 0 || caps.isGreedPendant;
  });

  const slotUsedCount: Partial<Record<EquipSlot, number>> = {};
  const slotSummaries: DropMesoSlotSummary[] = [];
  let rawDropPct = 0;
  let rawMesoPct = 0;
  let hasGreedPendant = false;
  let equippedDropCount = 0;

  for (const item of dropItems) {
    const used = slotUsedCount[item.slot] ?? 0;
    const cap = SLOT_CAPS[item.slot] ?? 0;
    const counted = used < cap;
    if (counted) {
      slotUsedCount[item.slot] = used + 1;
      equippedDropCount++;
    }
    const { dropPct, mesoPct } = sumItemDropMeso(item);
    const caps = classifyEquipmentCapabilities(item.name, item.slot, {
      serverMode: state.serverMode,
    });
    if (counted && caps.isGreedPendant) {
      hasGreedPendant = true;
    }
    if (counted) {
      rawDropPct += dropPct;
      rawMesoPct += mesoPct;
    }
    slotSummaries.push({
      itemId: item.id,
      itemName: item.name,
      slot: item.slot,
      dropPct,
      mesoPct,
      potentialTier: item.potentialTier,
      isGreedPendant: caps.isGreedPendant,
      countedTowardCap: counted,
    });
  }

  const missingSlotLabels: string[] = [];
  for (const slot of DROP_MESO_ELIGIBLE_SLOTS) {
    const cap = SLOT_CAPS[slot];
    const used = slotUsedCount[slot] ?? 0;
    const labelBase = `${slot.charAt(0).toUpperCase()}${slot.slice(1)}`;
    for (let i = used; i < cap; i++) {
      missingSlotLabels.push(cap > 1 ? `${labelBase} #${i + 1}` : labelBase);
    }
  }

  const currentDropPct = Math.min(EQUIP_DROP_CAP_PCT, rawDropPct);
  const currentMesoPct = Math.min(EQUIP_MESO_CAP_PCT, rawMesoPct);
  const dropDeficit = Math.max(0, EQUIP_DROP_CAP_PCT - currentDropPct);
  const mesoDeficit =
    state.serverMode === 'heroic' ? Math.max(0, EQUIP_MESO_CAP_PCT - currentMesoPct) : 0;

  const isComplete =
    state.serverMode === 'quanah'
      ? dropDeficit <= 0
      : dropDeficit <= 0 && mesoDeficit <= 0;

  if (isComplete) {
    return {
      serverMode: state.serverMode,
      currentDropPct,
      rawDropPct,
      maxDropPct: EQUIP_DROP_CAP_PCT,
      currentMesoPct,
      rawMesoPct,
      maxMesoPct: EQUIP_MESO_CAP_PCT,
      isComplete: true,
      hasGreedPendant,
      equippedDropCount,
      maxAccessorySlots: MAX_DROP_MESO_ACCESSORIES,
      missingSlotLabels,
      slotSummaries,
      misplacedDropItems,
      candidates: [],
    };
  }

  const isQuanah = state.serverMode === 'quanah';
  const ruleset = isQuanah ? quanahRuleset : heroicRuleset;
  const currency = ruleset.currency as UpgradeCurrency;
  const cubeChoices: readonly CubeType[] = isQuanah
    ? ['quanah_qc']
    : getHeroicCubeChoices(config);
  const ratePerHour = getCandidateCurrencyRatePerHour(currency, config);

  const candidates: DropMesoCandidate[] = [];

  for (let i = 0; i < dropItems.length; i++) {
    const item = dropItems[i]!;
    const sum = slotSummaries[i]!;
    if (!sum.countedTowardCap) continue;

    const caps = classifyEquipmentCapabilities(item.name, item.slot, {
      isHologram: item.isHologram,
      isMapaeBadge: item.isMapaeBadge,
      potentialBlockedByOcr: item.canPotential === false,
      serverMode: state.serverMode,
    });
    if (
      item.isHologram ||
      !(item.canPotential ?? caps.canPotential) ||
      item.potentialTier === 'none' ||
      item.itemLevel < 71
    ) {
      continue;
    }

    const curDrop = sum.dropPct;
    const curMeso = sum.mesoPct;

    interface GoalSpec {
      readonly goalId: string;
      readonly title: string;
      readonly detail: string;
      readonly addedDropPct: number;
      readonly addedMesoPct: number;
      readonly isDoubleLine: boolean;
      readonly warningNote?: string;
      readonly targetLines: readonly PotentialLineEntry[];
      readonly matches: (bDrop: number, bMeso: number) => boolean;
    }

    const goals: GoalSpec[] = [];

    if (isQuanah) {
      if (curDrop === 0 && dropDeficit > 0) {
        goals.push({
          goalId: '1l_drop',
          title: 'Roll 1L Item Drop (+20%)',
          detail: 'Roll Legendary accessory for ≥20% Item Drop Rate',
          addedDropPct: Math.min(dropDeficit, 20),
          addedMesoPct: 0,
          isDoubleLine: false,
          targetLines: [{ statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' }],
          matches: (bDrop) => bDrop >= 20,
        });
      }
      if (curDrop < 40 && dropDeficit > 0) {
        const netAdded = Math.min(dropDeficit, 40 - curDrop);
        goals.push({
          goalId: '2l_drop',
          title:
            curDrop === 20
              ? 'Upgrade 1L → 2L Double Drop (+40%)'
              : 'Roll 2L Double Drop (+40%)',
          detail:
            'Needs 2 Legendary Drop lines on one accessory (~654 Bright/QC rolls avg)',
          addedDropPct: netAdded,
          addedMesoPct: 0,
          isDoubleLine: true,
          warningNote:
            'Rare Double Drop (~0.15%/roll) — fill all 9 slots with 1L Drop first (at least 1× 2L needed for 200%)',
          targetLines: [
            { statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' },
            { statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' },
          ],
          matches: (bDrop) => bDrop >= 40,
        });
      }
    } else {
      // Heroic: Meso% (100% cap) and Drop% (200% cap) both matter
      if (curDrop === 0 && curMeso === 0) {
        if (mesoDeficit > 0 && dropDeficit > 0) {
          goals.push({
            goalId: '1l_any',
            title: 'Roll 1L Farm (20% Meso or Drop)',
            detail: 'Accept first +20% Meso or +20% Drop line',
            addedDropPct: Math.min(dropDeficit, 10),
            addedMesoPct: Math.min(mesoDeficit, 10),
            isDoubleLine: false,
            targetLines: [{ statKind: 'mesoPct', value: 20, label: 'Mesos Obtained +20%' }],
            matches: (bDrop, bMeso) => bDrop >= 20 || bMeso >= 20,
          });
        }
        if (mesoDeficit > 0) {
          goals.push({
            goalId: '1l_meso',
            title: 'Roll 1L Mesos Obtained (+20%)',
            detail: 'Prioritize Meso% toward 100% equipment cap',
            addedDropPct: 0,
            addedMesoPct: Math.min(mesoDeficit, 20),
            isDoubleLine: false,
            targetLines: [{ statKind: 'mesoPct', value: 20, label: 'Mesos Obtained +20%' }],
            matches: (_bDrop, bMeso) => bMeso >= 20,
          });
        }
        if (dropDeficit > 0) {
          goals.push({
            goalId: '1l_drop',
            title: 'Roll 1L Item Drop (+20%)',
            detail: 'Target +20% Item Drop Rate line',
            addedDropPct: Math.min(dropDeficit, 20),
            addedMesoPct: 0,
            isDoubleLine: false,
            targetLines: [{ statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' }],
            matches: (bDrop) => bDrop >= 20,
          });
        }
        if (mesoDeficit > 0 && dropDeficit > 0) {
          goals.push({
            goalId: '2l_hybrid',
            title: 'Roll 2L Hybrid (20% Meso + 20% Drop)',
            detail: 'Bright Cube strongly outperforms Glowing on 2L Legendary lines',
            addedDropPct: Math.min(dropDeficit, 20),
            addedMesoPct: Math.min(mesoDeficit, 20),
            isDoubleLine: true,
            warningNote: 'Rare 2L line — finish 1L on all accessories first',
            targetLines: [
              { statKind: 'mesoPct', value: 20, label: 'Mesos Obtained +20%' },
              { statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' },
            ],
            matches: (bDrop, bMeso) => bDrop >= 20 && bMeso >= 20,
          });
        }
      } else if (curMeso >= 20 && curDrop === 0) {
        if (dropDeficit > 0) {
          goals.push({
            goalId: '2l_hybrid_from_meso',
            title: 'Upgrade 1L Meso → 2L Hybrid (Meso + Drop)',
            detail: 'Keep +20% Meso and add +20% Item Drop',
            addedDropPct: Math.min(dropDeficit, 20),
            addedMesoPct: 0,
            isDoubleLine: true,
            warningNote: 'Rare 2L hybrid roll — Bright Cube recommended',
            targetLines: [
              { statKind: 'mesoPct', value: 20, label: 'Mesos Obtained +20%' },
              { statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' },
            ],
            matches: (bDrop, bMeso) => bDrop >= 20 && bMeso >= 20,
          });
        }
        if (curMeso < 40 && mesoDeficit > 0) {
          goals.push({
            goalId: '2l_meso',
            title: 'Upgrade 1L Meso → 2L Meso (+40%)',
            detail: 'Double Meso% line on same accessory',
            addedDropPct: 0,
            addedMesoPct: Math.min(mesoDeficit, 40 - curMeso),
            isDoubleLine: true,
            warningNote: 'Rare 2L line (~0.17%/roll on Bright Cube)',
            targetLines: [
              { statKind: 'mesoPct', value: 20, label: 'Mesos Obtained +20%' },
              { statKind: 'mesoPct', value: 20, label: 'Mesos Obtained +20%' },
            ],
            matches: (_bDrop, bMeso) => bMeso >= 40,
          });
        }
      } else if (curDrop >= 20 && curMeso === 0) {
        if (mesoDeficit > 0) {
          goals.push({
            goalId: '2l_hybrid_from_drop',
            title: 'Upgrade 1L Drop → 2L Hybrid (Meso + Drop)',
            detail: 'Keep +20% Drop and add +20% Mesos Obtained',
            addedDropPct: 0,
            addedMesoPct: Math.min(mesoDeficit, 20),
            isDoubleLine: true,
            warningNote: 'Rare 2L hybrid roll — Bright Cube recommended',
            targetLines: [
              { statKind: 'mesoPct', value: 20, label: 'Mesos Obtained +20%' },
              { statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' },
            ],
            matches: (bDrop, bMeso) => bDrop >= 20 && bMeso >= 20,
          });
        }
        if (curDrop < 40 && dropDeficit > 0) {
          goals.push({
            goalId: '2l_drop',
            title: 'Upgrade 1L Drop → 2L Double Drop (+40%)',
            detail: 'Upgrade to Double Drop line (+40% total)',
            addedDropPct: Math.min(dropDeficit, 40 - curDrop),
            addedMesoPct: 0,
            isDoubleLine: true,
            warningNote: 'Rare 2L Drop — fill remaining slots with 1L first',
            targetLines: [
              { statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' },
              { statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' },
            ],
            matches: (bDrop) => bDrop >= 40,
          });
        }
      }
    }

    for (const goal of goals) {
      let bestCost = Infinity;
      let bestRolls = Infinity;
      let bestCube: CubeType = cubeChoices[0]!;

      for (const cubeType of cubeChoices) {
        const cfg = CUBE_CONFIGS[cubeType];
        const tierUp =
          item.potentialTier !== 'legendary'
            ? computeTierUpCost(ruleset, item.potentialTier, 'legendary', {
                cubeType,
                doubleMiracleTime: config.dmt,
              })
            : { expectedRolls: 0, expectedCost: 0 };

        const buckets = getCachedPotentialBuckets(
          item.slot,
          'legendary',
          item.itemLevel,
          cfg,
        );
        let prob = 0;
        for (const b of buckets) {
          let bDrop = 0;
          let bMeso = 0;
          for (const l of b.lines) {
            if (l.statKind === 'dropPct') bDrop += l.value;
            else if (l.statKind === 'mesoPct') bMeso += l.value;
          }
          if (goal.matches(bDrop, bMeso)) {
            prob += b.prob;
          }
        }
        if (prob <= 1e-8) continue;

        const rerolls = 1 / prob;
        const totalRolls = rerolls + tierUp.expectedRolls;
        const totalCost = rerolls * cfg.costPerRoll + tierUp.expectedCost;
        if (totalCost < bestCost) {
          bestCost = totalCost;
          bestRolls = totalRolls;
          bestCube = cubeType;
        }
      }

      if (!Number.isFinite(bestCost)) continue;

      const effectiveUnits =
        isQuanah
          ? goal.addedDropPct / 20
          : (goal.addedDropPct + goal.addedMesoPct) / 20;
      const costPer20Pct = effectiveUnits > 0 ? bestCost / effectiveUnits : bestCost;

      candidates.push({
        id: `drop:${item.id}:${goal.goalId}`,
        itemId: item.id,
        itemName: item.name,
        slot: item.slot,
        title: goal.title,
        detail: goal.detail,
        addedDropPct: goal.addedDropPct,
        addedMesoPct: goal.addedMesoPct,
        isDoubleLine: goal.isDoubleLine,
        currency,
        cubeName: formatCubeLabel(bestCube),
        expectedCost: bestCost,
        p50Cost: bestCost * 0.693,
        p90Cost: bestCost * 2.303,
        expectedRolls: bestRolls,
        farmingHours: bestCost / ratePerHour,
        costPer20Pct,
        warningNote: goal.warningNote,
        apply: (s: CharacterState): CharacterState => ({
          ...s,
          equipped: s.equipped.map((eq) =>
            eq.id === item.id
              ? {
                  ...eq,
                  potentialTier: 'legendary',
                  potentialLines: goal.targetLines,
                }
              : eq,
          ),
        }),
      });
    }
  }

  // Advisory candidate when empty accessory slots remain (< 9)
  if (equippedDropCount < MAX_DROP_MESO_ACCESSORIES && (dropDeficit > 0 || mesoDeficit > 0)) {
    const sampleSlot = (['ring', 'pendant', 'face', 'eye', 'earring'] as const).find(
      (sl) => (slotUsedCount[sl] ?? 0) < SLOT_CAPS[sl],
    );
    if (sampleSlot) {
      let bestCost = Infinity;
      let bestRolls = Infinity;
      let bestCube: CubeType = cubeChoices[0]!;
      for (const cubeType of cubeChoices) {
        const cfg = CUBE_CONFIGS[cubeType];
        const tierUp = computeTierUpCost(ruleset, 'unique', 'legendary', {
          cubeType,
          doubleMiracleTime: config.dmt,
        });
        const buckets = getCachedPotentialBuckets(sampleSlot, 'legendary', 160, cfg);
        let prob = 0;
        for (const b of buckets) {
          let bDrop = 0;
          let bMeso = 0;
          for (const l of b.lines) {
            if (l.statKind === 'dropPct') bDrop += l.value;
            else if (l.statKind === 'mesoPct') bMeso += l.value;
          }
          if (isQuanah ? bDrop >= 20 : bDrop >= 20 || bMeso >= 20) {
            prob += b.prob;
          }
        }
        if (prob <= 1e-8) continue;
        const rerolls = 1 / prob;
        const totalRolls = rerolls + tierUp.expectedRolls;
        const totalCost = rerolls * cfg.costPerRoll + tierUp.expectedCost;
        if (totalCost < bestCost) {
          bestCost = totalCost;
          bestRolls = totalRolls;
          bestCube = cubeType;
        }
      }
      if (Number.isFinite(bestCost)) {
        candidates.push({
          id: 'drop:new-slot-advisory',
          itemId: null,
          itemName: `Empty Drop ${sampleSlot.toUpperCase()} Slot (Unique → 1L)`,
          slot: 'new_slot',
          title: isQuanah ? 'Add Accessory → Roll 1L Drop (+20%)' : 'Add Accessory → Roll 1L Meso/Drop (+20%)',
          detail: `Fill ${missingSlotLabels.slice(0, 3).join(', ')} before chasing 2L lines`,
          addedDropPct: isQuanah ? Math.min(dropDeficit, 20) : Math.min(dropDeficit, 10),
          addedMesoPct: isQuanah ? 0 : Math.min(mesoDeficit, 10),
          isDoubleLine: false,
          currency,
          cubeName: formatCubeLabel(bestCube),
          expectedCost: bestCost,
          p50Cost: bestCost * 0.693,
          p90Cost: bestCost * 2.303,
          expectedRolls: bestRolls,
          farmingHours: bestCost / ratePerHour,
          costPer20Pct: bestCost,
          warningNote: `${MAX_DROP_MESO_ACCESSORIES - equippedDropCount} unfilled drop accessory slot(s) available`,
        });
      }
    }
  }

  candidates.sort((a, b) => {
    const scoreOf = (c: DropMesoCandidate): number => {
      if (c.expectedCost <= 0) return -Infinity;
      const weightedGain = isQuanah
        ? c.addedDropPct
        : c.addedMesoPct * 1.3 + c.addedDropPct;
      return weightedGain / c.expectedCost;
    };
    return scoreOf(b) - scoreOf(a);
  });

  return {
    serverMode: state.serverMode,
    currentDropPct,
    rawDropPct,
    maxDropPct: EQUIP_DROP_CAP_PCT,
    currentMesoPct,
    rawMesoPct,
    maxMesoPct: EQUIP_MESO_CAP_PCT,
    isComplete: false,
    hasGreedPendant,
    equippedDropCount,
    maxAccessorySlots: MAX_DROP_MESO_ACCESSORIES,
    missingSlotLabels,
    slotSummaries,
    misplacedDropItems,
    candidates,
  };
}
