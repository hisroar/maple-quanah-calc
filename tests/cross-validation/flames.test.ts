import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getWeaponFlameLineValue } from '@maple-opt/rate-data';
import {
  computeFlameUpgradeStats,
  evaluateFlameDistribution,
} from '@maple-opt/prob-core';
import { quanahRuleset } from '@maple-opt/quanah-rules';
import { heroicRuleset } from '@maple-opt/heroic-rules';

describe('Bonus Stat (Flame) Exact Subset DP Cross-Validation', () => {
  const scoreArmorStr15 = (opt: { readonly id: string }, _tier: number, val: number): number => {
    switch (opt.id) {
      case 'str':
        return val;
      case 'str_dex':
      case 'str_int':
      case 'str_luk':
        return val * 1.1;
      case 'dex':
      case 'dex_int':
      case 'dex_luk':
        return val * 0.1;
      case 'att':
        return val * 4;
      case 'all_stat_pct':
        return val * 15;
      default:
        return 0;
    }
  };

  it('sums probabilities to 1.0 ± 1e-12 in < 50 ms across advantaged & non-advantaged armor/weapon', () => {
    const configs: ReadonlyArray<{
      readonly label: string;
      readonly slot: 'armor' | 'weapon';
      readonly isFlameAdvantaged: boolean;
      readonly baseWeaponAttack?: number;
    }> = [
      { label: 'Advantaged Armor Lv.200', slot: 'armor', isFlameAdvantaged: true },
      { label: 'Non-Advantaged Armor Lv.200', slot: 'armor', isFlameAdvantaged: false },
      { label: 'Advantaged Weapon Lv.200', slot: 'weapon', isFlameAdvantaged: true, baseWeaponAttack: 353 },
      { label: 'Non-Advantaged Weapon Lv.200', slot: 'weapon', isFlameAdvantaged: false, baseWeaponAttack: 353 },
    ];

    for (const cfg of configs) {
      const res = evaluateFlameDistribution(quanahRuleset, {
        slot: cfg.slot,
        itemLevel: 200,
        baseWeaponAttack: cfg.baseWeaponAttack,
        isFlameAdvantaged: cfg.isFlameAdvantaged,
        flameType: 'quanah_qc',
        scoreQuantizationScale: cfg.slot === 'weapon' ? 2 : 10,
        scoreLine: (opt, tier, val) => {
          if (opt.id === 'boss_dmg_pct') return val * 8;
          if (opt.id === 'dmg_pct') return val * 8;
          return scoreArmorStr15(opt, tier, val);
        },
      });

      assert.ok(
        Math.abs(res.totalProbability - 1.0) < 1e-12,
        `${cfg.label}: probability sum ${res.totalProbability} != 1`,
      );
      assert.ok(
        res.elapsedMs < 50,
        `${cfg.label}: DP elapsed ${res.elapsedMs.toFixed(2)} ms >= 50 ms`,
      );
    }
  });

  it('reproduces StrategyWiki Lv.200 Eternal Flame score percentiles (p80 ~ 85, p95 ~ 125, p99 ~ 155)', () => {
    const res = evaluateFlameDistribution(quanahRuleset, {
      slot: 'armor',
      itemLevel: 200,
      isFlameAdvantaged: true,
      flameType: 'quanah_qc',
      scoreLine: scoreArmorStr15,
    });

    assert.ok(Math.abs(res.percentiles.p80 - 85) <= 6, `p80=${res.percentiles.p80}`);
    assert.ok(Math.abs(res.percentiles.p95 - 125) <= 10, `p95=${res.percentiles.p95}`);
    assert.ok(Math.abs(res.percentiles.p99 - 155) <= 12, `p99=${res.percentiles.p99}`);
    assert.ok(res.percentiles.p50 < res.percentiles.p80);
    assert.ok(res.percentiles.p80 < res.percentiles.p95);
    assert.ok(res.percentiles.p95 < res.percentiles.p99);
    assert.ok(res.percentiles.p99 <= res.percentiles.p99_9);

    const upgrade = computeFlameUpgradeStats(quanahRuleset, {
      slot: 'armor',
      itemLevel: 200,
      isFlameAdvantaged: true,
      flameType: 'quanah_qc',
      scoreLine: scoreArmorStr15,
      minTargetScore: 100,
    });
    assert.ok(upgrade.hitProbability > 0.1 && upgrade.hitProbability < 0.25);
    assert.ok(Math.abs(upgrade.expectedCost - upgrade.expectedRolls * 10) < 1e-9);
  });

  it('matches Arcane Lv.200 (base 353 -> 64/94/129/170/218) and Lv.160 (53/78/107/141/181) weapon flame ATT', () => {
    const arcane200 = [3, 4, 5, 6, 7].map((t) =>
      getWeaponFlameLineValue('att', t, 200, 353, true),
    );
    assert.deepEqual(arcane200, [64, 94, 129, 170, 218]);

    const libae160 = [3, 4, 5, 6, 7].map((t) =>
      getWeaponFlameLineValue('att', t, 160, 353, true),
    );
    assert.deepEqual(libae160, [53, 78, 107, 141, 181]);

    // Verify Heroic Powerful vs Eternal config alignment
    const heroicAdv = heroicRuleset.getFlameConfig('eternal', true);
    const heroicPow = heroicRuleset.getFlameConfig('powerful', false);
    assert.equal(heroicAdv.tierWeights[7], 0.01);
    assert.equal(heroicPow.tierWeights[4], 0.14);
  });
});
