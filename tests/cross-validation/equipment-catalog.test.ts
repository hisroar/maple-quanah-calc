import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EQUIPMENT_CATALOG,
  buildCatalogBaseStats,
  findMatchingCatalogItem,
  getClassProfile,
  getEquipmentCatalogForSlot,
  resolveCatalogWeaponDefaults,
} from '@maple-opt/rate-data';
import {
  DEFAULT_QUANAH_FARM_RATES,
  EREL_QUANAH_PRESET,
  enumerateUpgradeCandidates,
} from '@maple-opt/optimizer';

test('All Libae Supercharged catalog and preset items are Lv. 160 and Quanah-only', () => {
  const libaeItems = EQUIPMENT_CATALOG.filter((item) => item.isLibae);
  assert.equal(libaeItems.length, 8, 'Expected 8 Libae slots (weapon + 7 armor)');

  for (const item of libaeItems) {
    assert.equal(item.itemLevel, 160, `${item.name} must be Lv. 160`);
    assert.equal(item.quanahOnly, true, `${item.name} must be Quanah-only`);
    assert.equal(item.maxStars, 30);
    assert.equal(item.spareCategory, 'libae');
  }

  // Heroic mode must exclude Quanah-only items
  const heroicHats = getEquipmentCatalogForSlot('hat', 'heroic');
  assert.equal(heroicHats.some((h) => h.isLibae), false);
  const quanahHats = getEquipmentCatalogForSlot('hat', 'quanah');
  assert.equal(quanahHats.some((h) => h.isLibae), true);

  // EREL_QUANAH_PRESET Libae pieces must all be Lv. 160
  const presetLibae = EREL_QUANAH_PRESET.equipped.filter((e) => e.isLibae);
  assert.ok(presetLibae.length >= 7);
  for (const item of presetLibae) {
    assert.equal(item.itemLevel, 160, `Preset ${item.name} must be Lv. 160`);
  }
});

test('Equipment catalog contains all requested gear across slots with accurate stats', () => {
  const byId = new Map(EQUIPMENT_CATALOG.map((item) => [item.id, item]));

  // Verify newly added / user-requested items
  assert.equal(byId.get('pendant-superior-gollux')?.itemLevel, 150);
  assert.equal(byId.get('belt-superior-gollux')?.itemLevel, 150);
  assert.equal(byId.get('belt-dreamy')?.itemLevel, 200);
  assert.equal(byId.get('pocket-spellbook-red')?.fixedBaseStat?.STR, 20);
  assert.equal(byId.get('pocket-spellbook-blue')?.fixedBaseStat?.INT, 20);
  assert.equal(byId.get('pocket-spellbook-green')?.fixedBaseStat?.DEX, 20);
  assert.equal(byId.get('pocket-spellbook-yellow')?.fixedBaseStat?.LUK, 20);
  assert.equal(byId.get('secondary-astra-3')?.itemLevel, 200);
  assert.equal(byId.get('secondary-astra-3')?.canStarForce, true);
  assert.equal(byId.get('heart-fairy')?.itemLevel, 100);
  assert.equal(byId.get('heart-fairy')?.maxStars, 8);
  assert.equal(byId.get('heart-plasma')?.itemLevel, 130);
  assert.equal(byId.get('heart-plasma')?.maxStars, 20);
  assert.equal(byId.get('heart-total-control')?.itemLevel, 200);
  assert.equal(byId.get('badge-mapae')?.quanahOnly, true);

  // Alias & class-aware defaults
  assert.equal(findMatchingCatalogItem('Eternal Terror', 'ring')?.id, 'ring-endless-terror');
  assert.equal(
    findMatchingCatalogItem("Libae's Supercharged Gram", 'weapon')?.id,
    'weapon-libae',
  );
  assert.equal(findMatchingCatalogItem('[Hologram] Berserked', 'face')?.id, 'face-berserked');

  const erel = getClassProfile('erel_light');
  const libaeWep = byId.get('weapon-libae')!;
  const resolved = resolveCatalogWeaponDefaults(libaeWep, erel);
  assert.equal(resolved.name, "Libae's Supercharged Gram");
  assert.equal(resolved.baseAttack, 295);
  assert.deepEqual(buildCatalogBaseStats(libaeWep, erel), { STR: 100, DEX: 100 });
});

