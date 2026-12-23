import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getHeroicPassiveFdPct } from '@maple-opt/heroic-rules';
import { classifyEquipmentCapabilities } from '@maple-opt/rate-data';
import {
  ANGELIC_BUSTER_HEROIC_PRESET,
  DEFAULT_HEROIC_FARM_RATES,
  DEFAULT_QUANAH_FARM_RATES,
  EREL_QUANAH_PRESET,
  buildBudgetRoadmap,
  enumerateUpgradeCandidates,
  evaluateDropMesoProgression,
  pruneExpiredEquipment,
  reconcileCharacterState,
  type EquipmentItem,
  type OptimizerConfig,
} from '@maple-opt/optimizer';

describe('Optimizer Integration Tests (Quanah Badger1 & Heroic Angelic Buster)', () => {
  const quanahCfg: OptimizerConfig = {
    serverMode: 'quanah',
    optimizationMode: 'in_quanah',
    combatContext: { isBoss: true, enemyPdrPct: 300 },
    farmRates: DEFAULT_QUANAH_FARM_RATES,
    sortBy: 'fdPer1kQc',
  };

  it('reconciles Quanah Badger1 from Stat Window, ranks SF/Potential/Flame tracks, blocks Hologram QC, and ignores SSF events', () => {
    enumerateUpgradeCandidates(EREL_QUANAH_PRESET, quanahCfg);
    const warm = enumerateUpgradeCandidates(EREL_QUANAH_PRESET, quanahCfg);

    assert.ok(warm.elapsedMs < 500, `Warm elapsed ${warm.elapsedMs.toFixed(1)} ms >= 500 ms`);
    assert.equal(warm.reconciled.anchoredToStatWindow, true);
    assert.ok(warm.reconciled.combatPowerEvaluation);
    assert.ok(warm.candidates.length > 30);

    // Track summaries cover SF, Potential, Flame, and Mapae, and crown a best QC track
    assert.ok(warm.trackSummaries.length >= 3);
    assert.ok(warm.bestTrack !== null);
    assert.equal(warm.bestTrack!.isBestOverall, true);
    assert.equal(warm.bestTrack!.currency, 'quanah_crystal');
    assert.equal(warm.bestTrack!.relativeToBest, 1);

    // Passing SSF flags in Quanah must NOT change SF cost or booms (post-v.273 removal)
    const warmWithSsfFlag = enumerateUpgradeCandidates(EREL_QUANAH_PRESET, {
      ...quanahCfg,
      sfEvents: { shiningStarForce: true, sunnySunday30PctLessBoom: true },
    });
    const wpnPlain = warm.candidates.find((c) => c.id === 'sf:erel-wpn:22');
    const wpnSsf = warmWithSsfFlag.candidates.find((c) => c.id === 'sf:erel-wpn:22');
    assert.ok(wpnPlain && wpnSsf);
    assert.equal(wpnSsf!.expectedCost, wpnPlain!.expectedCost);
    assert.equal(wpnSsf!.expectedBooms, wpnPlain!.expectedBooms);

    // Holograms blocked from QC enhancements
    const holoNotices = warm.blockedNotices.filter(
      (n) => n.category === 'hologram_temporary',
    );
    assert.equal(holoNotices.length, 2);
    assert.equal(
      warm.candidates.some((c) => c.itemName.includes('[Hologram]')),
      false,
    );

    // Inspector's Mapae strictly uses mapae_fragment currency
    const mapaeCandidates = warm.candidates.filter((c) => c.slot === 'badge');
    assert.ok(mapaeCandidates.length > 0);
    for (const mc of mapaeCandidates) {
      assert.equal(mc.currency, 'mapae_fragment');
      assert.equal(mc.trackId, 'mapae');
      assert.equal(mc.transfersOnWorldLeap, false);
    }
  });

  it('builds dynamic multi-step Quanah QC budget roadmaps with Stat Window compounding', () => {
    const qcMap = buildBudgetRoadmap(EREL_QUANAH_PRESET, quanahCfg, {
      budgetType: 'quanah_crystal',
      budgetAmount: 30_000,
      maxSteps: 8,
    });
    assert.ok(qcMap.steps.length >= 2);
    assert.ok(qcMap.totalCostSpent <= 30_000 + 1e-6);
    assert.ok(qcMap.cumulativeFdGainPct > 1);
    assert.ok(
      qcMap.finalReconciled.evaluation.relativeDps >
        qcMap.initialReconciled.evaluation.relativeDps,
    );
  });

  it('runs Angelic Buster purely in GMS Heroic mode with exact CP verification, +45% FD, Soul Ring MP-exclusion, and Shining SF', () => {
    const heroicCfg: OptimizerConfig = {
      serverMode: 'heroic',
      optimizationMode: 'in_quanah',
      combatContext: { isBoss: true, enemyPdrPct: 380 },
      sfEvents: { shiningStarForce: true },
      sfSafeguard15To17: true,
      heroicCubePreference: 'auto',
      heroicFlameType: 'eternal',
      farmRates: DEFAULT_HEROIC_FARM_RATES,
      sortBy: 'fdPer1BMeso',
    };

    assert.equal(getHeroicPassiveFdPct(ANGELIC_BUSTER_HEROIC_PRESET.level), 45);

    const plainCfg: OptimizerConfig = {
      ...heroicCfg,
      sfEvents: {},
    };
    enumerateUpgradeCandidates(ANGELIC_BUSTER_HEROIC_PRESET, heroicCfg);
    const repShining = enumerateUpgradeCandidates(ANGELIC_BUSTER_HEROIC_PRESET, heroicCfg);
    const repPlain = enumerateUpgradeCandidates(ANGELIC_BUSTER_HEROIC_PRESET, plainCfg);

    assert.ok(repShining.elapsedMs < 500, `Heroic elapsed ${repShining.elapsedMs.toFixed(1)} ms`);
    assert.equal(repShining.blockedNotices.length, 0);
    assert.equal(repShining.reconciled.combatPowerEvaluation?.diagnostics?.diff, 0);
    assert.equal(repShining.trackSummaries.length, 3);
    assert.ok(repShining.bestTrack?.currency === 'meso');

    for (const c of repShining.candidates) {
      assert.equal(c.currency, 'meso');
    }

    const soulRingPots = repShining.candidates.filter(
      (c) => c.slot === 'secondary' && c.system === 'potential',
    );
    assert.ok(soulRingPots.length > 0);
    for (const sr of soulRingPots) {
      assert.equal(sr.detail.toLowerCase().includes('max mp'), false);
    }

    // Shining Star Force still reduces Heroic SF cost & booms
    const sfShining = repShining.candidates.find((c) => c.id === 'sf:ab-shl:20');
    const sfPlain = repPlain.candidates.find((c) => c.id === 'sf:ab-shl:20');
    assert.ok(sfShining && sfPlain);
    assert.ok(sfShining!.expectedCost < sfPlain!.expectedCost);
    assert.ok(sfShining!.expectedBooms <= sfPlain!.expectedBooms);

    const mesoRoad = buildBudgetRoadmap(ANGELIC_BUSTER_HEROIC_PRESET, heroicCfg, {
      budgetType: 'meso',
      budgetAmount: 20_000_000_000,
      maxSteps: 8,
    });
    assert.ok(mesoRoad.steps.length >= 2);
    assert.ok(mesoRoad.totalCostSpent <= 20_000_000_000 + 1);
    assert.ok(mesoRoad.cumulativeFdGainPct > 1);
  });

  it('prunes expired Hologram gear by UTC timestamp and supports empty equipped gear', () => {
    const baseItem = EREL_QUANAH_PRESET.equipped.find((i) => i.slot === 'face')!;
    const badgeItem = EREL_QUANAH_PRESET.equipped.find((i) => i.slot === 'badge')!;
    const testChar = {
      ...EREL_QUANAH_PRESET,
      equipped: [
        { ...baseItem, id: 'expired-holo', name: '[Hologram] Total Control', expiresAtIso: '2026-12-14T23:59:00Z' },
        { ...baseItem, id: 'future-holo', slot: 'ring' as const, name: '[Hologram] Endless Terror', expiresAtIso: '2026-12-20T00:00:00Z' },
        { ...badgeItem, id: 'mapae-test', name: "Inspector's Mapae" },
      ],
    };

    const beforeExpiry = Date.parse('2026-12-14T23:58:00Z');
    assert.equal(pruneExpiredEquipment(testChar, beforeExpiry).removed.length, 0);

    const atExpiry = Date.parse('2026-12-14T23:59:00Z');
    const pruned = pruneExpiredEquipment(testChar, atExpiry);
    assert.deepEqual(pruned.removed.map((i) => i.id), ['expired-holo']);
    assert.deepEqual(pruned.state.equipped.map((i) => i.id), ['future-holo', 'mapae-test']);

    const emptyChar = { ...EREL_QUANAH_PRESET, equipped: [] };
    const emptyRep = enumerateUpgradeCandidates(emptyChar, quanahCfg);
    assert.deepEqual(emptyRep.candidates, []);
    assert.ok(emptyRep.reconciled.evaluation.relativeDps > 0);
  });

  it('blocks SF on event rings/badges/emblems/standard secondaries, allows Astra/Katara/Shield SF, and excludes Oz skill rings', () => {
    const makeStub = (
      id: string,
      name: string,
      slot: EquipmentItem['slot'],
      level = 160,
    ): EquipmentItem => ({
      id,
      name,
      slot,
      itemLevel: level,
      stars: 0,
      baseStat: { STR: 30, DEX: 30 },
      sfStat: {},
      flameStat: {},
      baseAttack: 10,
      sfAttack: 0,
      flameAttack: 0,
      isFlameAdvantaged: false,
      potentialTier: slot !== 'badge' ? 'unique' : 'none',
      potentialLines: [],
      ownedSpares: 1,
    });

    assert.equal(classifyEquipmentCapabilities('Eternal Flame Ring', 'ring').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities('Heroic Awake Ring (Lv. 4)', 'ring').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities("Princess No's Keir", 'secondary').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities('Gold Knight Emblem', 'emblem').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities('Deimos Warrior Shield', 'secondary').canStarForce, true);
    assert.equal(classifyEquipmentCapabilities('Astra Light Keir', 'secondary').canStarForce, true);

    const testChar = {
      ...EREL_QUANAH_PRESET,
      equipped: [
        makeStub('ev1', 'Eternal Flame Ring', 'ring', 120),
        makeStub('oz1', 'Ring of Restraint (Lv. 4)', 'ring', 110),
        makeStub('sec-base', "Princess No's Keir", 'secondary', 140),
        makeStub('sec-astra', 'Astra Light Keir', 'secondary', 200),
        makeStub('emb', 'Gold Knight Emblem', 'emblem', 100),
        makeStub('bdg', 'Crystal Ventus Badge', 'badge', 130),
      ],
    };

    const rep = enumerateUpgradeCandidates(testChar, quanahCfg);
    const hasSfFor = (itemId: string) =>
      rep.candidates.some((c) => c.itemId === itemId && c.system === 'starforce');

    assert.equal(hasSfFor('ev1'), false);
    assert.equal(hasSfFor('sec-base'), false);
    assert.equal(hasSfFor('emb'), false);
    assert.equal(hasSfFor('bdg'), false);
    assert.equal(hasSfFor('sec-astra'), true);
    assert.equal(rep.candidates.some((c) => c.itemId === 'oz1'), false);
    assert.equal(rep.blockedNotices.filter((n) => n.category === 'special_skill_ring').length, 1);
  });

  it('isolates Drop/Farm gear from Bossing FD and preserves Pitched/Slime/Daybreak Mode 4 defaults', () => {
    const baseDmgChar = {
      ...EREL_QUANAH_PRESET,
      equipped: [
        EREL_QUANAH_PRESET.equipped.find((i) => i.id === 'erel-wpn')!,
        EREL_QUANAH_PRESET.equipped.find((i) => i.id === 'erel-pend')!,
      ],
    };
    const baseEval = reconcileCharacterState(baseDmgChar, quanahCfg.combatContext);
    const dropRing: EquipmentItem = {
      id: 'drop-ring-1',
      name: 'Heroic Awake Ring (Lv. 4)',
      slot: 'ring',
      gearRole: 'drop',
      itemLevel: 120,
      stars: 0,
      baseStat: { STR: 40, DEX: 40 },
      sfStat: {},
      flameStat: {},
      baseAttack: 25,
      sfAttack: 0,
      flameAttack: 0,
      isFlameAdvantaged: false,
      potentialTier: 'legendary',
      potentialLines: [{ statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' }],
      ownedSpares: 0,
    };

    const mixedChar = {
      ...baseDmgChar,
      equipped: [...baseDmgChar.equipped, dropRing],
    };
    assert.equal(
      reconcileCharacterState(mixedChar, quanahCfg.combatContext).evaluation.relativeDps,
      baseEval.evaluation.relativeDps,
    );

    const rep = enumerateUpgradeCandidates(mixedChar, quanahCfg);
    assert.equal(rep.candidates.some((c) => c.itemId === 'drop-ring-1'), false);

    const sos22 = rep.candidates.find((c) => c.id === 'sf:erel-pend:22');
    assert.ok(sos22);
    assert.equal(sos22!.sfPresetUsed, 'full_safeguard_m4');
    assert.equal(sos22!.expectedBooms, 0);

    const dropReport = evaluateDropMesoProgression(mixedChar, quanahCfg);
    assert.equal(dropReport.currentDropPct, 20);
  });

  it('ignores Critical Rate lines on WSE potentials even when unbuffed critRatePct < 100 and never recommends Boss +20%', () => {
    // EREL_QUANAH_PRESET has unbuffed statWindow.critRatePct = 86
    assert.equal(EREL_QUANAH_PRESET.statWindow?.critRatePct, 86);
    const rep = enumerateUpgradeCandidates(EREL_QUANAH_PRESET, quanahCfg);
    const wsePots = rep.candidates.filter(
      (c) =>
        c.system === 'potential' &&
        (c.slot === 'weapon' || c.slot === 'secondary' || c.slot === 'emblem'),
    );
    assert.ok(wsePots.length > 0);
    for (const c of wsePots) {
      assert.equal(
        c.detail.includes('Critical Rate'),
        false,
        `WSE potential should never recommend Critical Rate: ${c.itemName} -> ${c.detail}`,
      );
      assert.equal(
        c.detail.includes('Boss Damage +20%'),
        false,
        `WSE potential should never recommend removed Boss Damage +20%: ${c.itemName} -> ${c.detail}`,
      );
      assert.equal(
        c.detail.includes('LUK +') || c.detail.includes('INT +') || c.detail.includes('Magic ATT'),
        false,
        `STR/ATT class WSE potential should mask dead off-stat lines as Any: ${c.itemName} -> ${c.detail}`,
      );
    }
  });

  it('applies Combat / Bossing Buffs (DSE, DCO, Erel, Guild Skills) to DPS without changing exact Combat Power', () => {
    const unbuffedChar = {
      ...EREL_QUANAH_PRESET,
      statWindow: {
        ...EREL_QUANAH_PRESET.statWindow!,
        combatBuffs: { ...EREL_QUANAH_PRESET.statWindow!.combatBuffs, enabled: false },
      },
    };
    const buffedChar = {
      ...EREL_QUANAH_PRESET,
      statWindow: {
        ...EREL_QUANAH_PRESET.statWindow!,
        combatBuffs: {
          enabled: true,
          decentSharpEyes: true,
          guildSkills: true,
          flatMainStat: 58,
          flatAttack: 55,
          damagePct: 31,
          critRatePct: 11,
          critDamagePct: 4,
        },
      },
    };

    const recUnbuffed = reconcileCharacterState(unbuffedChar, { isBoss: true, enemyPdrPct: 300 });
    const recBuffedBoss = reconcileCharacterState(buffedChar, { isBoss: true, enemyPdrPct: 300 });
    const recBuffedMob = reconcileCharacterState(buffedChar, { isBoss: false, enemyPdrPct: 0 });

    // In-game Combat Power never changes from active buffs (DSE/DCO/Erel/Guild Skills)
    assert.equal(
      recBuffedBoss.combatPowerEvaluation?.combatPower,
      recUnbuffed.combatPowerEvaluation?.combatPower,
    );

    // Bossing snapshot reflects DSE (+10% CR, +8% CD) + Erel/DCO (+11% CR, +4% CD, +31% Dmg) + Guild (+30% Boss/Dmg/CD)
    assert.equal(recBuffedBoss.snapshot.critRatePct, 86 + 10 + 11);
    assert.equal(recBuffedBoss.snapshot.critDamagePct, 166.5 + 8 + 4 + 30);
    assert.equal(recBuffedBoss.snapshot.damagePct, 98.5 + 31 + 30);
    assert.equal(recBuffedBoss.snapshot.bossDamagePct, 275 + 30);

    // Mobbing mode keeps DSE + Erel self-buffs, excludes Bossing-only Guild Skills
    assert.equal(recBuffedMob.snapshot.critRatePct, 86 + 10 + 11);
    assert.equal(recBuffedMob.snapshot.critDamagePct, 166.5 + 8 + 4);
    assert.equal(recBuffedMob.snapshot.damagePct, 98.5 + 31);
    assert.equal(recBuffedMob.snapshot.bossDamagePct, 275);

    // MapleScouter-style Bossing Doping toggles (Guild Skills + Sparkling Red Star + G-Buff/MVP/MP + Echo)
    const dopedChar = {
      ...EREL_QUANAH_PRESET,
      statWindow: {
        ...EREL_QUANAH_PRESET.statWindow!,
        combatBuffs: {
          enabled: true,
          guildSkills: true,
          bossRushPotion: true,
          guildBlessing: true,
          mvpSuperpower: true,
          monsterParkPotion: true,
          echoOfHero: true,
        },
      },
    };
    const recDopedBoss = reconcileCharacterState(dopedChar, { isBoss: true, enemyPdrPct: 300 });
    assert.equal(
      recDopedBoss.combatPowerEvaluation?.combatPower,
      recUnbuffed.combatPowerEvaluation?.combatPower,
    );
    assert.equal(recDopedBoss.snapshot.bossDamagePct, 275 + 30 + 20);
    assert.equal(recDopedBoss.snapshot.damagePct, 98.5 + 30);
    assert.equal(recDopedBoss.snapshot.critDamagePct, 166.5 + 30);
    assert.equal(recDopedBoss.snapshot.attackPct, 150 + 4);
    assert.ok(Math.abs(recDopedBoss.snapshot.attack - (3216 + 90)) < 1e-6);
  });
});
