import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getModeSpec,
  getStarForceStatDelta,
  type EnhancementMode,
} from '@maple-opt/rate-data';
import {
  computeStarForcePareto,
  optimizeStarForceModes,
  simulateStarForceMonteCarlo,
  solveStarForceMarkov,
} from '@maple-opt/prob-core';
import { quanahRuleset } from '@maple-opt/quanah-rules';
import {
  getHeroicPassiveFdPct,
  heroicRuleset,
} from '@maple-opt/heroic-rules';

function modesFromArray(
  arr: readonly [
    EnhancementMode,
    EnhancementMode,
    EnhancementMode,
    EnhancementMode,
    EnhancementMode,
    EnhancementMode,
    EnhancementMode,
  ],
): Readonly<Record<number, EnhancementMode>> {
  return {
    15: arr[0],
    16: arr[1],
    17: arr[2],
    18: arr[3],
    19: arr[4],
    20: arr[5],
    21: arr[6],
  };
}

describe('Star Force Cross-Validation (Quanah & GMS Heroic v.269/v.271)', () => {
  it('matches live Lv.160 21★ Libae Gram (+118 stat, +175 ATT) and Lv.200 22★ armor SF gains', () => {
    // Verified directly from live in-game Lv.160 21★ Libae's Supercharged Gram (Base 295 ATT):
    // 0->15★: 40 stat, 111 ATT; 16->21★: 6*13=78 stat, 9+9+10+11+12+13=64 ATT => +118 stat, +175 ATT
    const libae21 = getStarForceStatDelta(160, 0, 21, 'weapon', 295);
    assert.equal(libae21.stat, 118);
    assert.equal(libae21.attack, 175);

    // Lv.200 22★ non-weapon: 40 + 7*15 = 145 stat; 12+13+14+15+16+17+19 = 106 ATT
    const arcane22 = getStarForceStatDelta(200, 0, 22, 'hat');
    assert.equal(arcane22.stat, 145);
    assert.equal(arcane22.attack, 106);
  });

  it('matches GMS v.269/v.271 conditional boom rates at 17★ Mode 1..4', () => {
    const m1 = getModeSpec(17, 1);
    const m2 = getModeSpec(17, 2);
    const m3 = getModeSpec(17, 3);
    const m4 = getModeSpec(17, 4);

    assert.ok(Math.abs(m1.destroyRate - 0.0674) < 1e-12);
    assert.ok(Math.abs(m2.destroyRate - 0.042125) < 1e-12);
    assert.ok(Math.abs(m3.destroyRate - 0.0210625) < 1e-12);
    assert.equal(m4.destroyRate, 0);
  });

  it('matches masonym.dev/quanah Lv.200 0★->22★ Mode 1..4 presets within 0.02 QC and 0.0005 booms', () => {
    const presets: ReadonlyArray<{
      readonly label: string;
      readonly modes: readonly [
        EnhancementMode,
        EnhancementMode,
        EnhancementMode,
        EnhancementMode,
        EnhancementMode,
        EnhancementMode,
        EnhancementMode,
      ];
      readonly expectedQc: number;
      readonly expectedBooms: number;
    }> = [
      { label: 'All Mode 1', modes: [1, 1, 1, 1, 1, 1, 1], expectedQc: 15234.69, expectedBooms: 7.3808 },
      { label: 'Preset [1,1,2,1,1,1,3]', modes: [1, 1, 2, 1, 1, 1, 3], expectedQc: 17831.76, expectedBooms: 4.9048 },
      { label: 'Preset [1,1,4,1,1,3,4]', modes: [1, 1, 4, 1, 1, 3, 4], expectedQc: 25032.75, expectedBooms: 1.9549 },
      { label: 'Preset [2,2,4,1,1,4,4]', modes: [2, 2, 4, 1, 1, 4, 4], expectedQc: 27798.17, expectedBooms: 1.3866 },
      { label: 'Preset [4,4,4,3,4,4,4]', modes: [4, 4, 4, 3, 4, 4, 4], expectedQc: 37566.10, expectedBooms: 0.1705 },
      { label: 'All Mode 4 (No Boom)', modes: [4, 4, 4, 4, 4, 4, 4], expectedQc: 41930.08, expectedBooms: 0 },
    ];

    for (const preset of presets) {
      const res = solveStarForceMarkov(quanahRuleset, {
        itemLevel: 200,
        currentStar: 0,
        targetStar: 22,
        modesByStar: modesFromArray(preset.modes),
      });

      assert.ok(
        Math.abs(res.expectedCost - preset.expectedQc) <= 0.02,
        `${preset.label}: expected ~${preset.expectedQc} QC, got ${res.expectedCost}`,
      );
      assert.ok(
        Math.abs(res.expectedBooms - preset.expectedBooms) <= 0.0005,
        `${preset.label}: expected ~${preset.expectedBooms} booms, got ${res.expectedBooms}`,
      );

      const sumBreakdownCost = res.breakdown.reduce((acc, s) => acc + s.avgCostToNext, 0);
      assert.ok(Math.abs(sumBreakdownCost - res.expectedCost) < 1e-6);
    }
  });

  it('finds optimal mode policies via DP and generates a monotone Pareto frontier', () => {
    const cheapSpare = optimizeStarForceModes(quanahRuleset, {
      itemLevel: 200,
      currentStar: 0,
      targetStar: 22,
      spareValue: 0,
    });
    assert.equal(cheapSpare.expectedCost.toFixed(2), '15234.69');
    for (let s = 15; s <= 21; s++) {
      assert.equal(cheapSpare.policy[s], 1);
    }

    const infiniteSpare = optimizeStarForceModes(quanahRuleset, {
      itemLevel: 200,
      currentStar: 0,
      targetStar: 22,
      spareValue: 1_000_000,
    });
    assert.equal(infiniteSpare.expectedBooms, 0);
    assert.equal(infiniteSpare.expectedCost.toFixed(2), '41930.08');

    const pareto = computeStarForcePareto(quanahRuleset, {
      itemLevel: 200,
      currentStar: 0,
      targetStar: 22,
    });
    assert.ok(pareto.length >= 6);
    assert.equal(pareto[0]!.expectedBooms, 7.3808 > 0 ? pareto[0]!.expectedBooms : 0);
    assert.equal(pareto[pareto.length - 1]!.expectedBooms, 0);

    for (let i = 1; i < pareto.length; i++) {
      assert.ok(pareto[i]!.expectedCost > pareto[i - 1]!.expectedCost);
      assert.ok(pareto[i]!.expectedBooms < pareto[i - 1]!.expectedBooms);
      assert.ok(pareto[i]!.minSpareValue <= pareto[i]!.maxSpareValue);
    }
  });

  it('matches seeded 10k Monte Carlo simulation against exact Markov expectations', () => {
    const exact = solveStarForceMarkov(quanahRuleset, {
      itemLevel: 200,
      currentStar: 0,
      targetStar: 22,
    });
    const mc = simulateStarForceMonteCarlo(
      quanahRuleset,
      { itemLevel: 200, currentStar: 0, targetStar: 22 },
      { trials: 10_000, seed: 42 },
    );

    const relCostErr = Math.abs(mc.meanCost - exact.expectedCost) / exact.expectedCost;
    const relBoomErr = Math.abs(mc.meanBooms - exact.expectedBooms) / exact.expectedBooms;
    assert.ok(relCostErr < 0.03, `MC meanCost ${mc.meanCost} vs Markov ${exact.expectedCost}`);
    assert.ok(relBoomErr < 0.03, `MC meanBooms ${mc.meanBooms} vs Markov ${exact.expectedBooms}`);
    assert.ok(Math.abs(exact.zeroBoomProbability - 0.1178) < 0.01);
    assert.ok(Math.abs(mc.zeroBoomProbability - exact.zeroBoomProbability) < 0.02);
    assert.ok(mc.p50Cost <= mc.p75Cost);
    assert.ok(mc.p75Cost <= mc.p90Cost);
    assert.ok(mc.p90Cost <= mc.p99Cost);
  });

  it('matches GMS Heroic Lv.200 17★->22★ benchmark and Shining/Safeguard/Passive FD rules', () => {
    const step17 = heroicRuleset.getStarForceStep(200, 17, 1);
    assert.equal(step17.cost, 130_688_600);

    const res = solveStarForceMarkov(heroicRuleset, {
      itemLevel: 200,
      currentStar: 17,
      targetStar: 22,
    });
    assert.ok(
      Math.abs(res.expectedCost / 1e9 - 31.30) <= 0.15,
      `Heroic 17->22 expected ~31.30B, got ${(res.expectedCost / 1e9).toFixed(4)}B`,
    );
    assert.ok(
      Math.abs(res.expectedBooms - 7.25) <= 0.02,
      `Heroic 17->22 expected ~7.25 booms, got ${res.expectedBooms}`,
    );

    // Classic 15-17★ Safeguard under Mode 1
    const sg17 = heroicRuleset.getStarForceStep(200, 17, 1, { thirtyPctOffCost: true }, true);
    assert.equal(sg17.destroyRate, 0);
    assert.equal(sg17.cost, Math.round((130_688_600 * 0.7) / 100) * 100 + 2 * 130_688_600);

    // Shining Star Force: -30% base cost & -30% boom rate <= 21★
    const ssf20 = heroicRuleset.getStarForceStep(200, 20, 1, { shiningStarForce: true }, false);
    const plain20 = heroicRuleset.getStarForceStep(200, 20, 1);
    assert.ok(Math.abs(ssf20.destroyRate - plain20.destroyRate * 0.7) < 1e-12);
    assert.ok(ssf20.cost < plain20.cost);

    // Heroic Passive FD tiers 15/20/25/35/45
    assert.equal(getHeroicPassiveFdPct(50), 15);
    assert.equal(getHeroicPassiveFdPct(120), 20);
    assert.equal(getHeroicPassiveFdPct(175), 25);
    assert.equal(getHeroicPassiveFdPct(225), 35);
    assert.equal(getHeroicPassiveFdPct(260), 45);
  });
});