test('Mobbing 4th ring (Oz Ring swap) is skipped in Bossing mode and included in Mobbing mode', () => {
  const mobRing = {
    id: 'test-mob-ring-4',
    name: "Kanna's Treasure",
    slot: 'ring' as const,
    itemLevel: 140,
    stars: 17,
    maxStars: 25,
    baseStat: { STR: 5, DEX: 5, INT: 5, LUK: 5 },
    sfStat: { STR: 58, DEX: 58 },
    flameStat: {},
    baseAttack: 1,
    sfAttack: 17,
    flameAttack: 0,
    isFlameAdvantaged: false,
    potentialTier: 'epic' as const,
    potentialLines: [{ statKind: 'strPct' as const, value: 6, label: 'STR +6%' }],
    ownedSpares: 3,
    gearRole: 'mobbing' as const,
    spareCategory: 'default' as const,
  };

  const stateWithMobRing = {
    ...EREL_QUANAH_PRESET,
    equipped: [...EREL_QUANAH_PRESET.equipped, mobRing],
  };

  const bossReport = enumerateUpgradeCandidates(stateWithMobRing, {
    serverMode: 'quanah',
    optimizationMode: 'in_quanah',
    combatContext: { isBoss: true, enemyPdrPct: 300 },
    farmRates: DEFAULT_QUANAH_FARM_RATES,
    mcTrials: 100,
  });

  assert.equal(
    bossReport.candidates.some((c) => c.itemId === mobRing.id),
    false,
    'Mobbing 4th ring should not generate Bossing upgrade candidates',
  );
  assert.equal(
    bossReport.blockedNotices.some(
      (n) => n.itemId === mobRing.id && n.category === 'mobbing_oz_swap',
    ),
    true,
  );

  const mobReport = enumerateUpgradeCandidates(stateWithMobRing, {
    serverMode: 'quanah',
    optimizationMode: 'in_quanah',
    combatContext: { isBoss: false, enemyPdrPct: 0 },
    farmRates: DEFAULT_QUANAH_FARM_RATES,
    mcTrials: 100,
  });

  assert.equal(
    mobReport.candidates.some((c) => c.itemId === mobRing.id),
    true,
    'Mobbing 4th ring should generate upgrade candidates in Mobbing mode',
  );
});

test('lockPotential keeps Drop/Meso potential lines untouched while still optimizing Star Force & Flames', () => {
  const hybridEarring = {
    id: 'test-hybrid-estella',
    name: 'Estella Earrings',
    slot: 'earring' as const,
    itemLevel: 160,
    stars: 17,
    maxStars: 22,
    baseStat: { STR: 7, DEX: 7, INT: 7, LUK: 7 },
    sfStat: { STR: 66, DEX: 66, INT: 66, LUK: 66 },
    flameStat: {},
    flameAllStatPct: 5,
    baseAttack: 2,
    sfAttack: 21,
    flameAttack: 0,
    isFlameAdvantaged: true,
    potentialTier: 'legendary' as const,
    potentialLines: [
      { statKind: 'dropPct' as const, value: 20, label: 'Item Drop Rate +20%' },
      { statKind: 'mesoPct' as const, value: 20, label: 'Mesos Obtained +20%' },
      { statKind: 'hpPct' as const, value: 13, label: 'Max HP +13%' },
    ],
    ownedSpares: 2,
    lockPotential: true,
    spareCategory: 'dawn' as const,
  };

  const report = enumerateUpgradeCandidates(
    {
      ...EREL_QUANAH_PRESET,
      equipped: [...EREL_QUANAH_PRESET.equipped, hybridEarring],
    },
    {
      serverMode: 'quanah',
      optimizationMode: 'in_quanah',
      combatContext: { isBoss: true, enemyPdrPct: 300 },
      farmRates: DEFAULT_QUANAH_FARM_RATES,
      mcTrials: 100,
    },
  );

  const earringCands = report.candidates.filter((c) => c.itemId === hybridEarring.id);
  assert.equal(
    earringCands.some((c) => c.system === 'potential'),
    false,
    'Locked potential item must not receive Potential reroll candidates',
  );
  assert.equal(
    earringCands.some((c) => c.system === 'starforce'),
    true,
    'Locked potential item should still receive Star Force candidates',
  );
  assert.equal(
    earringCands.some((c) => c.system === 'flame'),
    true,
    'Locked potential item should still receive Flame candidates',
  );
});

test('bossing-only swap piece is included in Bossing mode and skipped in Mobbing mode', () => {
  const bossPendant = {
    id: 'test-boss-dom-pendant',
    name: 'Dominator Pendant',
    slot: 'pendant' as const,
    itemLevel: 140,
    stars: 17,
    maxStars: 22,
    baseStat: { STR: 20, DEX: 20, INT: 20, LUK: 20 },
    sfStat: { STR: 58, DEX: 58, INT: 58, LUK: 58 },
    flameStat: { STR: 20 },
    baseAttack: 3,
    sfAttack: 17,
    flameAttack: 0,
    isFlameAdvantaged: true,
    potentialTier: 'epic' as const,
    potentialLines: [{ statKind: 'strPct' as const, value: 6, label: 'STR +6%' }],
    ownedSpares: 2,
    gearRole: 'bossing' as const,
    spareCategory: 'default' as const,
  };

  const state = {
    ...EREL_QUANAH_PRESET,
    equipped: [...EREL_QUANAH_PRESET.equipped, bossPendant],
  };

  const bossReport = enumerateUpgradeCandidates(state, {
    serverMode: 'quanah',
    optimizationMode: 'in_quanah',
    combatContext: { isBoss: true, enemyPdrPct: 300 },
    farmRates: DEFAULT_QUANAH_FARM_RATES,
    mcTrials: 100,
  });
  assert.equal(
    bossReport.candidates.some((c) => c.itemId === bossPendant.id),
    true,
    'Bossing-only piece must be optimized in Bossing mode',
  );

  const mobReport = enumerateUpgradeCandidates(state, {
    serverMode: 'quanah',
    optimizationMode: 'in_quanah',
    combatContext: { isBoss: false, enemyPdrPct: 0 },
    farmRates: DEFAULT_QUANAH_FARM_RATES,
    mcTrials: 100,
  });
  assert.equal(
    mobReport.candidates.some((c) => c.itemId === bossPendant.id),
    false,
    'Bossing-only piece should be skipped in Mobbing mode',
  );
});
