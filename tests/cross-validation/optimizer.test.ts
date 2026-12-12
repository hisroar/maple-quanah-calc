import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getHeroicPassiveFdPct } from '@maple-opt/heroic-rules';
import {
  ANGELIC_BUSTER_HEROIC_PRESET,
  DEFAULT_HEROIC_FARM_RATES,
  DEFAULT_QUANAH_FARM_RATES,
  EREL_QUANAH_PRESET,
  buildBudgetRoadmap,
  enumerateUpgradeCandidates,
  pruneExpiredEquipment,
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
});
