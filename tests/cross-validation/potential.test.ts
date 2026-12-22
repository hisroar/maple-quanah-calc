import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { EquipSlot, PotentialTier } from '@maple-opt/rate-data';
import {
  computePotentialEventProb,
  computePotentialUpgradePareto,
  computeTierUpCost,
} from '@maple-opt/prob-core';
import { quanahRuleset } from '@maple-opt/quanah-rules';
import { heroicRuleset } from '@maple-opt/heroic-rules';

describe('Potential Cube Probability Cross-Validation (Post-DEF KMS / Bright / Glowing)', () => {
  it('conserves exact probability sum = 1.0 ± 1e-12 across all major slots and tiers', () => {
    const slots: readonly EquipSlot[] = [
      'weapon',
      'secondary',
      'emblem',
      'hat',
      'gloves',
      'ring',
      'heart',
    ];
    const tiers: readonly PotentialTier[] = ['rare', 'epic', 'unique', 'legendary'];
    const cfg = quanahRuleset.getCubeConfig();

    for (const slot of slots) {
      for (const tier of tiers) {
        const res = computePotentialEventProb(slot, tier, 200, cfg, () => true);
        assert.ok(
          Math.abs(res.totalProbability - 1.0) < 1e-12,
          `Slot ${slot} ${tier} probability sum ${res.totalProbability} != 1`,
        );
      }
    }
  });

  it('matches exact Accessory Legendary 2L+ Meso/Drop closed-form fractions', () => {
    const isMesoOrDrop = (line: { readonly statKind: string }) =>
      line.statKind === 'mesoPct' || line.statKind === 'dropPct';

    const predicate2LPlus = (lines: readonly [{ readonly statKind: string }, { readonly statKind: string }, { readonly statKind: string }]) =>
      lines.filter(isMesoOrDrop).length >= 2;

    const bright = computePotentialEventProb(
      'ring',
      'legendary',
      200,
      quanahRuleset.getCubeConfig('quanah_qc'),
      predicate2LPlus,
    );
    const expectedBright = 360_720 / 59_319_000;
    assert.ok(
      Math.abs(bright.hitProbability - expectedBright) < 1e-12,
      `Bright 2L+ Meso/Drop got ${bright.hitProbability}, expected ${expectedBright}`,
    );

    const glowing = computePotentialEventProb(
      'ring',
      'legendary',
      200,
      heroicRuleset.getCubeConfig('glowing'),
      predicate2LPlus,
    );
    const expectedGlowing = 155_412 / 59_319_000;
    assert.ok(
      Math.abs(glowing.hitProbability - expectedGlowing) < 1e-12,
      `Glowing 2L+ Meso/Drop got ${glowing.hitProbability}, expected ${expectedGlowing}`,
    );
  });

  it('enforces post-DEF L1 weights (Emblem ATT 12% = 2/35, Weapon Boss 40% = 2/41) and duplicate caps', () => {
    const cfg = quanahRuleset.getCubeConfig('quanah_qc');

    const emb100AttL1 = computePotentialEventProb(
      'emblem',
      'legendary',
      100,
      cfg,
      (lines) => lines[0].statKind === 'attPct' && lines[0].value === 12,
    );
    assert.ok(
      Math.abs(emb100AttL1.hitProbability - 2 / 35) < 1e-12,
      `Lv.100 Emblem L1 ATT 12% got ${emb100AttL1.hitProbability}, expected ${2 / 35}`,
    );

    const emb200AttL1 = computePotentialEventProb(
      'emblem',
      'legendary',
      200,
      cfg,
      (lines) => lines[0].statKind === 'attPct' && lines[0].value === 13,
    );
    assert.ok(
      Math.abs(emb200AttL1.hitProbability - 2 / 35) < 1e-12,
      `Lv.200 Emblem L1 ATT 13% got ${emb200AttL1.hitProbability}, expected ${2 / 35}`,
    );

    const wpnBoss40L1 = computePotentialEventProb(
      'weapon',
      'legendary',
      200,
      cfg,
      (lines) => lines[0].statKind === 'bossDmgPct' && lines[0].value === 40,
    );
    assert.ok(
      Math.abs(wpnBoss40L1.hitProbability - 2 / 41) < 1e-12,
      `Weapon L1 Boss 40% got ${wpnBoss40L1.hitProbability}, expected ${2 / 41}`,
    );

    const gloveCrit = computePotentialEventProb(
      'gloves',
      'legendary',
      200,
      cfg,
      (lines) => lines.some((l) => l.statKind === 'critDmgPct'),
    );
    assert.ok(gloveCrit.hitProbability > 0.1);

    const threeBoss = computePotentialEventProb(
      'weapon',
      'legendary',
      200,
      cfg,
      (lines) => lines.filter((l) => l.statKind === 'bossDmgPct').length === 3,
    );
    assert.equal(threeBoss.hitProbability, 0);

    const threeIed = computePotentialEventProb(
      'emblem',
      'legendary',
      200,
      cfg,
      (lines) => lines.filter((l) => l.statKind === 'iedPct').length === 3,
    );
    assert.equal(threeIed.hitProbability, 0);

    const threeDrop = computePotentialEventProb(
      'pendant',
      'legendary',
      200,
      cfg,
      (lines) => lines.filter((l) => l.statKind === 'dropPct').length === 3,
    );
    assert.equal(threeDrop.hitProbability, 0);
  });

  it('computes Quanah QC tier-up costs at 20 QC/roll (and DMT 2× multiplier)', () => {
    const normal = computeTierUpCost(quanahRuleset, 'rare', 'legendary');
    const expectedRolls = 1 / 0.15 + 1 / 0.12 + 1 / 0.0476;
    assert.ok(Math.abs(normal.expectedRolls - expectedRolls) < 1e-10);
    assert.ok(Math.abs(normal.expectedCost - expectedRolls * 20) < 1e-10);

    const dmt = computeTierUpCost(quanahRuleset, 'rare', 'legendary', {
      doubleMiracleTime: true,
    });
    assert.ok(Math.abs(dmt.expectedRolls - expectedRolls / 2) < 1e-10);
    assert.ok(Math.abs(dmt.expectedCost - (expectedRolls / 2) * 20) < 1e-10);
  });

  it('builds a strictly monotone Pareto upgrade frontier for Weapon & Ring', () => {
    const wpnPareto = computePotentialUpgradePareto(quanahRuleset, {
      slot: 'weapon',
      tier: 'legendary',
      itemLevel: 200,
      currentFdPct: 2.0,
      evaluateTripleFdPct(lines) {
        let fd = 0;
        for (const l of lines) {
          if (l.statKind === 'attPct') fd += l.value * 0.45;
          else if (l.statKind === 'bossDmgPct') fd += l.value * 0.10;
          else if (l.statKind === 'iedPct') fd += l.value * 0.08;
        }
        return fd;
      },
    });

    assert.ok(wpnPareto.length >= 5);
    for (let i = 1; i < wpnPareto.length; i++) {
      assert.ok(wpnPareto[i]!.fdGainPct > wpnPareto[i - 1]!.fdGainPct);
      assert.ok(wpnPareto[i]!.expectedRolls >= wpnPareto[i - 1]!.expectedRolls);
      assert.ok(wpnPareto[i]!.expectedCost >= wpnPareto[i - 1]!.expectedCost);
    }

    const ringPareto = computePotentialUpgradePareto(quanahRuleset, {
      slot: 'ring',
      tier: 'legendary',
      itemLevel: 200,
      currentFdPct: 0,
      evaluateTripleFdPct(lines) {
        let pct = 0;
        for (const l of lines) {
          if (l.statKind === 'strPct' || l.statKind === 'allStatPct') {
            pct += l.value;
          }
        }
        return pct * 0.2;
      },
    });
    assert.ok(ringPareto.length >= 3);
    for (let i = 1; i < ringPareto.length; i++) {
      assert.ok(ringPareto[i]!.fdGainPct > ringPareto[i - 1]!.fdGainPct);
      assert.ok(ringPareto[i]!.expectedCost >= ringPareto[i - 1]!.expectedCost);
    }
  });

  it('excludes removed Boss Damage +20% from Unique/Legendary WSE pools and keeps Unique Boss +30% at 5/45', () => {
    const cfg = quanahRuleset.getCubeConfig('quanah_qc');
    for (const slot of ['weapon', 'secondary', 'emblem'] as const) {
      for (const tier of ['unique', 'legendary'] as const) {
        const boss20 = computePotentialEventProb(
          slot,
          tier,
          160,
          cfg,
          (lines) => lines.some((l) => l.statKind === 'bossDmgPct' && l.value === 20),
        );
        assert.equal(boss20.hitProbability, 0, `${slot} ${tier} should never roll Boss Damage +20%`);
      }
    }

    const uniqWpnBoss30L1 = computePotentialEventProb(
      'weapon',
      'unique',
      160,
      cfg,
      (lines) => lines[0].statKind === 'bossDmgPct' && lines[0].value === 30,
    );
    assert.ok(
      Math.abs(uniqWpnBoss30L1.hitProbability - 5 / 45) < 1e-12,
      `Unique Weapon L1 Boss 30% got ${uniqWpnBoss30L1.hitProbability}, expected ${5 / 45}`,
    );
  });
});
