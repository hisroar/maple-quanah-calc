import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWeaponBowConversion,
  getClassProfile,
} from '@maple-opt/rate-data';
import {
  aggregateIed,
  applyStatDelta,
  buildSnapshotFromStatWindow,
  calibrateBaseline,
  computeEffectiveStat,
  computeExactCombatPower,
  computeFinalDamageGainPct,
  computeRelativeDps,
  computeStatEquivalences,
  getDefaultCpFinalDamagePct,
  type CharacterSnapshot,
  type StatWindowInput,
} from '@maple-opt/damage-core';
import {
  classifyQuanahItem,
  getMapaeFragmentSfCost,
  mapaeBadgeRuleset,
  quanahRuleset,
  scoreUpgradeObjective,
} from '@maple-opt/quanah-rules';

describe('Damage Core, Exact Combat Power & Quanah Rules Cross-Validation', () => {
  const erelBaseline: CharacterSnapshot = {
    classId: 'erel_light',
    level: 276,
    scaledStat: { STR: 5000, DEX: 1200 },
    unaffectedStat: { STR: 8000 },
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

  it('computes exact MapleStory Combat Power to the ones place (Heroic & Quanah) + Badger1 Damage Range', () => {
    // 1. Verify Badger1 Quanah screenshot Max Damage Range (Lv.276 Erel Light, 1.49x Gram)
    const badgerWindow: StatWindowInput = {
      classId: 'erel_light',
      level: 276,
      serverMode: 'quanah',
      observedCombatPower: 115_255_645,
      observedMaxDamageRange: 299_629_563,
      str: 53_512,
      dex: 8_928,
      int: 4_521,
      luk: 4_860,
      hp: 109_088,
      mainStatPct: 380,
      secondaryStatPct: 60,
      allStatPct: 75,
      unaffectedMainStat: 14_100,
      unaffectedSecondaryStat: 1_200,
      attack: 6_378,
      attackPct: 115,
      damagePct: 89.0,
      bossDamagePct: 378.5,
      critRatePct: 82,
      critDamagePct: 138.04,
      iedPct: 97.27,
      finalDamagePct: 648.16,
    };

    const badgerEval = computeExactCombatPower(badgerWindow);
    // Displayed FD 648.16% is rounded to 2 decimal places so maxDamageRange is within 0.0002%
    assert.ok(
      Math.abs(badgerEval.maxDamageRange - 299_629_563) / 299_629_563 < 1e-5,
      `Expected ~299,629,563 range, got ${badgerEval.maxDamageRange}`,
    );

    // 2. Exact to-the-ones-place Combat Power verification (Bowmaster Lv.272 Heroic, no weapon delta)
    // Formula: floor(0.01 * (4*50000 + 8000) * floor(2800 * 1.75) * (1 + (60+320)/100) * 1.45 * (1.35 + 0.85))
    //        = floor(0.01 * 208000 * 4900 * 4.8 * 1.45 * 2.2) = 156,059,904
    const exactHeroicWindow: StatWindowInput = {
      classId: 'bowmaster',
      level: 272,
      serverMode: 'heroic',
      observedCombatPower: 156_059_904,
      str: 8_500,
      dex: 52_500,
      int: 4_000,
      luk: 4_000,
      hp: 80_000,
      mainStatPct: 450,
      secondaryStatPct: 60,
      allStatPct: 50,
      unaffectedMainStat: 15_000,
      unaffectedSecondaryStat: 1_000,
      attack: 5_550, // 3000 flat * (1 + 85%)
      attackPct: 85,
      damagePct: 95,
      bossDamagePct: 350,
      critRatePct: 100,
      critDamagePct: 110,
      iedPct: 95,
      finalDamagePct: 143.6,
      excludedSkillMainStat: 2_500,
      excludedSkillSecondaryStat: 500,
      excludedSkillFlatAttack: 200,
      excludedSkillAttackPct: 10,
      excludedSkillDamagePct: 35,
      excludedSkillBossDamagePct: 30,
      excludedSkillCritDamagePct: 25,
      cpFinalDamagePct: 45,
      weaponConversion: {
        itemLevel: 200,
        stars: 22,
        weaponBaseAtt: 318,
        weaponSfAtt: 245,
        weaponFlameAtt: 153,
        isFlameAdvantaged: true,
        bowBaseAtt: 318,
      },
    };
    const exactEval = computeExactCombatPower(exactHeroicWindow);
    assert.equal(exactEval.combatPower, 156_059_904);
    assert.equal(exactEval.diagnostics?.diff, 0);
    assert.equal(exactEval.diagnostics?.isExactMatch, true);

    // 3. Weapon Bow-conversion check (verified to Diff=0 across Lv.160 Libae & Lv.200 Genesis Gram)
    const convLib21 = computeWeaponBowConversion({
      itemLevel: 160,
      stars: 21,
      weaponBaseAtt: 295,
      weaponSfAtt: 175,
      weaponFlameAtt: 118,
      isFlameAdvantaged: true,
      bowBaseAtt: 192,
    });
    assert.equal(convLib21.inferredFlameTier, 6);
    assert.equal(convLib21.bowSfAtt, 140);
    assert.equal(convLib21.bowFlameAtt, 77);
    assert.equal(convLib21.attDelta, -179);

    const convLib2 = computeWeaponBowConversion({
      itemLevel: 160,
      stars: 2,
      weaponBaseAtt: 295,
      weaponSfAtt: 13,
      weaponFlameAtt: 0,
      isFlameAdvantaged: true,
      bowBaseAtt: 192,
    });
    assert.equal(convLib2.attDelta, -108);

    const convGen22 = computeWeaponBowConversion({
      itemLevel: 200,
      stars: 22,
      weaponBaseAtt: 340,
      weaponSfAtt: 228,
      weaponFlameAtt: 163,
      isFlameAdvantaged: true,
      bowBaseAtt: 276,
    });
    assert.equal(convGen22.attDelta, -116);

    // 4. Verified Quanah vs Heroic default CP FD% (Quanah excludes Heroic passive; Tanadian Ruin +10% applies in both)
    assert.equal(getDefaultCpFinalDamagePct('quanah', 281, false), 0);
    assert.equal(getDefaultCpFinalDamagePct('quanah', 281, true), 10);
    assert.equal(getDefaultCpFinalDamagePct('heroic', 281, false), 45);
    assert.equal(getDefaultCpFinalDamagePct('heroic', 281, true), 59.5);

    // 5. Exact Diff === 0 verification across ALL live Badger1 Quanah screenshots
    // (a) Dec 22 unbuffed 21★ Libae Gram: 144,304,438
    const badgerDec22: StatWindowInput = {
      classId: 'erel_light',
      level: 281,
      serverMode: 'quanah',
      observedCombatPower: 144_304_438,
      observedMaxDamageRange: 464_647_375,
      str: 61_792,
      dex: 6_542,
      int: 4_395,
      luk: 4_002,
      hp: 100_541,
      baseMainStat: 9_962,
      baseSecondaryStat: 2_896,
      baseAttack: 3_216,
      mainStatPct: 255,
      secondaryStatPct: 59,
      allStatPct: 60,
      unaffectedMainStat: 20_450,
      unaffectedSecondaryStat: 200,
      attack: 8_040,
      attackPct: 150,
      damagePct: 98.5,
      bossDamagePct: 275.0,
      critRatePct: 86,
      critDamagePct: 166.5,
      iedPct: 97.31,
      finalDamagePct: 670.16,
      excludedSkillBaseMainStat: 384,
      excludedSkillBaseSecondaryStat: 101,
      excludedSkillFlatAttack: 195,
      excludedSkillAttackPct: 40,
      excludedSkillDamagePct: 50,
      excludedSkillBossDamagePct: 20,
      excludedSkillCritDamagePct: 59,
      genesisLiberated: false,
      weaponConversion: {
        itemLevel: 160,
        stars: 21,
        weaponBaseAtt: 295,
        weaponSfAtt: 175,
        weaponFlameAtt: 118,
        isFlameAdvantaged: true,
        bowBaseAtt: 192,
      },
    };
    const bDec22Eval = computeExactCombatPower(badgerDec22);
    assert.equal(bDec22Eval.combatPower, 144_304_438);
    assert.equal(bDec22Eval.diagnostics?.diff, 0);
    assert.ok(Math.abs(bDec22Eval.maxDamageRange - 464_647_375) / 464_647_375 < 1e-4);

    // (b) Dec 23 self-buffed 21★ Libae Gram (post-Berserked expiry): 138,155,679
    const badgerDec23: StatWindowInput = {
      ...badgerDec22,
      observedCombatPower: 138_155_679,
      str: 60_589,
      dex: 6_123,
      baseMainStat: 9_838,
      baseSecondaryStat: 2_794,
      baseAttack: 3_190,
      mainStatPct: 308,
      secondaryStatPct: 112,
      allStatPct: 0,
      attack: 7_975,
      damagePct: 129.5,
      critDamagePct: 175.5,
      excludedSkillBaseMainStat: 398,
      excludedSkillFlatAttack: 230,
      excludedSkillDamagePct: 81,
      excludedSkillCritDamagePct: 68,
    };
    assert.equal(computeExactCombatPower(badgerDec23).diagnostics?.diff, 0);

    // (c) Dec 24 2★ Libae Gram (DCO off, +46 ATT & +7% STR Acumen): 138,617,532
    const badgerLib2: StatWindowInput = {
      classId: 'erel_light',
      level: 281,
      serverMode: 'quanah',
      observedCombatPower: 138_617_532,
      str: 66_171,
      dex: 6_726,
      int: 3_891,
      luk: 4_570,
      hp: 90_474,
      baseMainStat: 10_049,
      baseSecondaryStat: 2_801,
      baseAttack: 3_035,
      mainStatPct: 353,
      secondaryStatPct: 133,
      allStatPct: 0,
      unaffectedMainStat: 20_650,
      unaffectedSecondaryStat: 200,
      attack: 6_434,
      attackPct: 112,
      damagePct: 128.5,
      bossDamagePct: 338.0,
      critRatePct: 107,
      critDamagePct: 175.5,
      iedPct: 97.76,
      finalDamagePct: 736.9,
      excludedSkillBaseMainStat: 398,
      excludedSkillMainStatPct: 0,
      excludedSkillBaseSecondaryStat: 101,
      excludedSkillFlatAttack: 228,
      excludedSkillAttackPct: 40,
      excludedSkillDamagePct: 80,
      excludedSkillBossDamagePct: 20,
      excludedSkillCritDamagePct: 68,
      genesisLiberated: false,
      weaponConversion: {
        itemLevel: 160,
        stars: 2,
        weaponBaseAtt: 295,
        weaponSfAtt: 13,
        weaponFlameAtt: 0,
        isFlameAdvantaged: true,
        bowBaseAtt: 192,
      },
    };
    assert.equal(computeExactCombatPower(badgerLib2).diagnostics?.diff, 0);

    // (d) Dec 24 22★ Liberated Genesis Gram + all 4 live probe steps: Diff === 0 on all 5!
    const badgerGenWindow: StatWindowInput = {
      classId: 'erel_light',
      level: 281,
      serverMode: 'quanah',
      observedCombatPower: 217_243_111,
      observedMaxDamageRange: 588_469_605,
      str: 64_880,
      dex: 6_848,
      int: 3_779,
      luk: 4_465,
      hp: 90_901,
      baseMainStat: 10_215,
      baseSecondaryStat: 3_022,
      baseAttack: 3_460,
      mainStatPct: 333,
      secondaryStatPct: 120,
      allStatPct: 0,
      unaffectedMainStat: 20_650,
      unaffectedSecondaryStat: 200,
      attack: 7_439,
      attackPct: 115,
      damagePct: 129.5,
      bossDamagePct: 448.0,
      critRatePct: 107,
      critDamagePct: 175.5,
      iedPct: 97.34,
      finalDamagePct: 768.48,
      excludedSkillBaseMainStat: 398,
      excludedSkillMainStatPct: 0,
      excludedSkillBaseSecondaryStat: 101,
      excludedSkillFlatAttack: 230,
      excludedSkillAttackPct: 40,
      excludedSkillDamagePct: 81,
      excludedSkillBossDamagePct: 20,
      excludedSkillCritDamagePct: 68,
      genesisLiberated: true,
      weaponConversion: {
        itemLevel: 200,
        stars: 22,
        weaponBaseAtt: 340,
        weaponSfAtt: 228,
        weaponFlameAtt: 163,
        isFlameAdvantaged: true,
        bowBaseAtt: 276,
      },
    };
    const bGenEval = computeExactCombatPower(badgerGenWindow);
    assert.equal(bGenEval.combatPower, 217_243_111);
    assert.equal(bGenEval.diagnostics?.diff, 0);
    assert.equal(bGenEval.cpBowAttDelta, -116);
    assert.ok(Math.abs(bGenEval.cpFinalDamageMultiplier - 1.1) < 1e-9);
    assert.ok(Math.abs(bGenEval.maxDamageRange - 588_469_605) / 588_469_605 < 1e-4);

    // Step 1 (+30 Unaffected STR Hyper Stat): 217,343,665
    assert.equal(
      computeExactCombatPower({
        ...badgerGenWindow,
        observedCombatPower: 217_343_665,
        str: 64_910,
        unaffectedMainStat: 20_680,
      }).diagnostics?.diff,
      0,
    );
    // Step 2 (+3% Boss Damage Hyper Stat): 218,474,682
    const step2Window: StatWindowInput = {
      ...badgerGenWindow,
      observedCombatPower: 218_474_682,
      str: 64_910,
      unaffectedMainStat: 20_680,
      bossDamagePct: 451.0,
    };
    assert.equal(computeExactCombatPower(step2Window).diagnostics?.diff, 0);
    // Step 3 (Gold Knight Emblem unequipped: -10 STR, -10 DEX, -2 ATT, -18% ATT): 195,714,914
    assert.equal(
      computeExactCombatPower({
        ...step2Window,
        observedCombatPower: 195_714_914,
        baseMainStat: 10_205,
        baseSecondaryStat: 3_012,
        baseAttack: 3_458,
        attackPct: 97,
      }).diagnostics?.diff,
      0,
    );
    // Step 4 ([Hologram] Total Control unequipped: -125 STR/DEX, -69 ATT, -13% STR, -10% DEX): 207,232,856
    assert.equal(
      computeExactCombatPower({
        ...step2Window,
        observedCombatPower: 207_232_856,
        baseMainStat: 10_090,
        baseSecondaryStat: 2_897,
        mainStatPct: 320,
        secondaryStatPct: 110,
        baseAttack: 3_391,
      }).diagnostics?.diff,
      0,
    );

    // 6. Stat Window Snapshot Anchoring reproduces exact displayed STR & ATT with zero drift
    const anchoredSnap = buildSnapshotFromStatWindow(badgerWindow);
    const effAnchored = computeEffectiveStat(anchoredSnap, getClassProfile('erel_light'));
    assert.ok(Math.abs(effAnchored.byStat.STR - 53_512) < 1e-6);
    assert.ok(Math.abs(effAnchored.byStat.DEX - 8_928) < 1e-6);
    assert.ok(Math.abs(effAnchored.effectiveAttack - 6_378) < 1e-6);
  });

  it('computes Erel Light & Angelic Buster DPS, multiplicative IED/FD, calibration, and exact stat equivalences', () => {
    const erelProfile = getClassProfile('erel_light');
    assert.equal(erelProfile.weaponMultiplier, 1.49);
    assert.equal(erelProfile.attackType, 'ATT');

    const abProfile = getClassProfile('angelic_buster');
    assert.equal(abProfile.weaponMultiplier, 1.7);
    assert.equal(abProfile.isSoulRingOrForceShield, true);

    assert.ok(Math.abs(aggregateIed([30, 30]) - 0.51) < 1e-12);

    const eff = computeEffectiveStat(erelBaseline, erelProfile);
    // STR = 5000 * (1 + 450/100) + 8000 = 35500
    assert.ok(Math.abs(eff.byStat.STR - 35500) < 1e-9);

    const dps = computeRelativeDps(erelBaseline, { isBoss: true, enemyPdrPct: 300 });
    assert.ok(dps.relativeDps > 0);
    assert.ok(Math.abs(dps.finalDamageMultiplier - 1.4 * 1.2) < 1e-12);

    const factor = calibrateBaseline(erelBaseline, 120_000_000, { isBoss: true, enemyPdrPct: 300 });
    const calibrated = computeRelativeDps(erelBaseline, {
      isBoss: true,
      enemyPdrPct: 300,
      calibrationFactor: factor,
    });
    assert.ok(Math.abs(calibrated.relativeDps - 120_000_000) < 1e-3);

    const boosted = applyStatDelta(erelBaseline, {
      addFinalDamageSources: [15],
      removeIedSources: [100],
    });
    assert.equal(erelBaseline.finalDamageSources.length, 2);
    const fdGain = computeFinalDamageGainPct(erelBaseline, boosted, { isBoss: true, enemyPdrPct: 300 });
    assert.ok(Math.abs(fdGain - 15) < 1e-6);

    // Secondary stat equivalence is computed dynamically (not hardcoded to 0.1)
    const eq = computeStatEquivalences(erelBaseline, { isBoss: true, enemyPdrPct: 300 });
    assert.ok(eq.secondaryStatInScaledPrimaryStat > 0 && eq.secondaryStatInScaledPrimaryStat < 0.25);
    assert.ok(eq.pctAllStatInScaledPrimaryStat > 1);
    assert.ok(eq.attackInScaledPrimaryStat > 1);
  });

  it('enforces post-v.273 Quanah No-SSF rules, blocks Hologram QC, and scores Mode A/B/C objectives', () => {
    // Post-v.273: Sunny Sunday / Shining Star Force MUST have zero effect in Quanah & Mapae
    const plain20 = quanahRuleset.getStarForceStep(200, 20, 1, {}, false);
    const ssf20 = quanahRuleset.getStarForceStep(
      200,
      20,
      1,
      { shiningStarForce: true, sunnySunday30PctLessBoom: true, thirtyPctOffCost: true },
      false,
    );
    assert.equal(ssf20.destroyRate, plain20.destroyRate);
    assert.equal(ssf20.cost, plain20.cost);

    const mapaePlain20 = mapaeBadgeRuleset.getStarForceStep(200, 20, 1, {}, false);
    const mapaeSsf20 = mapaeBadgeRuleset.getStarForceStep(
      200,
      20,
      1,
      { shiningStarForce: true, sunnySunday30PctLessBoom: true },
      false,
    );
    assert.equal(mapaeSsf20.destroyRate, mapaePlain20.destroyRate);
    assert.equal(mapaeSsf20.cost, mapaePlain20.cost);
    assert.equal(mapaeBadgeRuleset.getStarForceStep(200, 15, 1).cost, getMapaeFragmentSfCost(15));

    const hologramCls = classifyQuanahItem({
      name: '[Hologram] Berserked',
      slot: 'face',
    });
    assert.equal(hologramCls.category, 'hologram_temporary');
    assert.equal(hologramCls.allowStarForceWithQc, false);
    assert.equal(hologramCls.allowPotentialWithQc, false);
    assert.equal(hologramCls.allowFlameWithQc, false);

    const mapaeCls = classifyQuanahItem({
      name: "Inspector's Mapae",
      slot: 'badge',
    });
    assert.equal(mapaeCls.category, 'mapae_badge');
    assert.equal(mapaeCls.sfCurrency, 'mapae_fragment');
    assert.equal(mapaeCls.allowStarForceWithMapaeFragment, true);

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

    const mapaeCandidate = {
      id: 'mapae-sf-21',
      system: 'mapae_badge' as const,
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

    assert.ok(
      scoreUpgradeObjective(mapaeCandidate, 'in_quanah').fdPerCost >
        scoreUpgradeObjective(permanentSfCandidate, 'in_quanah').fdPerCost,
    );
    assert.equal(scoreUpgradeObjective(mapaeCandidate, 'post_leap').fdPerCost, 0);
    assert.equal(scoreUpgradeObjective(permanentSfCandidate, 'post_leap').fdPerCost, 0.02);
    assert.equal(scoreUpgradeObjective(mapaeCandidate, 'hybrid').effectiveFdGainPct, 2);
  });
});
