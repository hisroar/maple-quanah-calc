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

describe('Optimizer Integration Tests (Quanah Erel Light & Heroic Angelic Buster)', () => {
  const quanahCfg: OptimizerConfig = {
    serverMode: 'quanah',
    optimizationMode: 'in_quanah',
    combatContext: { isBoss: true, enemyPdrPct: 300 },
    farmRates: DEFAULT_QUANAH_FARM_RATES,
    targetBuild18of18: 'eu_18_18',
  };

  it('reconciles Erel Light in Quanah, blocks Hologram QC, enforces Mapae Fragments, detects CP Trap, and finishes < 500 ms warm', () => {
    // Cold warmup + warm timing check
    enumerateUpgradeCandidates(EREL_QUANAH_PRESET, quanahCfg);
    const warm = enumerateUpgradeCandidates(EREL_QUANAH_PRESET, quanahCfg);

    assert.ok(warm.elapsedMs < 500, `Warm elapsed ${warm.elapsedMs.toFixed(1)} ms >= 500 ms`);
    assert.ok(warm.reconciled.hiddenQuanahFdPct > 100);
    assert.ok(warm.candidates.length > 50);

    // Holograms blocked from QC enhancements
    const holoNotices = warm.blockedNotices.filter(
      (n) => n.category === 'hologram_temporary',
    );
    assert.equal(holoNotices.length, 2);
    const holoCandidates = warm.candidates.filter((c) =>
      c.itemName.includes('[Hologram]'),
    );
    assert.equal(holoCandidates.length, 0);

    // Inspector's Mapae strictly uses mapae_fragment currency
    const mapaeCandidates = warm.candidates.filter((c) => c.slot === 'badge');
    assert.ok(mapaeCandidates.length > 0);
    for (const mc of mapaeCandidates) {
      assert.equal(mc.currency, 'mapae_fragment');
      assert.equal(mc.transfersOnWorldLeap, false);
    }

    // Direct bag swap of 17★ 3L keeper triggers CP Trap badge cleanly
    const cpTrap = warm.candidates.find((c) => c.id.startsWith('skill:swap:'));
    assert.ok(cpTrap);
    assert.equal(cpTrap!.isCpTrap, true);
    assert.ok(cpTrap!.fdGainPct > 10);
    assert.ok(cpTrap!.cpDeltaPct < 0);
  });

  it('shifts ranking between Mode A (in_quanah), Mode B (post_leap), and Mode C (hybrid)', () => {
    const modeA = enumerateUpgradeCandidates(EREL_QUANAH_PRESET, {
      ...quanahCfg,
      optimizationMode: 'in_quanah',
    });
    const modeB = enumerateUpgradeCandidates(EREL_QUANAH_PRESET, {
      ...quanahCfg,
      optimizationMode: 'post_leap',
    });
    const modeC = enumerateUpgradeCandidates(EREL_QUANAH_PRESET, {
      ...quanahCfg,
      optimizationMode: 'hybrid',
      hybridInQuanahWeight: 0.5,
    });

    const jewelA = modeA.candidates.find((c) => c.system === 'jewel');
    const jewelB = modeB.candidates.find((c) => c.id === jewelA?.id);
    const jewelC = modeC.candidates.find((c) => c.id === jewelA?.id);

    assert.ok(jewelA && jewelB && jewelC);
    assert.ok(jewelA!.effectiveFdGainPct > 0);
    assert.equal(jewelB!.effectiveFdGainPct, 0);
    assert.ok(Math.abs(jewelC!.effectiveFdGainPct - jewelA!.fdGainPct * 0.5) < 1e-6);

    // Top-ranked Mode B candidates must transfer on World Leap
    assert.equal(modeB.candidates[0]!.transfersOnWorldLeap, true);
  });

  it('builds dynamic multi-step Quanah budget roadmaps (10 hours and 30,000 QC)', () => {
    const hourMap = buildBudgetRoadmap(EREL_QUANAH_PRESET, quanahCfg, {
      budgetType: 'hours',
      budgetAmount: 10,
      maxSteps: 10,
    });
    assert.ok(hourMap.steps.length >= 4);
    assert.ok(hourMap.cumulativeFdGainPct > 15);
    assert.ok(hourMap.totalHoursSpent <= 10 + 1e-9);

    const qcMap = buildBudgetRoadmap(EREL_QUANAH_PRESET, quanahCfg, {
      budgetType: 'quanah_crystal',
      budgetAmount: 30_000,
      maxSteps: 10,
    });
    assert.ok(qcMap.steps.length >= 3);
    assert.ok(qcMap.totalCostSpent <= 30_000 + 1e-6);
    assert.ok(qcMap.cumulativeFdGainPct > 3);
  });

  it('runs Angelic Buster purely in GMS Heroic (Reboot) mode with +45% FD, Soul Ring MP-exclusion, Shining SF, and 20B Meso roadmap', () => {
    const heroicCfg: OptimizerConfig = {
      serverMode: 'heroic',
      optimizationMode: 'in_quanah',
      combatContext: { isBoss: true, enemyPdrPct: 380 },
      sfEvents: { shiningStarForce: true },
      sfSafeguard15To17: true,
      heroicCubePreference: 'auto',
      heroicFlameType: 'eternal',
      farmRates: DEFAULT_HEROIC_FARM_RATES,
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

    // Strictly zero Quanah currencies or systems in Heroic mode
    for (const c of repShining.candidates) {
      assert.equal(c.currency, 'meso');
      assert.notEqual(c.system, 'jewel');
      assert.notEqual(c.system, 'equip_skill');
    }

    // Soul Ring secondary candidates never roll Max MP %
    const soulRingPots = repShining.candidates.filter(
      (c) => c.slot === 'secondary' && c.system === 'potential',
    );
    assert.ok(soulRingPots.length > 0);
    for (const sr of soulRingPots) {
      assert.equal(sr.detail.toLowerCase().includes('max mp'), false);
    }

    // Shining Star Force strictly reduces SF cost & booms vs plain
    const sfShining = repShining.candidates.find((c) => c.id === 'sf:ab-shl:20');
    const sfPlain = repPlain.candidates.find((c) => c.id === 'sf:ab-shl:20');
    assert.ok(sfShining && sfPlain);
    assert.ok(sfShining!.expectedCost < sfPlain!.expectedCost);
    assert.ok(sfShining!.expectedBooms <= sfPlain!.expectedBooms);

    // 20B Meso dynamic roadmap
    const mesoRoad = buildBudgetRoadmap(ANGELIC_BUSTER_HEROIC_PRESET, heroicCfg, {
      budgetType: 'meso',
      budgetAmount: 20_000_000_000,
      maxSteps: 8,
    });
    assert.ok(mesoRoad.steps.length >= 2);
    assert.ok(mesoRoad.totalCostSpent <= 20_000_000_000 + 1);
    assert.ok(mesoRoad.cumulativeFdGainPct > 2);
  });

  it('prunes expired Hologram gear by UTC timestamp, ignores non-Libae sockets, and supports empty equipped gear', () => {
    const baseItem = EREL_QUANAH_PRESET.equipped.find((i) => i.slot === 'face')!;
    const badgeItem = EREL_QUANAH_PRESET.equipped.find((i) => i.slot === 'badge')!;
    const testChar = {
      ...EREL_QUANAH_PRESET,
      equipped: [
        { ...baseItem, id: 'expired-holo', name: '[Hologram] Total Control', expiresAtIso: '2026-12-14T23:59:00Z' },
        { ...baseItem, id: 'future-holo', slot: 'ring' as const, name: '[Hologram] Endless Terror', expiresAtIso: '2026-12-20T00:00:00Z' },
        {
          ...badgeItem,
          id: 'bad-mapae',
          name: "Inspector's Mapae",
          socketColors: ['red', 'green', 'blue'] as const,
        },
      ],
    };

    const repWithBadMapae = enumerateUpgradeCandidates(testChar, quanahCfg);
    assert.equal(
      repWithBadMapae.candidates.some((c) => c.itemId === 'bad-mapae' && c.system === 'jewel'),
      false,
    );

    const beforeExpiry = Date.parse('2026-12-14T23:58:00Z');
    assert.equal(pruneExpiredEquipment(testChar, beforeExpiry).removed.length, 0);

    const atExpiry = Date.parse('2026-12-14T23:59:00Z');
    const pruned = pruneExpiredEquipment(testChar, atExpiry);
    assert.deepEqual(
      pruned.removed.map((i) => i.id),
      ['expired-holo'],
    );
    assert.deepEqual(
      pruned.state.equipped.map((i) => i.id),
      ['future-holo', 'bad-mapae'],
    );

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
      potLines: EquipmentItem['potentialLines'] = [],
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
      potentialTier: potLines.length > 0 || slot !== 'badge' ? 'unique' : 'none',
      potentialLines: potLines,
      ownedSpares: 1,
    });

    assert.equal(classifyEquipmentCapabilities('Eternal Flame Ring', 'ring').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities('Heroic Awake Ring (Lv. 4)', 'ring').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities('Heroic Tenebris Expedition Ring', 'ring').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities("Princess No's Keir", 'secondary').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities('Gold Knight Emblem', 'emblem').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities('Crystal Ventus Badge', 'badge').canStarForce, false);
    assert.equal(classifyEquipmentCapabilities('Deimos Warrior Shield', 'secondary').canStarForce, true);
    assert.equal(classifyEquipmentCapabilities('Arcane Umbra Katara', 'secondary').canStarForce, true);
    assert.equal(classifyEquipmentCapabilities('Astra Radiant Keir', 'secondary').canStarForce, true);
    assert.equal(classifyEquipmentCapabilities('Heroic Force Shield', 'secondary').canStarForce, false);

    const testChar = {
      ...EREL_QUANAH_PRESET,
      equipped: [
        makeStub('ev1', 'Eternal Flame Ring', 'ring', 120),
        makeStub('ev2', 'Heroic Awake Ring (Lv. 4)', 'ring', 120),
        makeStub('ev3', 'Heroic Tenebris Expedition Ring', 'ring', 120),
        makeStub('oz1', 'Ring of Restraint (Lv. 4)', 'ring', 110),
        makeStub('oz2', 'Continuous Ring (Lv. 4)', 'ring', 110),
        makeStub('sec-base', "Princess No's Keir", 'secondary', 140),
        makeStub('sec-astra', 'Astra Light Keir', 'secondary', 200),
        makeStub('sec-shield', 'Deimos Warrior Shield', 'secondary', 130),
        makeStub('emb', 'Gold Knight Emblem', 'emblem', 100),
        makeStub('bdg', 'Crystal Ventus Badge', 'badge', 130),
      ],
    };

    const rep = enumerateUpgradeCandidates(testChar, quanahCfg);
    const hasSfFor = (itemId: string) =>
      rep.candidates.some((c) => c.itemId === itemId && c.system === 'starforce');

    // Non-SF items never appear as Star Force upgrades
    assert.equal(hasSfFor('ev1'), false);
    assert.equal(hasSfFor('ev2'), false);
    assert.equal(hasSfFor('ev3'), false);
    assert.equal(hasSfFor('sec-base'), false);
    assert.equal(hasSfFor('emb'), false);
    assert.equal(hasSfFor('bdg'), false);

    // Astra secondary & Deimos shield CAN be Star Forced
    assert.equal(hasSfFor('sec-astra'), true);
    assert.equal(hasSfFor('sec-shield'), true);

    // Oz special skill rings generate zero enhancement candidates and show guardrail notice
    assert.equal(
      rep.candidates.some((c) => c.itemId === 'oz1' || c.itemId === 'oz2'),
      false,
    );
    assert.equal(
      rep.blockedNotices.filter((n) => n.category === 'special_skill_ring').length,
      2,
    );
  });

  it('isolates Drop/Farm gear from Bossing FD, tracks Quanah Drop% & Heroic Meso+Drop caps, and collapses when maxed', () => {
    const baseDmgChar = {
      ...EREL_QUANAH_PRESET,
      equipped: [
        EREL_QUANAH_PRESET.equipped.find((i) => i.id === 'erel-wpn')!,
        EREL_QUANAH_PRESET.equipped.find((i) => i.id === 'erel-ring2')!, // Damage Superior Gollux Ring
      ],
    };
    const baseBossEval = reconcileCharacterState(baseDmgChar, quanahCfg.combatContext);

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
      potentialLines: [{ statKind: 'strPct', value: 12, label: 'STR +12%' }],
      ownedSpares: 0,
    };
    const greedPend: EquipmentItem = {
      id: 'drop-greed',
      name: 'Greed Pendant',
      slot: 'pendant',
      gearRole: 'drop',
      itemLevel: 75,
      stars: 5,
      baseStat: { STR: 3, DEX: 3 },
      sfStat: {},
      flameStat: {},
      baseAttack: 0,
      sfAttack: 0,
      flameAttack: 0,
      isFlameAdvantaged: false,
      potentialTier: 'legendary',
      potentialLines: [{ statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' }],
      ownedSpares: 0,
    };

    const mixedChar = {
      ...baseDmgChar,
      equipped: [...baseDmgChar.equipped, dropRing, greedPend],
    };
    const mixedEval = reconcileCharacterState(mixedChar, quanahCfg.combatContext);
    assert.equal(
      mixedEval.evaluation.relativeDps,
      baseBossEval.evaluation.relativeDps,
      'Drop-tagged accessories must NOT inflate Bossing FD or stats',
    );

    const mixedRep = enumerateUpgradeCandidates(mixedChar, quanahCfg);
    assert.equal(
      mixedRep.candidates.some((c) => c.itemId === 'drop-ring-1' || c.itemId === 'drop-greed'),
      false,
      'Drop-tagged accessories must NOT appear in Bossing upgrade queue',
    );

    const qDrop = evaluateDropMesoProgression(mixedChar, quanahCfg);
    assert.equal(qDrop.currentDropPct, 20);
    assert.equal(qDrop.hasGreedPendant, true);
    assert.equal(qDrop.isComplete, false);
    const q1L = qDrop.candidates.find((c) => c.id === 'drop:drop-ring-1:1l_drop');
    const q2L = qDrop.candidates.find((c) => c.id === 'drop:drop-ring-1:2l_drop');
    assert.ok(q1L && q2L);
    assert.ok(q1L!.expectedRolls < 15 && q2L!.expectedRolls > 500);
    assert.ok(q1L!.costPer20Pct < q2L!.costPer20Pct / 10);

    // Quanah 200% Drop cap collapses the tracker
    const maxedQuanahDropItems: EquipmentItem[] = Array.from({ length: 5 }, (_, idx) => ({
      ...dropRing,
      id: `qmax-${idx}`,
      slot: idx < 4 ? ('ring' as const) : ('pendant' as const),
      potentialLines: [
        { statKind: 'dropPct' as const, value: 20 },
        { statKind: 'dropPct' as const, value: 20 },
      ],
    }));
    const qMaxRep = evaluateDropMesoProgression(
      { ...baseDmgChar, equipped: maxedQuanahDropItems },
      quanahCfg,
    );
    assert.equal(qMaxRep.currentDropPct, 200);
    assert.equal(qMaxRep.isComplete, true);
    assert.deepEqual(qMaxRep.candidates, []);

    // Heroic weighs Meso (100% cap) & Drop (200% cap) separately and stays active at 200% Drop if Meso < 100%
    const heroicCfg: OptimizerConfig = {
      serverMode: 'heroic',
      optimizationMode: 'in_quanah',
      combatContext: { isBoss: true, enemyPdrPct: 380 },
      heroicCubePreference: 'auto',
      farmRates: DEFAULT_HEROIC_FARM_RATES,
    };
    const heroicDropHalf = evaluateDropMesoProgression(
      { ...ANGELIC_BUSTER_HEROIC_PRESET, equipped: [dropRing, greedPend] },
      heroicCfg,
    );
    assert.equal(heroicDropHalf.isComplete, false);
    const hybridCand = heroicDropHalf.candidates.find(
      (c) => c.id === 'drop:drop-ring-1:2l_hybrid',
    );
    assert.ok(hybridCand);
    assert.equal(
      hybridCand!.cubeName,
      'Bright Cube',
      'Heroic auto cube should prefer Bright Cube on rare 2L lines',
    );

    const drop200NoMeso = evaluateDropMesoProgression(
      { ...ANGELIC_BUSTER_HEROIC_PRESET, equipped: maxedQuanahDropItems },
      heroicCfg,
    );
    assert.equal(drop200NoMeso.currentDropPct, 200);
    assert.equal(drop200NoMeso.currentMesoPct, 0);
    assert.equal(drop200NoMeso.isComplete, false);

    const meso100Drop200: EquipmentItem[] = [
      ...maxedQuanahDropItems,
      {
        ...dropRing,
        id: 'h-meso-1',
        slot: 'face',
        potentialLines: [
          { statKind: 'mesoPct', value: 20 },
          { statKind: 'mesoPct', value: 20 },
        ],
      },
      {
        ...dropRing,
        id: 'h-meso-2',
        slot: 'eye',
        potentialLines: [
          { statKind: 'mesoPct', value: 20 },
          { statKind: 'mesoPct', value: 20 },
        ],
      },
      {
        ...dropRing,
        id: 'h-meso-3',
        slot: 'earring',
        potentialLines: [{ statKind: 'mesoPct', value: 20 }],
      },
    ];
    const hMaxRep = evaluateDropMesoProgression(
      { ...ANGELIC_BUSTER_HEROIC_PRESET, equipped: meso100Drop200 },
      heroicCfg,
    );
    assert.equal(hMaxRep.currentDropPct, 200);
    assert.equal(hMaxRep.currentMesoPct, 100);
    assert.equal(hMaxRep.isComplete, true);
    assert.deepEqual(hMaxRep.candidates, []);
  });

  it('defaults Pitched Boss and Quanah Slime/Daybreak to Mode 4 safeguard, honors per-item preset overrides, and suppresses phantom jewels on scanned armor', () => {
    const sos: EquipmentItem = {
      ...EREL_QUANAH_PRESET.equipped.find((i) => i.id === 'erel-pend')!,
      stars: 18,
    };
    const slimeRing: EquipmentItem = {
      ...sos,
      id: 'slime-ring',
      name: 'Guardian Angel Ring',
      slot: 'ring',
      stars: 18,
      spareCategory: undefined,
      sfPreset: undefined,
    };
    const daybreakPend: EquipmentItem = {
      ...sos,
      id: 'daybreak-pend',
      name: 'Daybreak Pendant',
      slot: 'pendant',
      stars: 18,
      spareCategory: undefined,
      sfPreset: undefined,
    };
    const scannedLibaeHat: EquipmentItem = {
      ...EREL_QUANAH_PRESET.equipped.find((i) => i.id === 'erel-hat')!,
      id: 'scanned-hat-no-jewels',
      socketColors: ['red', 'green', 'blue'],
      socketedJewels: undefined,
    };

    const charSafe = {
      ...EREL_QUANAH_PRESET,
      equipped: [sos, slimeRing, daybreakPend, scannedLibaeHat],
    };
    const repSafe = enumerateUpgradeCandidates(charSafe, quanahCfg);

    const sos22 = repSafe.candidates.find((c) => c.id === 'sf:erel-pend:22');
    const slime22 = repSafe.candidates.find((c) => c.id === 'sf:slime-ring:22');
    const daybreak22 = repSafe.candidates.find((c) => c.id === 'sf:daybreak-pend:22');
    assert.ok(sos22 && slime22 && daybreak22);
    assert.equal(sos22!.sfPresetUsed, 'full_safeguard_m4');
    assert.equal(sos22!.expectedBooms, 0);
    assert.equal(slime22!.sfPresetUsed, 'full_safeguard_m4');
    assert.equal(slime22!.expectedBooms, 0);
    assert.equal(daybreak22!.sfPresetUsed, 'full_safeguard_m4');
    assert.equal(daybreak22!.expectedBooms, 0);

    // Phantom empty-socket Jewel Lv.1 candidates are suppressed when socketedJewels is undefined
    assert.equal(
      repSafe.candidates.some(
        (c) => c.itemId === 'scanned-hat-no-jewels' && c.system === 'jewel',
      ),
      false,
    );

    // Overriding preset to raw no_safeguard or safe_step_m3_m4 changes expected booms & cost
    const charOverrides = {
      ...EREL_QUANAH_PRESET,
      equipped: [
        { ...sos, sfPreset: 'no_safeguard' as const },
        { ...daybreakPend, sfPreset: 'safe_step_m3_m4' as const },
      ],
    };
    const repOver = enumerateUpgradeCandidates(charOverrides, quanahCfg);
    const rawSos22 = repOver.candidates.find((c) => c.id === 'sf:erel-pend:22');
    const stepDaybreak22 = repOver.candidates.find((c) => c.id === 'sf:daybreak-pend:22');
    assert.ok(rawSos22 && stepDaybreak22);
    assert.equal(rawSos22!.sfPresetUsed, 'no_safeguard');
    assert.ok(rawSos22!.expectedBooms > 0.5);
    assert.ok(rawSos22!.expectedCost < sos22!.expectedCost);
    assert.equal(stepDaybreak22!.sfPresetUsed, 'safe_step_m3_m4');
    assert.ok(stepDaybreak22!.expectedBooms > 0 && stepDaybreak22!.expectedBooms < rawSos22!.expectedBooms);
  });
});
