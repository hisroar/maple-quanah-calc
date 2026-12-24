import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStarForceBoomSurvival,
  solveSanityStarForcePlan,
  solveSpareAwareStarForcePlan,
  solveStarForceMarkov,
} from '@maple-opt/prob-core';
import { quanahRuleset } from '@maple-opt/quanah-rules';
import { heroicRuleset } from '@maple-opt/heroic-rules';
import {
  DEFAULT_QUANAH_FARM_RATES,
  EREL_QUANAH_PRESET,
  countSharedItemInstances,
  enumerateUpgradeCandidates,
  getEffectiveItemSfPolicy,
  getEffectiveItemSpares,
  getItemSpareKey,
  resolveItemStarForcePlan,
  updateSharedItemConfig,
  type EquipmentItem,
  type OptimizerConfig,
} from '@maple-opt/optimizer';

describe('Spare-Aware P90/P95 & Sanity Star Force Planner + Shared Spares', () => {
  it('exact boom survival DP matches seeded 50k Monte Carlo boom distribution', () => {
    const policy = { 15: 1, 16: 1, 17: 4, 18: 1, 19: 1, 20: 3, 21: 4 } as const;
    const dist = computeStarForceBoomSurvival(quanahRuleset, {
      itemLevel: 160,
      currentStar: 15,
      targetStar: 22,
      modesByStar: policy,
      maxSpares: 15,
    });

    // Run independent seeded 50k simulation of booms under same policy
    const steps = Array.from({ length: 22 }, (_, s) =>
      quanahRuleset.getStarForceStep(160, s, policy[s as keyof typeof policy] ?? 1),
    );
    let seed = 0x1234abcd;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const trials = 50_000;
    const counts = new Int32Array(20);
    for (let i = 0; i < trials; i++) {
      let star = 15;
      let booms = 0;
      while (star < 22) {
        const sp = steps[star]!;
        const r = rand();
        if (r < sp.successRate) star += 1;
        else if (r < sp.successRate + sp.destroyRate) {
          booms += 1;
          star = sp.traceStar;
        }
      }
      if (booms < counts.length) counts[booms]! += 1;
    }

    let cum = 0;
    for (let k = 0; k <= 8; k++) {
      cum += counts[k]!;
      const emp = cum / trials;
      const exact = dist.survivalBySpares[k]!;
      assert.ok(
        Math.abs(emp - exact) < 0.008,
        `k=${k}: empirical ${emp.toFixed(4)} vs exact ${exact.toFixed(4)}`,
      );
    }
  });

  it('computes optimal P90/P95 static plans, snaps 0 spares to Full M4, and lowers cost monotonically with more spares', () => {
    const p90Zero = solveSpareAwareStarForcePlan(quanahRuleset, {
      itemLevel: 160,
      currentStar: 15,
      targetStar: 22,
      ownedSpares: 0,
      confidence: 0.9,
    });
    assert.equal(p90Zero.snappedToFullSafeguard, true);
    assert.equal(p90Zero.expectedBooms, 0);
    assert.equal(p90Zero.survivalProbability, 1);
    for (let s = 15; s <= 21; s++) {
      assert.equal(p90Zero.policy[s], 4);
    }

    const spareCounts = [0, 1, 2, 3, 5, 8, 'infinite'] as const;
    let prevP90Cost = Infinity;
    let prevP95Cost = Infinity;

    for (const k of spareCounts) {
      const p90 = solveSpareAwareStarForcePlan(quanahRuleset, {
        itemLevel: 160,
        currentStar: 15,
        targetStar: 22,
        ownedSpares: k,
        confidence: 0.9,
      });
      const p95 = solveSpareAwareStarForcePlan(quanahRuleset, {
        itemLevel: 160,
        currentStar: 15,
        targetStar: 22,
        ownedSpares: k,
        confidence: 0.95,
      });

      assert.equal(p90.constraintMet, true);
      assert.equal(p95.constraintMet, true);
      assert.ok(p90.survivalProbability >= 0.9 - 1e-9);
      assert.ok(p95.survivalProbability >= 0.95 - 1e-9);
      assert.ok(p95.expectedCost >= p90.expectedCost - 1e-6);
      assert.ok(p90.expectedCost <= prevP90Cost + 1e-6);
      assert.ok(p95.expectedCost <= prevP95Cost + 1e-6);
      prevP90Cost = p90.expectedCost;
      prevP95Cost = p95.expectedCost;
    }

    // Infinite spares reduces to Mode 1 (cheapest expected QC)
    const p90Inf = solveSpareAwareStarForcePlan(quanahRuleset, {
      itemLevel: 160,
      currentStar: 15,
      targetStar: 22,
      ownedSpares: 'infinite',
      confidence: 0.9,
    });
    const rawM1 = solveStarForceMarkov(quanahRuleset, {
      itemLevel: 160,
      currentStar: 15,
      targetStar: 22,
    });
    assert.ok(Math.abs(p90Inf.expectedCost - rawM1.expectedCost) < 1e-6);
  });

  it('Sanity mode selects the Pareto knee and strictly outperforms naive Mode 2 on both Quanah and Heroic', () => {
    const rawQ = solveStarForceMarkov(quanahRuleset, {
      itemLevel: 160,
      currentStar: 15,
      targetStar: 22,
    });
    const sanityQ = solveSanityStarForcePlan(quanahRuleset, {
      itemLevel: 160,
      currentStar: 15,
      targetStar: 22,
    });
    const naiveM2Q = solveStarForceMarkov(quanahRuleset, {
      itemLevel: 160,
      currentStar: 15,
      targetStar: 22,
      modesByStar: { 15: 4, 16: 4, 17: 4, 18: 2, 19: 2, 20: 2, 21: 2 },
    });

    // Quanah knee (1141134) cuts >70% of booms and beats 4442222 in BOTH cost and booms!
    assert.ok(sanityQ.expectedBooms < rawQ.expectedBooms * 0.32);
    assert.ok(sanityQ.expectedCost < naiveM2Q.expectedCost);
    assert.ok(sanityQ.expectedBooms < naiveM2Q.expectedBooms);

    const rawH = solveStarForceMarkov(heroicRuleset, {
      itemLevel: 160,
      currentStar: 15,
      targetStar: 22,
    });
    const sanityH = solveSanityStarForcePlan(heroicRuleset, {
      itemLevel: 160,
      currentStar: 15,
      targetStar: 22,
    });
    // Heroic knee (4441144) cuts >80% of booms for <1.45x meso!
    assert.ok(sanityH.expectedBooms < rawH.expectedBooms * 0.2);
    assert.ok(sanityH.expectedCost < rawH.expectedCost * 1.45);
  });

  it('shares spares & SF policy between Bossing and Drop Daybreak Pendants, defaults Libae/CRA to infinite, and updates optimizer plans live', () => {
    const bossDaybreak: EquipmentItem = {
      id: 'boss-daybreak',
      name: 'Daybreak Pendant',
      slot: 'pendant',
      gearRole: 'bossing',
      itemLevel: 140,
      stars: 17,
      maxStars: 22,
      baseStat: { STR: 8, DEX: 8, INT: 8, LUK: 8 },
      sfStat: { STR: 47, DEX: 47 },
      flameStat: { STR: 36 },
      flameAllStatPct: 5,
      baseAttack: 2,
      sfAttack: 17,
      flameAttack: 0,
      isFlameAdvantaged: true,
      potentialTier: 'legendary',
      potentialLines: [
        { statKind: 'strPct', value: 12, label: 'STR +12%' },
        { statKind: 'strPct', value: 9, label: 'STR +9%' },
        { statKind: 'strPct', value: 9, label: 'STR +9%' },
      ],
      ownedSpares: 2,
      spareCategory: 'dawn',
    };

    const dropDaybreak: EquipmentItem = {
      ...bossDaybreak,
      id: 'drop-daybreak',
      gearRole: 'drop',
      stars: 17,
      ownedSpares: 0,
      potentialLines: [
        { statKind: 'dropPct', value: 20, label: 'Item Drop Rate +20%' },
        { statKind: 'mesoPct', value: 20, label: 'Mesos Obtained +20%' },
      ],
    };

    let charState = {
      ...EREL_QUANAH_PRESET,
      equipped: [
        EREL_QUANAH_PRESET.equipped.find((i) => i.id === 'erel-hat')!, // Libae
        bossDaybreak,
        dropDaybreak,
      ],
    };

    // Libae defaults to infinite spares automatically
    const libaeHat = charState.equipped.find((i) => i.id === 'erel-hat')!;
    assert.equal(getEffectiveItemSpares(charState, libaeHat), 'infinite');

    // Boss & Drop Daybreak share canonical key and instance count = 2
    assert.equal(getItemSpareKey(bossDaybreak), 'pendant-daybreak');
    assert.equal(getItemSpareKey(dropDaybreak), 'pendant-daybreak');
    assert.equal(countSharedItemInstances(charState, bossDaybreak), 2);

    // Updating spares & SF policy via Drop Daybreak updates Boss Daybreak simultaneously
    charState = updateSharedItemConfig(charState, dropDaybreak, {
      spares: 5,
      sfPreset: 'spare_p95',
    });
    const updatedBoss = charState.equipped.find((i) => i.id === 'boss-daybreak')!;
    const updatedDrop = charState.equipped.find((i) => i.id === 'drop-daybreak')!;
    assert.equal(getEffectiveItemSpares(charState, updatedBoss), 5);
    assert.equal(getEffectiveItemSpares(charState, updatedDrop), 5);
    assert.equal(getEffectiveItemSfPolicy(charState, updatedBoss).sfPreset, 'spare_p95');
    assert.equal(getEffectiveItemSfPolicy(charState, updatedDrop).sfPreset, 'spare_p95');

    const cfg: OptimizerConfig = {
      serverMode: 'quanah',
      optimizationMode: 'in_quanah',
      combatContext: { isBoss: true, enemyPdrPct: 300 },
      farmRates: DEFAULT_QUANAH_FARM_RATES,
      sortBy: 'fdPer1kQc',
    };

    const rep5 = enumerateUpgradeCandidates(charState, cfg);
    const cand22At5 = rep5.candidates.find((c) => c.id === 'sf:boss-daybreak:22');
    const cand20At5 = rep5.candidates.find((c) => c.id === 'sf:boss-daybreak:20');
    assert.ok(cand22At5 && cand20At5);
    assert.equal(cand22At5!.sfPresetUsed, 'spare_p95');
    assert.ok((cand22At5!.survivalProbability ?? 0) >= 0.95 - 1e-9);
    // Intermediate 17->20★ uses the exact same 22★ long-term policy
    assert.deepEqual(cand20At5!.sfPolicy, cand22At5!.sfPolicy);

    // Decrementing spares from 5 -> 1 tightens the plan and raises cost while keeping >=95% survival
    const charAt1 = updateSharedItemConfig(charState, updatedBoss, { spares: 1 });
    const rep1 = enumerateUpgradeCandidates(charAt1, cfg);
    const cand22At1 = rep1.candidates.find((c) => c.id === 'sf:boss-daybreak:22');
    assert.ok(cand22At1);
    assert.ok((cand22At1!.survivalProbability ?? 0) >= 0.95 - 1e-9);
    assert.ok(cand22At1!.expectedCost > cand22At5!.expectedCost);
    assert.ok(cand22At1!.expectedBooms < cand22At5!.expectedBooms);

    // Switching to Sanity updates resolved plan cleanly
    const charSanity = updateSharedItemConfig(charAt1, updatedBoss, { sfPreset: 'sanity' });
    const sanityResolved = resolveItemStarForcePlan(charSanity, updatedBoss);
    assert.equal(sanityResolved.sfPreset, 'sanity');
    assert.equal(sanityResolved.planTargetStar, 22);
    assert.ok(sanityResolved.summaryLabel.startsWith('Sanity:'));
  });
});
