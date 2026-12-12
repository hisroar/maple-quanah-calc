import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  QUANAH_EQUIP_SKILLS,
  type JewelColor,
  type QuanahEquipSkillId,
} from '@maple-opt/rate-data';
import {
  StabilityGate,
  TemporalVoter,
  analyzeFrame,
  classifyJewelSockets,
  fillRect,
  generateGoldenStatWindowFrame,
  generateGoldenTooltipFrame,
  matchQuanahSkillName,
  parseStatLineWithChecksum,
  parseTooltipFromLines,
  type Rect,
  type RgbaFrame,
} from '@maple-opt/cv-core';

describe('CV & OCR Pipeline Golden Frame Verification (1080p & 1440p)', () => {
  it('accurately extracts 1920x1080 and 2560x1440 Libae Supercharged Hat tooltips (stars, stats, pot, 3L skills, sockets)', async () => {
    for (const [w, h, dpi] of [
      [1920, 1080, 1.0],
      [2560, 1440, 1.25],
    ] as const) {
      const frame = generateGoldenTooltipFrame({
        frameWidth: w,
        frameHeight: h,
        dpiScale: dpi,
        title: 'Libae Supercharged Hat',
        reqLevel: 200,
        stars: 22,
        statLines: [
          'STR : +162 (80 +32 +50)',
          'All Stats : +5% (+5%)',
          'Attack Power : +104 (7 +97 +0)',
        ],
        potentialTier: 'legendary',
        potentialLines: ['Cooldown -2s', 'STR +13%', 'STR +10%'],
        equipSkills: ['dimensional_leap', 'hologram_att_matt', 'hologram_dmg'],
        jewelSockets: ['red', 'green', 'prismatic'],
      });

      const res = await analyzeFrame(frame);
      assert.ok(res.tooltip, `${w}x${h} @${dpi}x missing parsed tooltip`);
      const tt = res.tooltip!;

      assert.equal(tt.slot.value, 'hat');
      assert.equal(tt.stars.value, 22);
      assert.equal(tt.itemLevel.value, 200);
      assert.equal(tt.baseStat.STR, 80);
      assert.equal(tt.sfStat.STR, 32);
      assert.equal(tt.flameStat.STR, 50);
      assert.equal(tt.flameAllStatPct, 5);
      assert.equal(tt.baseAttack, 7);
      assert.equal(tt.sfAttack, 97);
      assert.equal(tt.checksumFailures, 0);
      assert.equal(tt.potentialTier.value, 'legendary');
      assert.equal(tt.potentialLines.length, 3);
      assert.deepEqual(
        tt.potentialLines.map((p) => `${p.value.statKind}:${p.value.value}`),
        ['cdrSec:2', 'strPct:13', 'strPct:10'],
      );
      assert.deepEqual(
        tt.equipSkills.map((s) => s.value),
        ['dimensional_leap', 'hologram_att_matt', 'hologram_dmg'],
      );
      assert.deepEqual(
        tt.jewelSockets.map((s) => s.color),
        ['red', 'green', 'prismatic'],
      );
      assert.equal(tt.isTemporary.value, false);
    }
  });

  it('detects temporary [Hologram] Berserked expiry banners across resolutions', async () => {
    const frame = generateGoldenTooltipFrame({
      frameWidth: 2560,
      frameHeight: 1440,
      dpiScale: 1.25,
      title: '[Hologram] Berserked',
      reqLevel: 160,
      stars: 22,
      statLines: ['STR : +184 (10 +129 +45)'],
      potentialTier: 'legendary',
      potentialLines: ['STR +13%', 'STR +10%', 'STR +10%'],
      jewelSockets: ['blue', 'purple', 'locked'],
      expiryText: 'Available until 2026-12-20',
    });

    const res = await analyzeFrame(frame);
    assert.ok(res.tooltip);
    assert.equal(res.tooltip!.slot.value, 'face');
    assert.equal(res.tooltip!.isTemporary.value, true);
    assert.equal(res.tooltip!.stars.value, 22);
    assert.equal(res.tooltip!.baseStat.STR, 10);
    assert.equal(res.tooltip!.sfStat.STR, 129);
    assert.equal(res.tooltip!.flameStat.STR, 45);
    assert.deepEqual(
      res.tooltip!.jewelSockets.map((s) => s.color),
      ['blue', 'purple', 'locked'],
    );
  });

  it('parses Erel Light 1920x1080 Stat Window cleanly', async () => {
    const frame = generateGoldenStatWindowFrame({
      frameWidth: 1920,
      frameHeight: 1080,
      dpiScale: 1.0,
      className: 'Erel Light',
      level: 265,
      combatPower: 98_500_000,
      str: 43_750,
      dex: 8_200,
      attack: 4_860,
      damagePct: 120,
      bossDamagePct: 330,
      iedPct: 95.8,
      critRatePct: 100,
      critDamagePct: 114,
    });

    const res = await analyzeFrame(frame);
    assert.equal(res.detectedRegions[0]?.kind, 'stat_window');
    assert.ok(res.statWindow);
    assert.equal(res.statWindow!.className?.value, 'Erel Light');
    assert.equal(res.statWindow!.level?.value, 265);
    assert.equal(res.statWindow!.observed.combatPower, 98_500_000);
    assert.equal(res.statWindow!.observed.str, 43_750);
    assert.equal(res.statWindow!.observed.dex, 8_200);
    assert.equal(res.statWindow!.observed.attack, 4_860);
    assert.equal(res.statWindow!.observed.damagePct, 120);
    assert.equal(res.statWindow!.observed.bossDamagePct, 330);
    assert.equal(res.statWindow!.observed.iedPct, 95.8);
    assert.equal(res.statWindow!.observed.critRatePct, 100);
    assert.equal(res.statWindow!.observed.critDamagePct, 114);
  });

  it('achieves 100% HSV classification accuracy across all 7 jewel socket colors', () => {
    const colors: readonly (JewelColor | 'locked')[] = [
      'red',
      'green',
      'blue',
      'purple',
      'gray',
      'prismatic',
      'locked',
    ];
    const frame: RgbaFrame = {
      width: 280,
      height: 40,
      data: new Uint8ClampedArray(280 * 40 * 4),
    };
    fillRect(frame, { x: 0, y: 0, width: 280, height: 40 }, [20, 24, 34]);

    const palette: Record<Exclude<JewelColor, 'prismatic'>, readonly [number, number, number]> = {
      red: [228, 54, 58],
      green: [58, 212, 104],
      blue: [54, 138, 238],
      purple: [182, 72, 228],
      gray: [195, 202, 212],
    };

    const rects: Rect[] = colors.map((c, idx) => {
      const r: Rect = { x: 10 + idx * 36, y: 8, width: 24, height: 24 };
      if (c === 'locked') {
        fillRect(frame, r, [22, 24, 30]);
      } else if (c === 'prismatic') {
        fillRect(frame, { x: r.x, y: r.y, width: 8, height: r.height }, [230, 55, 65]);
        fillRect(frame, { x: r.x + 8, y: r.y, width: 8, height: r.height }, [60, 215, 110]);
        fillRect(frame, { x: r.x + 16, y: r.y, width: 8, height: r.height }, [60, 145, 240]);
      } else {
        fillRect(frame, r, palette[c]);
      }
      return r;
    });

    const reads = classifyJewelSockets(frame, rects);
    assert.deepEqual(
      reads.map((r) => r.color),
      colors,
    );
  });

  it('enforces StabilityGate, TemporalVoter consensus, checksum auto-repair, and 13/13 Quanah skill fuzzy matching', () => {
    const f1: RgbaFrame = {
      width: 100,
      height: 100,
      data: new Uint8ClampedArray(100 * 100 * 4).fill(20),
    };
    const f2: RgbaFrame = {
      width: 100,
      height: 100,
      data: new Uint8ClampedArray(100 * 100 * 4).fill(85), // motion burst
    };
    const f3: RgbaFrame = {
      width: 100,
      height: 100,
      data: new Uint8ClampedArray(100 * 100 * 4).fill(85), // steady after motion
    };

    const gate = new StabilityGate({ diffThreshold: 3.5, requiredStableFrames: 2 });
    assert.equal(gate.push(f1).stable, false);
    assert.equal(gate.push(f2).stable, false);
    assert.equal(gate.push(f3).stable, true);

    const voter = new TemporalVoter<number>(3);
    voter.push('hat_stars', 21);
    voter.push('hat_stars', 22);
    voter.push('hat_stars', 22);
    const cons = voter.getConsensus('hat_stars');
    assert.equal(cons?.value, 22);
    assert.ok(cons && cons.agreementRatio > 0.6);

    // Deterministic single-homoglyph arithmetic repair: 8O -> 80 fixes 162 = 80 + 32 + 50
    const repaired = parseStatLineWithChecksum('STR : +162 (8O +32 +50)');
    assert.ok(repaired);
    assert.equal(repaired!.repaired, true);
    assert.equal(repaired!.checksumFailed, false);
    assert.equal(repaired!.base, 80);

    // Unrepairable checksum failure flags red confidence
    const broken = parseStatLineWithChecksum('STR : +999 (80 +32 +50)');
    assert.ok(broken);
    assert.equal(broken!.checksumFailed, true);
    assert.ok(broken!.confidence < 0.75);

    // 100% fuzzy match across OCR-mutated forms of all 13 Quanah Equipment Skills
    for (const [id, def] of Object.entries(QUANAH_EQUIP_SKILLS) as Array<
      [QuanahEquipSkillId, (typeof QUANAH_EQUIP_SKILLS)[QuanahEquipSkillId]]
    >) {
      const noisy = def.name.replace(/e/i, 'c').replace(/o/i, '0');
      const matched = matchQuanahSkillName(noisy);
      assert.ok(matched, `Failed to match skill ${id} from noisy "${noisy}"`);
      assert.equal(matched!.skillId, id);
    }
  });

  it('rejects star-row OCR noise ("t 222 2 2" / "i222 228 24"), parses =/@ potential bullets & MaxHP, and classifies Hearts/slot hints', () => {
    const tc = parseTooltipFromLines({
      titleLines: [
        'i222 228 24',
        '[Hologram] Total Control',
        'Heroic: Untradable',
        'Interactive: Untradahle',
        'Duration: 12/14/2026 23:59 UTC',
      ],
      bodyLines: [
        'Required Job Shared',
        'Required Level Lv. 200',
        'Rank: 5',
        'STR +170 (25 +145)',
        'DEX +170 (25 +145)',
        'Max HP +1250',
        'Attack Power +121 (15 +106)',
        'Enemy DEF Ignored +30%',
      ],
      potentialLinesRaw: [
        '@ Potential : Unique',
        '= DEX +10%',
        '= MaxHP +7%',
        '= MaxHP +7%',
        '® Bonus Potential : None',
      ],
      purpleSkillLines: [],
      stars: 0,
      starsConfidence: 0.9,
      potentialTier: 'unique',
      potentialTierConfidence: 0.95,
      jewelSockets: [],
      hasExpiryBanner: false,
    });

    assert.equal(tc.name.value, '[Hologram] Total Control');
    assert.equal(tc.slot.value, 'heart');
    assert.equal(tc.itemLevel.value, 200);
    assert.equal(tc.potentialTier.value, 'unique');
    assert.deepEqual(
      tc.potentialLines.map((p) => `${p.value.statKind}:${p.value.value}`),
      ['dexPct:10', 'hpPct:7', 'hpPct:7'],
    );
    assert.equal(tc.isTemporary.value, true);
    assert.equal(tc.expiryText, 'Duration: 12/14/2026 23:59 UTC');

    const hat = parseTooltipFromLines({
      titleLines: ['t 222 2 2', "Libae's Supercharged Hat (Warrior)"],
      slotHintLines: ['Armor', 'Hat'],
      bodyLines: ["Set Effect: Libae's Supercharged Equipment Set"],
      potentialLinesRaw: [],
      purpleSkillLines: [],
      stars: 21,
      starsConfidence: 0.98,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      jewelSockets: [],
      hasExpiryBanner: false,
    });

    assert.equal(hat.name.value, "Libae's Supercharged Hat (Warrior)");
    assert.equal(hat.slot.value, 'hat');
    assert.equal(hat.isTemporary.value, false);
  });
});
