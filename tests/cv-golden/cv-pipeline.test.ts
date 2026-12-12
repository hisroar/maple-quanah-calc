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
  countHeaderStars,
  detectPotentialLineTiers,
  fillRect,
  generateGoldenStatWindowFrame,
  generateGoldenTooltipFrame,
  matchQuanahSkillName,
  normalizeEquipmentName,
  parsePotentialLines,
  parseStatLineWithChecksum,
  parseTooltipFromLines,
  parseUtcExpiryIso,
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
    assert.equal(res.tooltip!.expiresAtIso, '2026-12-20T23:59:00Z');
    assert.equal(res.tooltip!.stars.value, 22);
    assert.equal(res.tooltip!.baseStat.STR, 10);
    assert.equal(res.tooltip!.sfStat.STR, 129);
    assert.equal(res.tooltip!.flameStat.STR, 45);
    assert.deepEqual(res.tooltip!.jewelSockets, []);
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

  it('rejects non-skill boilerplate, gates weapon/secondary equipSkills, filters Combat Power title noise, and counts exact 21 stars amid noise', () => {
    assert.equal(matchQuanahSkillName('Scroll Enhancement None'), null);
    assert.equal(
      matchQuanahSkillName("Star Force, Scroll, Bonus Stats Can't Enhance"),
      null,
    );
    assert.equal(
      matchQuanahSkillName('Check the enhancement details by using the'),
      null,
    );
    assert.equal(
      matchQuanahSkillName("Grants [Murgoth's Suspicious Company] Skill"),
      null,
    );

    const weapon = parseTooltipFromLines({
      titleLines: ["Libae's Supercharged Gram"],
      slotHintLines: ['Weapon Two-handed', 'Gram'],
      bodyLines: [
        'Required Job Erel Light',
        'Required Level Lv. 160',
        'Attack Power +588 (295 +175 +118)',
        'Scroll Enhancement None',
        "Grants [Murgoth's Suspicious Company] Skill",
      ],
      potentialLinesRaw: [
        'Potential : Legendary',
        '= Boss Damage +35%',
        '= STR +10%',
        '= Attack Power +10%',
      ],
      purpleSkillLines: [],
      stars: 21,
      starsConfidence: 0.98,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      jewelSockets: [],
      hasExpiryBanner: false,
    });
    assert.equal(weapon.slot.value, 'weapon');
    assert.equal(weapon.stars.value, 21);
    assert.deepEqual(weapon.equipSkills, []);

    const secondary = parseTooltipFromLines({
      titleLines: ['rr] MN amhat Pawar Incraaca', "Princess No's Keir"],
      slotHintLines: ['Sub Weapon', 'Keir'],
      bodyLines: [
        'Required Job Erel Light',
        'Required Level Lv. 140',
        'STR +14',
        'DEX +14',
        'Attack Power +9',
        "Star Force, Scroll, Bonus Stats Can't Enhance",
        'Check the enhancement details by using the',
        'Interact/Harvest key.',
      ],
      potentialLinesRaw: [
        'Potential : Legendary',
        '= Attack Power +12%',
        '= Boss Damage +40%',
        '= 5% chance to ignore 40% damage when attacked.',
        '® Bonus Potential : None',
      ],
      purpleSkillLines: [],
      stars: 15,
      starsConfidence: 0.8,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      jewelSockets: [],
      hasExpiryBanner: false,
    });
    assert.equal(secondary.name.value, "Princess No's Keir");
    assert.equal(secondary.slot.value, 'secondary');
    assert.equal(secondary.stars.value, 0);
    assert.equal(secondary.itemLevel.value, 140);
    assert.equal(secondary.potentialTier.value, 'legendary');
    assert.deepEqual(
      secondary.potentialLines.map((p) => `${p.value.statKind}:${p.value.value}`),
      ['attPct:12', 'bossDmgPct:40'],
    );
    assert.deepEqual(secondary.equipSkills, []);

    const noisySecondary = parseTooltipFromLines({
      titleLines: ['Princess Nos Kelr'],
      slotHintLines: [],
      bodyLines: ["Star Force, Scroll, Bonus Stats Can't Enhance"],
      potentialLinesRaw: [],
      purpleSkillLines: [],
      stars: 0,
      starsConfidence: 0.9,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.96,
      jewelSockets: [
        { index: 0, color: 'blue', confidence: 0.9 },
        { index: 1, color: 'blue', confidence: 0.9 },
        { index: 2, color: 'prismatic', confidence: 0.9 },
      ],
      hasExpiryBanner: false,
    });
    assert.equal(noisySecondary.slot.value, 'secondary');
    assert.deepEqual(noisySecondary.jewelSockets, []);

    // Synthetic 21-star header surrounded by orange text below + noisy gold/blue blobs above
    const starFrame: RgbaFrame = {
      width: 340,
      height: 90,
      data: new Uint8ClampedArray(340 * 90 * 4),
    };
    fillRect(starFrame, { x: 0, y: 0, width: 340, height: 90 }, [44, 52, 66]);
    for (let i = 0; i < 15; i++) {
      const gap = i >= 10 ? 8 : i >= 5 ? 4 : 0;
      fillRect(
        starFrame,
        { x: 65 + i * 11 + gap, y: 26, width: 6, height: 6 },
        [235, 202, 8],
      );
    }
    for (let i = 0; i < 6; i++) {
      const gap = i >= 5 ? 4 : 0;
      fillRect(
        starFrame,
        { x: 65 + i * 11 + gap, y: 44, width: 6, height: 6 },
        [235, 202, 8],
      );
    }
    // Noisy orange subtitle pixels below + oversized gold & blue inventory icon blobs above
    fillRect(starFrame, { x: 110, y: 66, width: 14, height: 5 }, [250, 136, 25]);
    fillRect(starFrame, { x: 180, y: 3, width: 20, height: 15 }, [235, 200, 12]);
    fillRect(starFrame, { x: 95, y: 5, width: 5, height: 5 }, [60, 185, 235]);
    fillRect(starFrame, { x: 135, y: 5, width: 5, height: 5 }, [60, 185, 235]);

    const res = countHeaderStars(
      starFrame,
      { x: 10, y: 2, width: 320, height: 78 },
      1.0,
    );
    assert.equal(res.stars, 21);
    assert.equal(res.rows, 2);
  });

  it("strips sockets/skills off Inspector's Mapae & non-Libae gear and parses UTC Hologram expiry", () => {
    const mapae = parseTooltipFromLines({
      titleLines: ["Inspector's Mapae"],
      slotHintLines: ['Accessory', 'Badge'],
      bodyLines: [
        'Required Job Shared',
        'Required Level Lv. 160',
        'Jewel Stats',
        '[Hologram] Damage Enhancement Skill Lv. +2',
      ],
      potentialLinesRaw: [],
      purpleSkillLines: ['[Hologram] Damage Enhancement Skill Lv. +2'],
      stars: 0,
      starsConfidence: 0.96,
      potentialTier: 'none',
      potentialTierConfidence: 0.96,
      jewelSockets: [
        { index: 0, color: 'red', confidence: 0.9 },
        { index: 1, color: 'green', confidence: 0.9 },
        { index: 2, color: 'blue', confidence: 0.9 },
      ],
      hasExpiryBanner: false,
    });
    assert.equal(mapae.slot.value, 'badge');
    assert.deepEqual(mapae.jewelSockets, []);
    assert.deepEqual(mapae.equipSkills, []);

    const tc = parseTooltipFromLines({
      titleLines: ['[Hologram] Total Control', 'Duration: 12/14/2026 23:59 UTC'],
      bodyLines: ['Required Level Lv. 200', 'Rank: 5'],
      potentialLinesRaw: [],
      purpleSkillLines: [],
      stars: 0,
      starsConfidence: 0.9,
      potentialTier: 'unique',
      potentialTierConfidence: 0.95,
      jewelSockets: [],
      hasExpiryBanner: false,
    });
    assert.equal(tc.isTemporary.value, true);
    assert.equal(tc.expiresAtIso, '2026-12-14T23:59:00Z');

    const libaeWeapon = parseTooltipFromLines({
      titleLines: ["Libae's Supercharged Gram", "Duration: 3/10/2027 00:00 UTC (Can't Extend)"],
      slotHintLines: ['Weapon', 'Gram'],
      bodyLines: ['Required Level Lv. 160'],
      potentialLinesRaw: [],
      purpleSkillLines: [],
      stars: 21,
      starsConfidence: 0.98,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      jewelSockets: [],
      hasExpiryBanner: true,
    });
    assert.equal(libaeWeapon.isTemporary.value, false);
    assert.equal(libaeWeapon.expiresAtIso, undefined);

    assert.equal(parseUtcExpiryIso('Duration: 12/14/2026 23:59 UTC'), '2026-12-14T23:59:00Z');
    assert.equal(parseUtcExpiryIso('3/10/2027 00:00 UTC'), '2027-03-10T00:00:00Z');
    assert.equal(parseUtcExpiryIso('Available until 2026-12-20'), '2026-12-20T23:59:00Z');
    assert.equal(parseUtcExpiryIso('Duration: 2026-02-30'), undefined);
    assert.equal(parseUtcExpiryIso('Invalid date'), undefined);
    assert.equal(parseUtcExpiryIso(''), undefined);
  });

  it('parses Heroic Awake Ring (= [tem Drop Rate +20%) and rejects left-aligned EQUIPMENT INVENTORY yellow title pixels', () => {
    const awakeRing = parseTooltipFromLines({
      titleLines: ['( Equipment | Pet', 'Heroic Awake Ring (Lv. 4)', 'Heroic: Untradable'],
      slotHintLines: ['Accessory', 'Ring'],
      bodyLines: [
        'Required Job Shared',
        'Required LevelLv. 120',
        'STR +40',
        'DEX +40',
        'INT +40',
        '(i LUK +40',
        'MaxHP +4000',
        'Attack Power +25',
        "Star Force, Scroll, Bonus Stats Can't Enhance",
      ],
      potentialLinesRaw: [
        '0 Potential : Legendary',
        '= [tem Drop Rate +20%',
        '= STR: +12%',
        '= STR: +9%',
        '® Bonus Potential : None',
      ],
      purpleSkillLines: [],
      stars: 13,
      starsConfidence: 0.85,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      jewelSockets: [{ index: 0, color: 'blue', confidence: 0.9 }],
      hasExpiryBanner: false,
    });
    assert.equal(awakeRing.name.value, 'Heroic Awake Ring (Lv. 4)');
    assert.equal(awakeRing.slot.value, 'ring');
    assert.equal(awakeRing.stars.value, 0);
    assert.equal(awakeRing.itemLevel.value, 120);
    assert.equal(awakeRing.potentialTier.value, 'legendary');
    assert.deepEqual(
      awakeRing.potentialLines.map((p) => `${p.value.statKind}:${p.value.value}`),
      ['dropPct:20', 'strPct:12', 'strPct:9'],
    );
    assert.equal(awakeRing.isTemporary.value, false);
    assert.deepEqual(awakeRing.jewelSockets, []);
    assert.deepEqual(awakeRing.equipSkills, []);

    const leftTextFrame: RgbaFrame = {
      width: 220,
      height: 50,
      data: new Uint8ClampedArray(220 * 50 * 4),
    };
    fillRect(leftTextFrame, { x: 0, y: 0, width: 220, height: 50 }, [44, 52, 66]);
    for (let i = 0; i < 8; i++) {
      fillRect(
        leftTextFrame,
        { x: 25 + i * 7, y: 12, width: 4, height: 4 },
        [235, 202, 8],
      );
    }
    const leftRes = countHeaderStars(
      leftTextFrame,
      { x: 18, y: 6, width: 174, height: 30 },
      0.55,
    );
    assert.equal(leftRes.stars, 0);
  });

  it('repairs Emblem +3% to +9% via MapleStory tier rules and bullet colors', () => {
    const withBullets = parseTooltipFromLines({
      titleLines: ['Gold Knight Emblem', 'Heroic: Untradable', 'Interactive: Untradahle'],
      slotHintLines: ['Emblem / Power Source', 'Emblem'],
      bodyLines: [
        'Required Joh Warrior',
        'Required Level Lv. 100',
        'STR +10',
        'Attack Power +2',
        "Star Force, Scroll, Bonus Stats Can't Enhance",
      ],
      potentialLinesRaw: [
        'Potential : Legendary',
        '= Magic ATT +12%',
        '= Attack Power +3%',
        '= Attack Power +3%',
        '® Bonus Potential : None',
      ],
      purpleSkillLines: [],
      stars: 0,
      starsConfidence: 0.95,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      potentialLineTiers: ['legendary', 'unique', 'unique'],
      jewelSockets: [],
      hasExpiryBanner: false,
    });
    assert.equal(withBullets.name.value, 'Gold Knight Emblem');
    assert.equal(withBullets.slot.value, 'emblem');
    assert.equal(withBullets.itemLevel.value, 100);
    assert.deepEqual(
      withBullets.potentialLines.map((p) => `${p.value.statKind}:${p.value.value}`),
      ['mattPct:12', 'attPct:9', 'attPct:9'],
    );
    assert.equal(withBullets.potentialLines[1]!.value.label, 'Attack Power +9%');
    assert.equal(withBullets.potentialLines[2]!.value.label, 'Attack Power +9%');
    assert.ok(withBullets.overallConfidence < 0.95);
    assert.ok(withBullets.overallConfidence >= 0.75);

    // Without bullet colors, visual similarity (3 <-> 9 cost 0.15 vs 12 cost 0.80) still picks 9%
    const withoutBullets = parseTooltipFromLines({
      titleLines: ['Gold Knight Emblem'],
      slotHintLines: ['Emblem'],
      bodyLines: ['Required Level Lv. 100'],
      potentialLinesRaw: [
        'Potential : Legendary',
        '= Magic ATT +12%',
        '= Attack Power +3%',
        '= Attack Power +3%',
        '® Bonus Potential : None',
      ],
      purpleSkillLines: [],
      stars: 0,
      starsConfidence: 0.95,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      jewelSockets: [],
      hasExpiryBanner: false,
    });
    assert.deepEqual(
      withoutBullets.potentialLines.map((p) => `${p.value.statKind}:${p.value.value}`),
      ['mattPct:12', 'attPct:9', 'attPct:9'],
    );
  });

  it('cuts off Bonus Potential/Soul lines cleanly, repairs Lv.200 Weapon lines using bullets, and flags ambiguous impossible lines RED', () => {
    const cleanSoul = parsePotentialLines(
      [
        'BO Faental | ng=ndsy',
        '= Boss Damage +35%',
        '= STR +10%',
        '= Attack Power +3%',
        '® Bon.s Potential : None',
        'Soul Magnificent Murgoth Soul',
        'Attack Power +3%',
      ],
      200,
      {
        potentialTier: 'legendary',
        itemLevelReliable: true,
        lineTiers: ['legendary', 'unique', 'unique'],
      },
    );
    assert.deepEqual(
      cleanSoul.map((p) => `${p.value.statKind}:${p.value.value}`),
      ['bossDmgPct:35', 'strPct:10', 'attPct:10'],
    );

    const primeWeapon = parsePotentialLines(
      [
        'Potential : Legendary',
        '= Boss Damage +35%',
        '= Attack Power +3%',
        '= STR +10%',
      ],
      200,
      {
        potentialTier: 'legendary',
        itemLevelReliable: true,
        lineTiers: ['legendary', 'legendary', 'unique'],
      },
    );
    assert.deepEqual(
      primeWeapon.map((p) => `${p.value.statKind}:${p.value.value}`),
      ['bossDmgPct:35', 'attPct:13', 'strPct:10'],
    );

    const ambiguousTooltip = parseTooltipFromLines({
      titleLines: ["Libae's Supercharged Gram"],
      slotHintLines: ['Weapon', 'Gram'],
      bodyLines: ['Required Level Lv. 200'],
      potentialLinesRaw: [
        'Potential : Legendary',
        '= Boss Damage +35%',
        '= STR +50%',
        '= Attack Power +10%',
      ],
      purpleSkillLines: [],
      stars: 21,
      starsConfidence: 0.98,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      jewelSockets: [],
      hasExpiryBanner: false,
    });
    assert.equal(ambiguousTooltip.potentialLines[1]!.confidence, 0.55);
    assert.ok(ambiguousTooltip.overallConfidence <= 0.68);
  });

  it('detects per-line potential bullet tiers (L/U/U) via detectPotentialLineTiers', () => {
    const potFrame: RgbaFrame = {
      width: 240,
      height: 110,
      data: new Uint8ClampedArray(240 * 110 * 4),
    };
    fillRect(potFrame, { x: 0, y: 0, width: 240, height: 110 }, [44, 52, 66]);
    // Header L badge (tall lime-green block)
    fillRect(potFrame, { x: 6, y: 8, width: 12, height: 12 }, [175, 240, 10]);
    // Line 1 Legendary green bullet
    fillRect(potFrame, { x: 10, y: 32, width: 5, height: 5 }, [165, 235, 20]);
    // Line 2 Unique gold bullet
    fillRect(potFrame, { x: 10, y: 50, width: 5, height: 5 }, [245, 195, 25]);
    // Line 3 Unique gold bullet
    fillRect(potFrame, { x: 10, y: 68, width: 5, height: 5 }, [245, 195, 25]);
    // Bonus Potential gray square below wide gap
    fillRect(potFrame, { x: 6, y: 92, width: 10, height: 10 }, [120, 128, 138]);

    const tiers = detectPotentialLineTiers(potFrame, {
      x: 2,
      y: 2,
      width: 230,
      height: 104,
    });
    assert.deepEqual(tiers, ['legendary', 'unique', 'unique']);
  });

  it('parses Greed Pendant cleanly, rejects Prswwar Incraaca noise, extracts base -Req Level (75-15), and emits canonical potential labels', () => {
    const greed = parseTooltipFromLines({
      titleLines: [
        'rr] MN amhat Prswwar Incraaca',
        'Greed Pendant',
        'the same world. (Untradable after transfer)',
      ],
      slotHintLines: ['Accessory', 'Pendant'],
      bodyLines: [
        'Required Joh Shared',
        'Required Level Lv. 60 (75-15)',
        'STR +3',
        'DEX +3',
        'INT +11 (3 +8)',
        'LUK +11 (3 +8)',
        'All Stats +4% (0% +4%)',
        "Star Force, Scroll, Bonus Stats Can't Enhance",
      ],
      potentialLinesRaw: [
        'Potential : Legendary',
        '= [tem Drop Rate +20%',
        '= Mesos Obtained +20%',
        '= Max HP +9%',
        '® Bonus Potential : None',
        "Can't Equip Duplicates",
      ],
      purpleSkillLines: [],
      stars: 0,
      starsConfidence: 0.95,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      potentialLineTiers: ['legendary', 'legendary', 'unique'],
      jewelSockets: [],
      hasExpiryBanner: false,
    });
    assert.equal(greed.name.value, 'Greed Pendant');
    assert.equal(greed.slot.value, 'pendant');
    assert.equal(greed.itemLevel.value, 75);
    assert.equal(greed.stars.value, 0);
    assert.deepEqual(
      greed.potentialLines.map((p) => `${p.value.statKind}:${p.value.value}`),
      ['dropPct:20', 'mesoPct:20', 'hpPct:9'],
    );
    assert.deepEqual(
      greed.potentialLines.map((p) => p.value.label),
      ['Item Drop Rate +20%', 'Mesos Obtained +20%', 'Max HP +9%'],
    );
  });

  it('repairs Ring STR: +3% to STR +9%, normalizes 23:53->23:59 UTC expiry, and autocorrects equipment names', () => {
    const ring = parseTooltipFromLines({
      titleLines: ['Herole Awake Ring (Lv. d)'],
      slotHintLines: ['Accessory', 'Ring'],
      bodyLines: [
        'Required Level Lv. 120',
        "Star Force, Scroll, Bonus Stats Can't Enhance",
      ],
      potentialLinesRaw: [
        'Potential : Legendary',
        '= [tem Drop Rate +20%',
        '= STR: +12%',
        '= STR: +3%',
        '® Bonus Potential : None',
      ],
      purpleSkillLines: [],
      stars: 0,
      starsConfidence: 0.95,
      potentialTier: 'legendary',
      potentialTierConfidence: 0.98,
      potentialLineTiers: ['legendary', 'legendary', 'unique'],
      jewelSockets: [],
      hasExpiryBanner: false,
    });
    assert.equal(ring.name.value, 'Heroic Awake Ring (Lv. 4)');
    assert.equal(ring.slot.value, 'ring');
    assert.equal(ring.canStarForce, false);
    assert.equal(ring.canFlame, false);
    assert.equal(ring.canPotential, undefined);
    assert.deepEqual(
      ring.potentialLines.map((p) => `${p.value.statKind}:${p.value.value}`),
      ['dropPct:20', 'strPct:12', 'strPct:9'],
    );
    assert.deepEqual(
      ring.potentialLines.map((p) => p.value.label),
      ['Item Drop Rate +20%', 'STR +12%', 'STR +9%'],
    );

    assert.equal(
      parseUtcExpiryIso('Duration: 12/14/2026 23:53 UTC'),
      '2026-12-14T23:59:00Z',
    );
    assert.equal(
      parseUtcExpiryIso('2026-12-14 23:58 UTC'),
      '2026-12-14T23:59:00Z',
    );
    assert.equal(
      parseUtcExpiryIso('12/14/2026 14:23 UTC'),
      '2026-12-14T14:23:00Z',
    );

    const holo = parseTooltipFromLines({
      titleLines: ['[Ho1ogram] Total Control', 'Duration: 12/14/2026 23:53 UTC'],
      bodyLines: ['Required Level Lv. 200', 'Rank: 5'],
      potentialLinesRaw: [],
      purpleSkillLines: [],
      stars: 0,
      starsConfidence: 0.9,
      potentialTier: 'unique',
      potentialTierConfidence: 0.95,
      jewelSockets: [],
      hasExpiryBanner: false,
    });
    assert.equal(holo.name.value, '[Hologram] Total Control');
    assert.equal(holo.expiresAtIso, '2026-12-14T23:59:00Z');
    assert.equal(holo.expiryText, 'Duration: 12/14/2026 23:59 UTC');

    assert.equal(
      normalizeEquipmentName('Herole Awake Ring (Lv. d)'),
      'Heroic Awake Ring (Lv. 4)',
    );
    assert.equal(
      normalizeEquipmentName("Libas's Supercharged Hat (Warrtor)"),
      "Libae's Supercharged Hat (Warrior)",
    );
    assert.equal(normalizeEquipmentName('Princess Nos Kelr'), "Princess No's Keir");
    assert.equal(normalizeEquipmentName('Gold Knight Emhlem'), 'Gold Knight Emblem');
    assert.equal(normalizeEquipmentName('Greed Pendam'), 'Greed Pendant');
  });
});


