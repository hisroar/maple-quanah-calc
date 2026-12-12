import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getClassProfile,
  getUsableJewelColors,
  type LibaeArmorSlot,
} from '@maple-opt/rate-data';
import {
  aggregateIed,
  applyStatDelta,
  calibrateBaseline,
  computeEffectiveStat,
  computeFinalDamageGainPct,
  computeRelativeDps,
  computeStatEquivalences,
  type CharacterSnapshot,
} from '@maple-opt/damage-core';
import {
  classifyQuanahItem,
  evaluateActiveEquipSkills,
  evaluateJewelStatDelta,
  getIncrementalJewelCopies,
  getMapaeFragmentSfCost,
  getSocketedJewelDustValue,
  mapaeBadgeRuleset,
  planJewelUpgrade,
  quanahRuleset,
  scoreSocketCompatibility,
  scoreUpgradeObjective,
  solve18of18,
  type ArmorPieceCandidate,
  type JewelInstance,
  type LibaeEquipSlotSkills,
} from '@maple-opt/quanah-rules';

describe('Damage Core & Quanah Systems Cross-Validation', () => {
  const erelBaseline: CharacterSnapshot = {
    classId: 'erel_light',
    level: 265,
    scaledStat: { STR: 5000, DEX: 1200 },
    unaffectedStat: { STR: 8000 },
    jewelFlatStat: { STR: 1500 },
    jewelsAffectedByStatPct: true,
    statPct: { STR: 400, DEX: 80 },
    allStatPct: 50,
    attack: 2500,
    attackPct: 80,
    damagePct: 120,
    bossDamagePct: 260,
    finalDamageSources: [40, 20],
    iedSources: [30, 30, 40, 20],
    critRatePct: 100,
    critDamagePct: 85,
  };

  it('computes Erel Light & Angelic Buster DPS, multiplicative IED/FD, calibration, and stat equivalences', () => {
    const erelProfile = getClassProfile('erel_light');
    assert.equal(erelProfile.weaponMultiplier, 1.49);
    assert.equal(erelProfile.attackType, 'ATT');
    assert.deepEqual(getUsableJewelColors(erelProfile), ['red', 'green', 'gray']);

    const abProfile = getClassProfile('angelic_buster');
    assert.equal(abProfile.weaponMultiplier, 1.7);
    assert.equal(abProfile.isSoulRingOrForceShield, true);
    assert.deepEqual(getUsableJewelColors(abProfile), ['red', 'green', 'purple', 'gray']);

    // Multiplicative IED check: 30% & 30% => 51%
    assert.ok(Math.abs(aggregateIed([30, 30]) - 0.51) < 1e-12);

    const eff = computeEffectiveStat(erelBaseline, erelProfile);
    // STR = (5000 + 1500) * (1 + 450/100) + 8000 = 6500 * 5.5 + 8000 = 43750
    assert.ok(Math.abs(eff.byStat.STR - 43750) < 1e-9);

    const dps = computeRelativeDps(erelBaseline, { isBoss: true, enemyPdrPct: 300 });
    assert.ok(dps.relativeDps > 0);
    assert.ok(Math.abs(dps.finalDamageMultiplier - 1.4 * 1.2) < 1e-12);

    // Baseline calibration scales relative DPS accurately
    const factor = calibrateBaseline(erelBaseline, 120_000_000, { isBoss: true, enemyPdrPct: 300 });
    const calibrated = computeRelativeDps(erelBaseline, {
      isBoss: true,
      enemyPdrPct: 300,
      calibrationFactor: factor,
    });
    assert.ok(Math.abs(calibrated.relativeDps - 120_000_000) < 1e-3);

    // Immutable delta with FD + 100% IED div-by-zero protection
    const boosted = applyStatDelta(erelBaseline, {
      addFinalDamageSources: [15],
      removeIedSources: [100],
    });
    assert.equal(erelBaseline.finalDamageSources.length, 2);
    const fdGain = computeFinalDamageGainPct(erelBaseline, boosted, { isBoss: true, enemyPdrPct: 300 });
    assert.ok(Math.abs(fdGain - 15) < 1e-6);

    // Dual secondary (Dual Blade), Xenon, and Demon Avenger stat models
    const dbProfile = getClassProfile('dual_blade');
    const dbEff = computeEffectiveStat(
      {
        ...erelBaseline,
        classId: 'dual_blade',
        scaledStat: { LUK: 5000, STR: 1000, DEX: 1000 },
        unaffectedStat: {},
        jewelFlatStat: {},
        statPct: { LUK: 300, STR: 50, DEX: 50 },
        allStatPct: 0,
      },
      dbProfile,
    );
    assert.ok(Math.abs(dbEff.statFactor - (4 * 20_000 + 1500 + 1500)) < 1e-9);

    const xenonProfile = getClassProfile('xenon');
    const xenonEff = computeEffectiveStat(
      {
        ...erelBaseline,
        classId: 'xenon',
        scaledStat: { STR: 1000, DEX: 1000, LUK: 1000 },
        unaffectedStat: {},
        jewelFlatStat: {},
        statPct: {},
        allStatPct: 100,
      },
      xenonProfile,
    );
    assert.ok(Math.abs(xenonEff.statFactor - 3.5 * 6000) < 1e-9);

    const daProfile = getClassProfile('demon_avenger');
    const daEff = computeEffectiveStat(
      {
        ...erelBaseline,
        classId: 'demon_avenger',
        scaledStat: { HP: 200_000, STR: 1000 },
        unaffectedStat: {},
        jewelFlatStat: {},
        statPct: { HP: 100 },
        allStatPct: 0,
        pureHp: 40_000,
      },
      daProfile,
    );
    assert.ok(Math.abs(daEff.statFactor - (40_000 / 3.5 + (0.8 * 360_000) / 3.5 + 1000)) < 1e-6);

    // Angelic Buster equivalence ratios
    const abSnap: CharacterSnapshot = {
      ...erelBaseline,
      classId: 'angelic_buster',
      scaledStat: { DEX: 5000, STR: 1000 },
      unaffectedStat: { DEX: 7000 },
      jewelFlatStat: { DEX: 1000 },
      statPct: { DEX: 380, STR: 60 },
    };
    const eq = computeStatEquivalences(abSnap, { isBoss: true, enemyPdrPct: 300 });
    assert.equal(eq.primaryStat, 'DEX');
    assert.ok(eq.attackInScaledPrimaryStat > 1.5 && eq.attackInScaledPrimaryStat < 10);
    assert.ok(eq.pctCritDamageInScaledPrimaryStat > 15);
  });

  it('toggles jewel %Stat scaling accurately via jewelsAffectedByStatPct and evaluateJewelStatDelta', () => {
    const erelProfile = getClassProfile('erel_light');

    const withScaling = computeEffectiveStat(
      { ...erelBaseline, jewelsAffectedByStatPct: true },
      erelProfile,
    );
    const withoutScaling = computeEffectiveStat(
      { ...erelBaseline, jewelsAffectedByStatPct: false },
      erelProfile,
    );
    // Difference = 1500 * (450 / 100) = 6750 STR
    assert.ok(Math.abs(withScaling.byStat.STR - withoutScaling.byStat.STR - 6750) < 1e-9);

    const jewels: readonly JewelInstance[] = [
      { color: 'red', level: 5, statKind: 'STR' }, // +300 STR
      { color: 'green', level: 5, statKind: 'ATT' }, // +60 ATT
    ];
    const scaledDelta = evaluateJewelStatDelta(jewels, erelProfile, {
      affectedByStatPct: true,
    });
    const unscaledDelta = evaluateJewelStatDelta(jewels, erelProfile, {
      affectedByStatPct: false,
    });

    const base = { ...erelBaseline, jewelFlatStat: undefined };
    const dpsScaled = computeFinalDamageGainPct(base, applyStatDelta(base, scaledDelta.statDelta));
    const dpsUnscaled = computeFinalDamageGainPct(base, applyStatDelta(base, unscaledDelta.statDelta));
    assert.ok(dpsScaled > dpsUnscaled);
  });

  it('solves quanah.wiki EU 18/18 worked example, detects 17/18 one-drop completion, enforces Prismatic 3/3 gate, and plans Orbs', () => {
    const euSet: Readonly<Record<LibaeArmorSlot, readonly ArmorPieceCandidate[]>> = {
      hat: [
        {
          id: 'hat-donor',
          slot: 'hat',
          skills: ['dimensional_leap', 'hologram_att_matt', 'hologram_dmg'],
          socketColors: ['red', 'blue', 'blue'],
        },
        {
          id: 'hat-recip',
          slot: 'hat',
          skills: ['hologram_warrior', 'hologram_thief', 'hologram_pirate'],
          socketColors: ['red', 'green', 'gray'],
          isEquipped: true,
        },
      ],
      top: [
        {
          id: 'top-perfect',
          slot: 'top',
          skills: ['white_hole', 'hologram_registry', 'hologram_crit_dmg'],
          usableSocketCount: 3,
        },
      ],
      bottom: [
        {
          id: 'bot-perfect',
          slot: 'bottom',
          skills: ['dimensional_leap', 'hologram_registry', 'hologram_dmg'],
          usableSocketCount: 3,
        },
      ],
      cape: [
        {
          id: 'cape-perfect',
          slot: 'cape',
          skills: ['white_hole', 'hologram_att_matt', 'hologram_crit_dmg'],
          usableSocketCount: 3,
        },
      ],
      gloves: [
        {
          id: 'glv-perfect',
          slot: 'gloves',
          skills: ['dimensional_leap', 'white_hole', 'hologram_dmg'],
          usableSocketCount: 3,
        },
      ],
      shoes: [
        {
          id: 'shoe-perfect',
          slot: 'shoes',
          skills: ['hologram_registry', 'hologram_att_matt', 'hologram_crit_dmg'],
          usableSocketCount: 3,
        },
      ],
    };

    const perfectRes = solve18of18(euSet, 'eu_18_18', { classId: 'erel_light' });
    assert.equal(perfectRes.matchedCount, 18);
    assert.deepEqual(perfectRes.missingLines, {});
    assert.equal(perfectRes.oneDropFinishesIt.possible, false);
    // Only Hat lacks 3 usable sockets -> 1 Dimensional Orb transfer from hat-donor to hat-recip
    assert.equal(perfectRes.orbTransferPlan.totalOrbs, 1);
    assert.equal(perfectRes.orbTransferPlan.totalBytesCost, 1200);
    assert.equal(perfectRes.orbTransferPlan.transfers[0]!.donorId, 'hat-donor');
    assert.equal(perfectRes.orbTransferPlan.transfers[0]!.recipientId, 'hat-recip');

    // Replace Shoes hologram_crit_dmg -> hologram_warrior => 17/18 + oneDropFinishesIt flags Shoes
    const nearSet: typeof euSet = {
      ...euSet,
      shoes: [
        {
          id: 'shoe-17',
          slot: 'shoes',
          skills: ['hologram_registry', 'hologram_att_matt', 'hologram_warrior'],
          usableSocketCount: 3,
        },
      ],
    };
    const nearRes = solve18of18(nearSet, 'eu_18_18', { classId: 'erel_light' });
    assert.equal(nearRes.matchedCount, 17);
    assert.deepEqual(nearRes.missingLines, { hologram_crit_dmg: 1 });
    assert.equal(nearRes.oneDropFinishesIt.possible, true);
    assert.equal(nearRes.oneDropFinishesIt.slots.length, 1);
    assert.equal(nearRes.oneDropFinishesIt.slots[0]!.slot, 'shoes');
    assert.deepEqual(
      [...nearRes.oneDropFinishesIt.slots[0]!.requiredSkills].sort(),
      ['hologram_att_matt', 'hologram_crit_dmg', 'hologram_registry'].sort(),
    );

    // Strict Prismatic 3/3 Gate verification
    const nearSlotList: readonly LibaeEquipSlotSkills[] = Object.values(nearRes.bestSet).map(
      (p) => ({ slot: p.slot, skills: p.skills }),
    );
    const gatedEval = evaluateActiveEquipSkills(nearSlotList, [
      { skillId: 'hologram_crit_dmg', bonusLevel: 5 }, // only 2/3 -> BLOCKED!
      { skillId: 'white_hole', bonusLevel: 5 },        // 3/3 -> Lv.8 (40% FD)!
    ]);
    assert.equal(gatedEval.bySkill.hologram_crit_dmg!.gateMet, false);
    assert.equal(gatedEval.bySkill.hologram_crit_dmg!.activeLevel, 2);
    assert.equal(gatedEval.bySkill.hologram_crit_dmg!.prismaticBonusApplied, 0);
    assert.equal(gatedEval.bySkill.hologram_crit_dmg!.prismaticBonusWasted, 5);

    assert.equal(gatedEval.bySkill.white_hole!.gateMet, true);
    assert.equal(gatedEval.bySkill.white_hole!.activeLevel, 8);
    assert.equal(gatedEval.bySkill.white_hole!.fdPct, 40);
  });

  it('verifies Jewel copy counts, dismantle Dust values, 30k Dust cap, and socket compatibility', () => {
    // Colored Lv 1..5 dismantle Dust: 225 / 850 / 1,975 / 4,225 / 8,350
    assert.deepEqual(
      ([1, 2, 3, 4, 5] as const).map((lv) => getSocketedJewelDustValue('red', lv)),
      [225, 850, 1975, 4225, 8350],
    );
    // Prismatic Lv 1..5 dismantle Dust: 850 / 2,350 / 4,600 / 7,600 / 12,100
    assert.deepEqual(
      ([1, 2, 3, 4, 5] as const).map((lv) => getSocketedJewelDustValue('prismatic', lv)),
      [850, 2350, 4600, 7600, 12100],
    );

    assert.equal(getIncrementalJewelCopies('red', 1, 5), 65);
    assert.equal(getIncrementalJewelCopies('prismatic', 1, 5), 15);

    const plan = planJewelUpgrade({
      color: 'prismatic',
      currentLevel: 1,
      targetLevel: 5,
      ownedDuplicateCopies: 2,
      currentDust: 25_000,
      socketedToDismantle: [{ kind: 'red', level: 5 }], // +8,350 -> 33,350 (exceeds 30k cap)
    });
    assert.equal(plan.totalCopiesRequired, 15);
    assert.equal(plan.additionalCopiesAfterOwned, 13);
    assert.equal(plan.dustCapExceeded, true);
    assert.equal(plan.availableDustCapped, 30_000);
    assert.equal(plan.wastedDust, 3_350);
    assert.equal(plan.copiesFundableFromDust, 10); // 30,000 / 3,000 = 10
    assert.equal(plan.shortfallCopies, 3);

    const compatErel = scoreSocketCompatibility(
      ['red', 'blue', 'gray'],
      getClassProfile('erel_light'),
    );
    assert.equal(compatErel.usableCount, 2);
    assert.equal(compatErel.isFullUsable, false);

    // Bishop (INT/MATT) suffers strict Blue-only socket scarcity in Quanah
    const compatBishop = scoreSocketCompatibility(
      ['red', 'blue', 'gray'],
      getClassProfile('bishop'),
    );
    assert.equal(compatBishop.usableCount, 1);
    assert.equal(compatBishop.isFullUsable, false);

    const compatBishopFull = scoreSocketCompatibility(
      ['blue', 'blue', 'prismatic'],
      getClassProfile('bishop'),
    );
    assert.equal(compatBishopFull.usableCount, 3);
    assert.equal(compatBishopFull.isFullUsable, true);
  });

  it('blocks QC on Hologram items, enforces Mapae Fragment SF currency, and scores Mode A/B/C objectives', () => {
    const hologramCls = classifyQuanahItem({
      name: '[Hologram] Berserked',
      slot: 'face',
    });
    assert.equal(hologramCls.category, 'hologram_temporary');
    assert.equal(hologramCls.allowStarForceWithQc, false);
    assert.equal(hologramCls.allowPotentialWithQc, false);
    assert.equal(hologramCls.allowFlameWithQc, false);
    assert.equal(hologramCls.transfersOnWorldLeap, false);

    const mapaeCls = classifyQuanahItem({
      name: "Inspector's Mapae",
      slot: 'badge',
    });
    assert.equal(mapaeCls.category, 'mapae_badge');
    assert.equal(mapaeCls.sfCurrency, 'mapae_fragment');
    assert.equal(mapaeCls.allowStarForceWithMapaeFragment, true);
    assert.equal(mapaeCls.allowStarForceWithQc, false);
    assert.equal(mapaeRulesetOrStepCostCheck(15), getMapaeFragmentSfCost(15));

    const blockedObj = scoreUpgradeObjective(
      {
        id: 'holo-pot',
        system: 'potential',
        fdGainPct: 5,
        cost: 100,
        item: { name: '[Hologram] Endless Terror', slot: 'ring' },
      },
      'in_quanah',
    );
    assert.equal(blockedObj.eligible, false);
    assert.equal(blockedObj.fdPerCost, 0);

    const jewelCandidate = {
      id: 'jewel-red-5',
      system: 'jewel' as const,
      fdGainPct: 4,
      cost: 100,
    };
    const permanentSfCandidate = {
      id: 'sf-arcane-21',
      system: 'starforce' as const,
      fdGainPct: 2,
      cost: 100,
      item: { name: 'Arcane Umbra Sabre', slot: 'weapon' as const },
    };

    // Mode A (in_quanah): jewel beats sf (4 vs 2)
    assert.ok(
      scoreUpgradeObjective(jewelCandidate, 'in_quanah').fdPerCost >
        scoreUpgradeObjective(permanentSfCandidate, 'in_quanah').fdPerCost,
    );
    // Mode B (post_leap): permanent gear scores 2/100, Quanah-only jewel scores 0
    assert.equal(scoreUpgradeObjective(jewelCandidate, 'post_leap').fdPerCost, 0);
    assert.equal(scoreUpgradeObjective(permanentSfCandidate, 'post_leap').fdPerCost, 0.02);
    // Mode C (hybrid 0.5): jewel = 0.5*4 = 2, permanent = 2 -> tie at weight 0.5
    assert.equal(scoreUpgradeObjective(jewelCandidate, 'hybrid').effectiveFdGainPct, 2);
    assert.equal(scoreUpgradeObjective(permanentSfCandidate, 'hybrid').effectiveFdGainPct, 2);

    assert.equal(quanahRuleset.currency, 'quanah_crystal');
  });
});

function mapaeRulesetOrStepCostCheck(star: number): number {
  return mapaeBadgeRuleset.getStarForceStep(200, star, 1).cost;
}
