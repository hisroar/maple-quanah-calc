import { useMemo, useState } from 'react';
import {
  STARFORCE_PRESET_LABELS,
  buildCatalogBaseStats,
  classifyEquipmentCapabilities,
  findMatchingCatalogItem,
  getClassProfile,
  getEquipmentCatalogForSlot,
  getPotentialLinePool,
  getStarForceStatDelta,
  resolveCatalogWeaponDefaults,
  type ClassProfile,
  type EquipSlot,
  type EquipmentCatalogItem,
  type PotentialOption,
  type PotentialTier,
  type StarForcePresetId,
  type StatType,
} from '@maple-opt/rate-data';
import type { StatEquivalences } from '@maple-opt/damage-core';
import {
  ANGELIC_BUSTER_HEROIC_PRESET,
  EREL_QUANAH_PRESET,
  type CharacterState,
  type EquipmentItem,
  type EquipmentRole,
  type PotentialLineEntry,
  type ReconciledCharacter,
  type SpareCategory,
} from '@maple-opt/optimizer';
import { exportCharacterJson, importCharacterJson } from '../state/storage.ts';

export interface GearGridViewProps {
  readonly charState: CharacterState;
  readonly reconciled: ReconciledCharacter;
  readonly onUpdateChar: (next: CharacterState) => void;
}

interface GridSlotDef {
  readonly key: string;
  readonly col: number;
  readonly row: number;
  readonly slot?: EquipSlot;
  readonly slotIndex?: number;
  readonly label: string;
  readonly isSpacer?: boolean;
}

/**
 * Authentic MapleStory 7-Column x 6-Row Equipment Inventory layout
 * matching the in-game Equipment UI (Cols 3-5 Rows 1-4 = Center Character Showcase).
 */
const MAPLE_EQUIP_SLOTS: readonly GridSlotDef[] = [
  // Col 1: Rings 1-4, Belt, Pocket
  { key: 'ring-0', col: 1, row: 1, slot: 'ring', slotIndex: 0, label: 'Ring 1' },
  { key: 'ring-1', col: 1, row: 2, slot: 'ring', slotIndex: 1, label: 'Ring 2' },
  { key: 'ring-2', col: 1, row: 3, slot: 'ring', slotIndex: 2, label: 'Ring 3' },
  { key: 'ring-3', col: 1, row: 4, slot: 'ring', slotIndex: 3, label: 'Ring 4 / Oz' },
  { key: 'belt-0', col: 1, row: 5, slot: 'belt', slotIndex: 0, label: 'Belt' },
  { key: 'pocket-0', col: 1, row: 6, slot: 'pocket', slotIndex: 0, label: 'Pocket' },

  // Col 2: Face, Eye, Earrings, Pendant 1, Pendant 2, Android spacer
  { key: 'face-0', col: 2, row: 1, slot: 'face', slotIndex: 0, label: 'Face' },
  { key: 'eye-0', col: 2, row: 2, slot: 'eye', slotIndex: 0, label: 'Eye' },
  { key: 'earring-0', col: 2, row: 3, slot: 'earring', slotIndex: 0, label: 'Earrings' },
  { key: 'pendant-0', col: 2, row: 4, slot: 'pendant', slotIndex: 0, label: 'Pendant 1' },
  { key: 'pendant-1', col: 2, row: 5, slot: 'pendant', slotIndex: 1, label: 'Pendant 2' },
  { key: 'spacer-android', col: 2, row: 6, label: 'Android', isSpacer: true },

  // Cols 3-5, Row 5: Weapon, Secondary, Emblem
  { key: 'weapon-0', col: 3, row: 5, slot: 'weapon', slotIndex: 0, label: 'Weapon' },
  { key: 'secondary-0', col: 4, row: 5, slot: 'secondary', slotIndex: 0, label: 'Secondary' },
  { key: 'emblem-0', col: 5, row: 5, slot: 'emblem', slotIndex: 0, label: 'Emblem' },

  // Col 6: Hat, Top, Bottom, Shoulder, Spacer, Title
  { key: 'hat-0', col: 6, row: 1, slot: 'hat', slotIndex: 0, label: 'Hat' },
  { key: 'top-0', col: 6, row: 2, slot: 'top', slotIndex: 0, label: 'Top' },
  { key: 'bottom-0', col: 6, row: 3, slot: 'bottom', slotIndex: 0, label: 'Bottom' },
  { key: 'shoulder-0', col: 6, row: 4, slot: 'shoulder', slotIndex: 0, label: 'Shoulder' },
  { key: 'spacer-totem', col: 6, row: 5, label: '—', isSpacer: true },
  { key: 'title-0', col: 6, row: 6, slot: 'title', slotIndex: 0, label: 'Title' },

  // Col 7: Cape, Gloves, Shoes, Badge, Heart, Medal
  { key: 'cape-0', col: 7, row: 1, slot: 'cape', slotIndex: 0, label: 'Cape' },
  { key: 'gloves-0', col: 7, row: 2, slot: 'gloves', slotIndex: 0, label: 'Gloves' },
  { key: 'shoes-0', col: 7, row: 3, slot: 'shoes', slotIndex: 0, label: 'Shoes' },
  { key: 'badge-0', col: 7, row: 4, slot: 'badge', slotIndex: 0, label: 'Badge' },
  { key: 'heart-0', col: 7, row: 5, slot: 'heart', slotIndex: 0, label: 'Heart' },
  { key: 'medal-0', col: 7, row: 6, slot: 'medal', slotIndex: 0, label: 'Medal' },
];

const SF_PRESETS: readonly StarForcePresetId[] = [
  'auto',
  'no_safeguard',
  'safeguard_15_17',
  'safe_step_m3_m4',
  'full_safeguard_m4',
];

const SPARE_CATEGORIES: readonly SpareCategory[] = [
  'libae',
  'mapae',
  'eternal',
  'pitched',
  'arcane',
  'dawn',
  'gollux',
  'cra',
  'default',
];

function numVal(raw: string, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function tierLetter(tier: PotentialTier | 'none'): string {
  switch (tier) {
    case 'legendary':
      return 'L';
    case 'unique':
      return 'U';
    case 'epic':
      return 'E';
    case 'rare':
      return 'R';
    default:
      return '·';
  }
}

function resolveItemIconUrl(item: EquipmentItem): string | undefined {
  const match = findMatchingCatalogItem(item.name, item.slot);
  if (!match) return undefined;
  return `${import.meta.env.BASE_URL}icons/${match.id}.png`;
}

function computeSfStatsForItem(
  itemLevel: number,
  stars: number,
  slot: EquipSlot,
  baseWeaponAttack: number,
  profile: ClassProfile,
): { readonly sfStat: Partial<Record<StatType, number>>; readonly sfAttack: number } {
  const clamped = Math.max(0, Math.min(30, stars));
  if (clamped === 0) {
    return { sfStat: {}, sfAttack: 0 };
  }
  const sfDelta = getStarForceStatDelta(
    itemLevel,
    0,
    clamped,
    slot,
    baseWeaponAttack,
  );
  const sfStat: Partial<Record<StatType, number>> = {};
  for (const ps of profile.primaryStats) {
    if (ps !== 'HP') sfStat[ps] = sfDelta.stat;
  }
  for (const ss of profile.secondaryStats) {
    if (ss !== 'HP') sfStat[ss] = sfDelta.stat;
  }
  if (sfDelta.hp > 0) sfStat.HP = sfDelta.hp;
  return { sfStat, sfAttack: sfDelta.attack };
}

function buildPatchFromCatalog(
  entry: EquipmentCatalogItem,
  profile: ClassProfile,
  existing?: EquipmentItem,
): Partial<EquipmentItem> {
  const weaponDefaults = resolveCatalogWeaponDefaults(entry, profile);
  const baseStat = buildCatalogBaseStats(entry, profile);
  const effectiveStars = entry.canStarForce
    ? Math.min(existing?.stars ?? 0, entry.maxStars)
    : 0;
  const baseWeaponAttack =
    entry.slot === 'weapon' ? weaponDefaults.baseAttack : undefined;
  const sf = computeSfStatsForItem(
    entry.itemLevel,
    effectiveStars,
    entry.slot,
    baseWeaponAttack ?? weaponDefaults.baseAttack,
    profile,
  );

  const keepPotential = entry.canPotential || entry.isMapaeBadge;
  const nextPotentialTier: PotentialTier | 'none' = keepPotential
    ? existing && existing.potentialTier !== 'none'
      ? existing.potentialTier
      : 'legendary'
    : 'none';

  return {
    name: weaponDefaults.name,
    itemLevel: entry.itemLevel,
    stars: effectiveStars,
    maxStars: entry.maxStars,
    baseStat,
    sfStat: sf.sfStat,
    baseAttack: weaponDefaults.baseAttack,
    sfAttack: sf.sfAttack,
    baseWeaponAttack,
    canStarForce: entry.canStarForce,
    canPotential: entry.canPotential,
    canFlame: entry.canFlame,
    isFlameAdvantaged: entry.isFlameAdvantaged,
    isLibae: Boolean(entry.isLibae),
    isMapaeBadge: Boolean(entry.isMapaeBadge),
    isSpecialSkillRing: Boolean(entry.isSpecialSkillRing),
    isHologram: false,
    spareCategory: entry.spareCategory,
    gearRole: entry.defaultRole ?? (existing?.gearRole === 'mobbing' && !entry.isSpecialSkillRing ? 'mobbing' : 'damage'),
    flameStat: entry.canFlame ? (existing?.flameStat ?? {}) : {},
    flameAttack: entry.canFlame ? (existing?.flameAttack ?? 0) : 0,
    flameAllStatPct: entry.canFlame ? existing?.flameAllStatPct : 0,
    flameBossDmgPct: entry.canFlame && entry.slot === 'weapon' ? existing?.flameBossDmgPct : 0,
    flameDmgPct: entry.canFlame && entry.slot === 'weapon' ? existing?.flameDmgPct : 0,
    potentialTier: nextPotentialTier,
    potentialLines: keepPotential ? (existing?.potentialLines ?? []) : [],
  };
}

function computeExactFlameScore(
  item: EquipmentItem,
  primaryStat: StatType,
  secondaryStats: readonly StatType[],
  eq: StatEquivalences,
): number {
  const secRatio = Math.max(0.01, eq.secondaryStatInScaledPrimaryStat);
  const attRatio = Math.max(1, eq.attackInScaledPrimaryStat);
  const allStatRatio = Math.max(1, eq.pctAllStatInScaledPrimaryStat);
  const bossRatio = Math.max(1, eq.pctBossOrDamageInScaledPrimaryStat);

  let score = item.flameStat[primaryStat] ?? 0;
  for (const s of secondaryStats) {
    score += (item.flameStat[s] ?? 0) * secRatio;
  }
  score += item.flameAttack * attRatio;
  score += (item.flameAllStatPct ?? 0) * allStatRatio;
  score += ((item.flameBossDmgPct ?? 0) + (item.flameDmgPct ?? 0)) * bossRatio;
  return score;
}

function summarizePotentialCompact(
  item: EquipmentItem,
  primaryStat: StatType,
): string {
  if (item.potentialTier === 'none' || item.potentialLines.length === 0) return '';
  let mainPct = 0;
  let allPct = 0;
  let attPct = 0;
  let bossPct = 0;
  let iedCount = 0;
  let critDmg = 0;
  let cdr = 0;
  let dropPct = 0;
  let mesoPct = 0;

  for (const l of item.potentialLines) {
    if (
      (primaryStat === 'STR' && l.statKind === 'strPct') ||
      (primaryStat === 'DEX' && l.statKind === 'dexPct') ||
      (primaryStat === 'INT' && l.statKind === 'intPct') ||
      (primaryStat === 'LUK' && l.statKind === 'lukPct') ||
      (primaryStat === 'HP' && l.statKind === 'hpPct')
    ) {
      mainPct += l.value;
    } else if (l.statKind === 'allStatPct') {
      allPct += l.value;
    } else if (l.statKind === 'attPct' || l.statKind === 'mattPct') {
      attPct += l.value;
    } else if (l.statKind === 'bossDmgPct') {
      bossPct += l.value;
    } else if (l.statKind === 'iedPct') {
      iedCount += 1;
    } else if (l.statKind === 'critDmgPct') {
      critDmg += l.value;
    } else if (l.statKind === 'cdrSec') {
      cdr += l.value;
    } else if (l.statKind === 'dropPct') {
      dropPct += l.value;
    } else if (l.statKind === 'mesoPct') {
      mesoPct += l.value;
    }
  }

  const parts: string[] = [];
  if (attPct > 0) parts.push(`${attPct}%A`);
  if (bossPct > 0) parts.push(`${bossPct}%B`);
  if (iedCount > 0) parts.push(`${iedCount}L IED`);
  if (critDmg > 0) parts.push(`${critDmg}%CD`);
  if (cdr > 0) parts.push(`-${cdr}s`);
  if (mainPct + allPct > 0) parts.push(`${mainPct + allPct}%`);
  if (dropPct > 0) parts.push(`${dropPct}%Dr`);
  if (mesoPct > 0) parts.push(`${mesoPct}%Ms`);

  return parts.join(' ');
}

function renderStarGroups(stars: number, maxStars: number) {
  const cap = Math.max(stars, Math.min(30, maxStars));
  const groups: string[] = [];
  for (let i = 0; i < cap; i += 5) {
    let chunk = '';
    for (let j = i; j < Math.min(i + 5, cap); j++) {
      chunk += j < stars ? '★' : '☆';
    }
    groups.push(chunk);
  }
  const firstRow = groups.slice(0, 3).join('  ');
  const secondRow = groups.slice(3).join('  ');
  return (
    <div className="ms-tooltip-stars">
      <div>{firstRow}</div>
      {secondRow && <div>{secondRow}</div>}
    </div>
  );
}

function buildValidPotentialOptions(
  slot: EquipSlot,
  tier: PotentialTier | 'none',
  itemLevel: number,
  isSoulRingOrForceShield: boolean,
): readonly PotentialOption[] {
  if (tier === 'none') return [];
  const opts = { soulRingOrForceShield: isSoulRingOrForceShield };
  const prime = getPotentialLinePool(slot, tier, itemLevel, opts);
  const subTierMap: Record<PotentialTier, PotentialTier | null> = {
    legendary: 'unique',
    unique: 'epic',
    epic: 'rare',
    rare: null,
  };
  const subTier = subTierMap[tier];
  const sub = subTier ? getPotentialLinePool(slot, subTier, itemLevel, opts) : [];

  const seen = new Set<string>();
  const combined: PotentialOption[] = [];
  for (const o of [...prime, ...sub]) {
    const key = `${o.statKind}:${o.value}`;
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(o);
    }
  }
  return combined;
}

export function GearGridView({
  charState,
  reconciled,
  onUpdateChar,
}: GearGridViewProps) {
  const [selectedId, setSelectedId] = useState<string>(
    charState.equipped[0]?.id ?? '',
  );
  const [pendingSlot, setPendingSlot] = useState<{
    readonly key: string;
    readonly slot: EquipSlot;
    readonly slotIndex: number;
    readonly label: string;
  } | null>(null);
  const [showJsonPanel, setShowJsonPanel] = useState(false);
  const [jsonBuffer, setJsonBuffer] = useState('');
  const [jsonMsg, setJsonMsg] = useState('');

  const profile = getClassProfile(charState.classId);
  const primaryStat = profile.primaryStats[0] ?? 'STR';
  const secondaryStat = profile.secondaryStats[0] ?? 'DEX';
  const eq = reconciled.equivalences;

  // Map equipped items onto authentic MapleStory 7x6 Equipment Inventory cells
  const { cellItemMap, overflowItems, totalStars, legendaryCount, ringSummary } = useMemo(() => {
    const bySlot = new Map<EquipSlot, EquipmentItem[]>();
    let starsSum = 0;
    let legSum = 0;

    for (const item of charState.equipped) {
      const arr = bySlot.get(item.slot) ?? [];
      arr.push(item);
      bySlot.set(item.slot, arr);
      starsSum += item.stars;
      if (item.potentialTier === 'legendary') legSum += 1;
    }

    const cellMap = new Map<string, EquipmentItem>();
    const placedIds = new Set<string>();

    for (const cell of MAPLE_EQUIP_SLOTS) {
      if (!cell.slot) continue;
      const list = bySlot.get(cell.slot);
      const item = list?.[cell.slotIndex ?? 0];
      if (item) {
        cellMap.set(cell.key, item);
        placedIds.add(item.id);
      }
    }

    const overflow = charState.equipped.filter((i) => !placedIds.has(i.id));

    const rings = bySlot.get('ring') ?? [];
    const bossStatRings = rings.filter(
      (r) =>
        r.gearRole !== 'drop' &&
        r.gearRole !== 'mobbing' &&
        !(
          r.isSpecialSkillRing ??
          classifyEquipmentCapabilities(r.name, r.slot, {
            serverMode: charState.serverMode,
          }).isSpecialSkillRing
        ),
    ).length;
    const hasOzOrMobSwap = rings.some(
      (r) =>
        r.gearRole === 'mobbing' ||
        (r.isSpecialSkillRing ??
          classifyEquipmentCapabilities(r.name, r.slot, {
            serverMode: charState.serverMode,
          }).isSpecialSkillRing),
    );

    return {
      cellItemMap: cellMap,
      overflowItems: overflow,
      totalStars: starsSum,
      legendaryCount: legSum,
      ringSummary: { bossStatRings, hasOzOrMobSwap, totalRings: rings.length },
    };
  }, [charState.equipped, charState.serverMode]);

  const selectedItem = pendingSlot
    ? undefined
    : (charState.equipped.find((e) => e.id === selectedId) ?? charState.equipped[0]);

  const selectedCaps = selectedItem
    ? classifyEquipmentCapabilities(selectedItem.name, selectedItem.slot, {
        isMapaeBadge: selectedItem.isMapaeBadge,
        isHologram: selectedItem.isHologram,
        serverMode: charState.serverMode,
      })
    : undefined;

  const slotCatalogOptions = useMemo(() => {
    const activeSlot = selectedItem?.slot ?? pendingSlot?.slot;
    if (!activeSlot) return [];
    return getEquipmentCatalogForSlot(activeSlot, charState.serverMode);
  }, [selectedItem, pendingSlot, charState.serverMode]);

  const matchedCatalogId = useMemo(() => {
    if (!selectedItem) return '';
    const match = findMatchingCatalogItem(selectedItem.name, selectedItem.slot);
    if (!match) return '';
    return slotCatalogOptions.some((o) => o.id === match.id) ? match.id : '';
  }, [selectedItem, slotCatalogOptions]);

  const selectedIconUrl = selectedItem ? resolveItemIconUrl(selectedItem) : undefined;

  const potentialOptions = useMemo(() => {
    if (!selectedItem) return [];
    return buildValidPotentialOptions(
      selectedItem.slot,
      selectedItem.potentialTier,
      selectedItem.itemLevel,
      profile.isSoulRingOrForceShield && selectedItem.slot === 'secondary',
    );
  }, [selectedItem, profile.isSoulRingOrForceShield]);

  const updateItem = (patch: Partial<EquipmentItem>) => {
    if (!selectedItem) return;
    onUpdateChar({
      ...charState,
      equipped: charState.equipped.map((item) =>
        item.id === selectedItem.id ? { ...item, ...patch } : item,
      ),
    });
  };

  const handleSelectCatalogPreset = (catalogId: string) => {
    if (!selectedItem || !catalogId) return;
    const entry = slotCatalogOptions.find((o) => o.id === catalogId);
    if (!entry) return;
    const patch = buildPatchFromCatalog(entry, profile, selectedItem);
    updateItem(patch);
  };

  const handleItemLevelChange = (nextLv: number) => {
    if (!selectedItem) return;
    const clampedLv = Math.max(10, nextLv);
    const sf = computeSfStatsForItem(
      clampedLv,
      selectedItem.stars,
      selectedItem.slot,
      selectedItem.baseWeaponAttack ?? selectedItem.baseAttack,
      profile,
    );
    updateItem({
      itemLevel: clampedLv,
      sfStat: sf.sfStat,
      sfAttack: sf.sfAttack,
    });
  };

  const handleStarsChange = (nextStars: number) => {
    if (!selectedItem) return;
    const maxCap = selectedItem.maxStars ?? (selectedItem.isLibae ? 30 : 25);
    const clamped = Math.max(0, Math.min(maxCap, nextStars));
    const sf = computeSfStatsForItem(
      selectedItem.itemLevel,
      clamped,
      selectedItem.slot,
      selectedItem.baseWeaponAttack ?? selectedItem.baseAttack,
      profile,
    );

    updateItem({
      stars: clamped,
      sfStat: sf.sfStat,
      sfAttack: sf.sfAttack,
    });
  };

  const handleCreateItemInSlot = (
    slot: EquipSlot,
    label: string,
    chosen?: EquipmentCatalogItem,
  ) => {
    const baseCreated: EquipmentItem = {
      id: `item-${slot}-${Date.now()}`,
      name: `New ${label}`,
      slot,
      itemLevel: 160,
      stars: 0,
      baseStat: { [primaryStat]: 10, [secondaryStat]: 10 },
      sfStat: {},
      flameStat: {},
      baseAttack: 5,
      sfAttack: 0,
      flameAttack: 0,
      isFlameAdvantaged: false,
      potentialTier: 'legendary',
      potentialLines: [],
      ownedSpares: chosen?.isLibae ? 2 : 0,
    };

    const created: EquipmentItem = chosen
      ? {
          ...baseCreated,
          ...buildPatchFromCatalog(chosen, profile, baseCreated),
          ownedSpares: chosen.isLibae ? 2 : 0,
        }
      : baseCreated;

    onUpdateChar({
      ...charState,
      equipped: [...charState.equipped, created],
    });
    setPendingSlot(null);
    setSelectedId(created.id);
  };

  const handlePickPresetForPendingSlot = (catalogId: string) => {
    if (!pendingSlot || !catalogId) return;
    const entry = slotCatalogOptions.find((o) => o.id === catalogId);
    if (!entry) return;
    handleCreateItemInSlot(pendingSlot.slot, pendingSlot.label, entry);
  };

  const handleDeleteSelected = () => {
    if (!selectedItem) return;
    const remaining = charState.equipped.filter((i) => i.id !== selectedItem.id);
    onUpdateChar({ ...charState, equipped: remaining });
    setSelectedId(remaining[0]?.id ?? '');
  };

  const handlePotentialLinePick = (lineIdx: number, encoded: string) => {
    if (!selectedItem) return;
    const nextLines: PotentialLineEntry[] = [...selectedItem.potentialLines];
    while (nextLines.length <= lineIdx) {
      nextLines.push({ statKind: 'utility', value: 0, label: 'None / Trash Line' });
    }
    if (encoded === '') {
      nextLines[lineIdx] = { statKind: 'utility', value: 0, label: 'None / Trash Line' };
    } else {
      const opt = potentialOptions.find((o) => `${o.statKind}:${o.value}` === encoded);
      if (opt) {
        nextLines[lineIdx] = {
          statKind: opt.statKind,
          value: opt.value,
          label: opt.label,
        };
      }
    }
    updateItem({ potentialLines: nextLines });
  };

  const handleClearAllGear = () => {
    onUpdateChar({ ...charState, equipped: [] });
    setSelectedId('');
    setPendingSlot(null);
  };

  const handleLoadPreset = () => {
    const preset =
      charState.serverMode === 'quanah'
        ? EREL_QUANAH_PRESET.equipped
        : ANGELIC_BUSTER_HEROIC_PRESET.equipped;
    onUpdateChar({ ...charState, equipped: preset });
    setPendingSlot(null);
    setSelectedId(preset[0]?.id ?? '');
  };

  const handleExportJson = () => {
    setJsonBuffer(exportCharacterJson(charState));
    setShowJsonPanel(true);
    setJsonMsg('Exported current character JSON (copy or paste gear JSON to import).');
  };

  const handleImportJson = () => {
    try {
      const parsed = importCharacterJson(jsonBuffer, charState);
      onUpdateChar({ ...parsed, id: charState.id });
      setPendingSlot(null);
      setSelectedId(parsed.equipped[0]?.id ?? '');
      setJsonMsg('✓ Imported JSON and autosaved.');
    } catch (err) {
      setJsonMsg(`Import failed: ${(err as Error).message}`);
    }
  };

  const selectedFlameScore = selectedItem
    ? computeExactFlameScore(selectedItem, primaryStat, profile.secondaryStats, eq)
    : 0;

  const displayedCp =
    reconciled.combatPowerEvaluation?.combatPower ??
    charState.statWindow?.observedCombatPower ??
    0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Two-Pane MapleStory Equipment Studio */}
      <div className="grid-sidebar">
        {/* Left: Authentic MapleStory 7x6 Equipment Inventory */}
        <section className="ms-equip-shell">
          <div className="panel-header" style={{ marginBottom: 12 }}>
            <div>
              <h2 className="panel-title">Equipment Inventory</h2>
              <div className="panel-subtitle">
                In-game MapleStory layout · Click any slot to pick a preset item, edit stars, exact flames &amp; potential
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                style={{ color: 'var(--accent-terracotta)' }}
                onClick={handleClearAllGear}
                disabled={charState.equipped.length === 0}
              >
                Clear All Gear
              </button>
              <button type="button" className="btn btn-sm" onClick={handleLoadPreset}>
                Load Sample Gear
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={showJsonPanel ? () => setShowJsonPanel(false) : handleExportJson}
              >
                {showJsonPanel ? 'Hide JSON' : 'Import / Export JSON'}
              </button>
            </div>
          </div>

          {showJsonPanel && (
            <div className="surface-elevated" style={{ marginBottom: 12 }}>
              <textarea
                className="input mono"
                rows={6}
                style={{ width: '100%', resize: 'vertical' }}
                value={jsonBuffer}
                onChange={(e) => setJsonBuffer(e.target.value)}
                placeholder="Paste full CharacterState JSON or an equipped items array [...] to import..."
              />
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginTop: 8,
                  gap: 8,
                }}
              >
                <span className="panel-subtitle">{jsonMsg}</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn btn-sm" onClick={handleExportJson}>
                    Refresh Export
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={handleImportJson}
                  >
                    Import JSON
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="ms-equip-grid">
            {/* Center Character Showcase Panel (Cols 3-5, Rows 1-4) */}
            <div className="ms-equip-center-panel">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
                <span className={`badge ${charState.serverMode === 'quanah' ? 'badge-gold' : 'badge-emerald'}`}>
                  {charState.serverMode === 'quanah' ? 'QUANAH WORLD' : 'HEROIC WORLD'}
                </span>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#f8fafc', marginTop: 2 }}>
                  {charState.name}
                </div>
                <div className="panel-subtitle">
                  Lv. {charState.level} {profile.name} · {primaryStat} / {profile.attackType}
                </div>
              </div>

              <div
                style={{
                  width: '100%',
                  padding: '10px 8px',
                  borderRadius: 8,
                  background: 'rgba(15, 23, 42, 0.72)',
                  border: '1px solid rgba(148, 163, 184, 0.14)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#93c5fd' }}>
                  Combat Power
                </div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: '#f8fafc' }}>
                  {displayedCp > 0 ? displayedCp.toLocaleString() : '—'}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: 4,
                    marginTop: 4,
                    fontSize: 10.5,
                  }}
                >
                  <div>
                    <div style={{ color: 'var(--ink-muted)', fontSize: 9.5 }}>STARS</div>
                    <div className="mono" style={{ color: '#fbbf24', fontWeight: 700 }}>
                      ★{totalStars}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--ink-muted)', fontSize: 9.5 }}>LEGENDARY</div>
                    <div className="mono" style={{ color: '#4ade80', fontWeight: 700 }}>
                      {legendaryCount}/{charState.equipped.length}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--ink-muted)', fontSize: 9.5 }}>BOSS RINGS</div>
                    <div className="mono" style={{ color: '#7dd3fc', fontWeight: 700 }}>
                      {ringSummary.bossStatRings}
                      {ringSummary.hasOzOrMobSwap ? '+Oz' : ''}
                    </div>
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  gap: 6,
                  fontSize: 10,
                  color: 'var(--ink-muted)',
                }}
              >
                <span style={{ color: '#4ade80' }}>■ Legendary</span>
                <span style={{ color: '#facc15' }}>■ Unique</span>
                <span style={{ color: '#c084fc' }}>■ Epic</span>
                <span style={{ color: '#a3e635' }}>F: Flame</span>
              </div>
            </div>

            {/* Bottom Center Note: Ring 4 / Oz Ring Bossing vs Mobbing */}
            <div className="ms-equip-bottom-note">
              <strong style={{ color: '#7dd3fc' }}>Bossing = 3 Stat Rings + Oz Ring · Mobbing = 4 Stat Rings</strong>
              <span>
                Set Ring 4 to Ring of Restraint / Continuous, or Role: Mobbing 4th Ring (Oz Swap).
              </span>
            </div>

            {/* Individual MapleStory Equipment Slots */}
            {MAPLE_EQUIP_SLOTS.map((cell) => {
              const gridStyle = { gridColumn: cell.col, gridRow: cell.row };

              if (cell.isSpacer || !cell.slot) {
                return (
                  <div key={cell.key} className="ms-equip-spacer" style={gridStyle}>
                    <span>{cell.label}</span>
                  </div>
                );
              }

              const item = cellItemMap.get(cell.key);
              if (!item) {
                const isPendingSel = pendingSlot?.key === cell.key;
                return (
                  <button
                    key={cell.key}
                    type="button"
                    className={`ms-equip-tile empty ${isPendingSel ? 'selected' : ''}`}
                    style={gridStyle}
                    onClick={() => {
                      setSelectedId('');
                      setPendingSlot({
                        key: cell.key,
                        slot: cell.slot!,
                        slotIndex: cell.slotIndex ?? 0,
                        label: cell.label,
                      });
                    }}
                    title={`Click to choose ${cell.label}`}
                  >
                    <span className="ms-tile-slot">{cell.label}</span>
                    <span style={{ fontSize: 10 }}>
                      {isPendingSel ? 'Picking…' : '+ Add'}
                    </span>
                  </button>
                );
              }

              const isSel = !pendingSlot && selectedItem?.id === item.id;
              const tierClass = `tier-${item.potentialTier}`;
              const flameScore = computeExactFlameScore(
                item,
                primaryStat,
                profile.secondaryStats,
                eq,
              );
              const potSum = summarizePotentialCompact(item, primaryStat);
              const caps = classifyEquipmentCapabilities(item.name, item.slot, {
                isMapaeBadge: item.isMapaeBadge,
                isHologram: item.isHologram,
                serverMode: charState.serverMode,
              });
              const iconUrl = resolveItemIconUrl(item);
              const isOzRing = item.isSpecialSkillRing ?? caps.isSpecialSkillRing;

              return (
                <button
                  key={cell.key}
                  type="button"
                  className={`ms-equip-tile ${tierClass} ${isSel ? 'selected' : ''}`}
                  style={gridStyle}
                  onClick={() => {
                    setPendingSlot(null);
                    setSelectedId(item.id);
                  }}
                  title={`${item.name} (Lv. ${item.itemLevel})`}
                >
                  <div className="ms-tile-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 3, minWidth: 0 }}>
                      <span className={`ms-tier-pip ${tierClass}`}>
                        {tierLetter(item.potentialTier)}
                      </span>
                      <span className="ms-tile-slot">{cell.label}</span>
                    </div>
                    {(item.stars > 0 || caps.canStarForce) && (
                      <span
                        className={`ms-tile-stars ${item.stars >= 23 ? 'hyper' : ''}`}
                      >
                        ★{item.stars}
                      </span>
                    )}
                  </div>

                  <div className="ms-tile-body">
                    {iconUrl && (
                      <div className="ms-tile-icon-wrap">
                        <img
                          src={iconUrl}
                          alt={item.name}
                          className="ms-tile-icon"
                          loading="lazy"
                        />
                      </div>
                    )}
                    <div className="ms-tile-name">{item.name}</div>
                  </div>

                  <div className="ms-tile-pills">
                    {item.isHologram && <span className="ms-pill-tag">HOLO</span>}
                    {item.isMapaeBadge && <span className="ms-pill-tag">MAPAE</span>}
                    {isOzRing && <span className="ms-pill-oz">OZ</span>}
                    {item.gearRole === 'mobbing' && (
                      <span className="ms-pill-oz">MOB 4TH</span>
                    )}
                    {item.gearRole === 'drop' && <span className="ms-pill-tag">DROP</span>}
                    {item.lockPotential && <span className="ms-pill-oz">LOCK POT</span>}
                    {caps.canFlame && flameScore > 0 && (
                      <span className="ms-pill-flame">F:{Math.round(flameScore)}</span>
                    )}
                    {potSum && <span className="ms-pill-pot">{potSum}</span>}
                  </div>
                </button>
              );
            })}
          </div>

          {overflowItems.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div className="panel-subtitle" style={{ marginBottom: 6 }}>
                Additional / Swap Pieces ({overflowItems.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {overflowItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`btn btn-sm ${selectedItem?.id === item.id ? 'btn-primary' : ''}`}
                    onClick={() => {
                      setPendingSlot(null);
                      setSelectedId(item.id);
                    }}
                  >
                    {item.name} (★{item.stars})
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right: Live MapleStory Tooltip Preview + Preset Selector & Fast Editor */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {selectedItem ? (
            <>
              {/* Authentic MapleStory Dark Tooltip Preview */}
              <div className="ms-tooltip">
                {(selectedCaps?.canStarForce || selectedItem.stars > 0) &&
                  renderStarGroups(
                    selectedItem.stars,
                    selectedItem.maxStars ?? (selectedItem.isLibae ? 30 : 25),
                  )}
                <div className="ms-tooltip-icon-row">
                  {selectedIconUrl && (
                    <div className="ms-tooltip-icon-box">
                      <img
                        src={selectedIconUrl}
                        alt={selectedItem.name}
                        className="ms-tooltip-icon"
                      />
                    </div>
                  )}
                  <div style={{ textAlign: selectedIconUrl ? 'left' : 'center' }}>
                    <div className="ms-tooltip-title" style={{ textAlign: selectedIconUrl ? 'left' : 'center' }}>
                      {selectedItem.name}
                    </div>
                    <div
                      className={`ms-tooltip-tier tier-${selectedItem.potentialTier}`}
                      style={{ textAlign: selectedIconUrl ? 'left' : 'center' }}
                    >
                      {selectedItem.potentialTier !== 'none'
                        ? `(${selectedItem.potentialTier.charAt(0).toUpperCase()}${selectedItem.potentialTier.slice(1)} Item)`
                        : '(No Potential)'}
                      {' · '}Lv. {selectedItem.itemLevel} {selectedItem.slot.toUpperCase()}
                    </div>
                  </div>
                </div>

                <div className="ms-tooltip-divider" />

                {/* Stat Breakdown Rows */}
                {(['STR', 'DEX', 'INT', 'LUK', 'HP'] as const).map((st) => {
                  const b = selectedItem.baseStat[st] ?? 0;
                  const sf = selectedItem.sfStat[st] ?? 0;
                  const fl = selectedItem.flameStat[st] ?? 0;
                  const tot = b + sf + fl;
                  if (tot === 0) return null;
                  return (
                    <div key={st} className="ms-tooltip-stat">
                      <span>{st}</span>
                      <span>
                        +{tot.toLocaleString()}{' '}
                        <span className="ms-c-base">({b}</span>
                        {sf > 0 && <span className="ms-c-sf"> +{sf}</span>}
                        {fl > 0 && <span className="ms-c-flame"> +{fl}</span>}
                        <span className="ms-c-base">)</span>
                      </span>
                    </div>
                  );
                })}

                {selectedItem.baseAttack +
                  selectedItem.sfAttack +
                  selectedItem.flameAttack >
                  0 && (
                  <div className="ms-tooltip-stat">
                    <span>{profile.attackType === 'MATT' ? 'Magic ATT' : 'Attack Power'}</span>
                    <span>
                      +
                      {selectedItem.baseAttack +
                        selectedItem.sfAttack +
                        selectedItem.flameAttack}{' '}
                      <span className="ms-c-base">({selectedItem.baseAttack}</span>
                      {selectedItem.sfAttack > 0 && (
                        <span className="ms-c-sf"> +{selectedItem.sfAttack}</span>
                      )}
                      {selectedItem.flameAttack > 0 && (
                        <span className="ms-c-flame"> +{selectedItem.flameAttack}</span>
                      )}
                      <span className="ms-c-base">)</span>
                    </span>
                  </div>
                )}

                {(selectedItem.flameAllStatPct ?? 0) > 0 && (
                  <div className="ms-tooltip-stat">
                    <span>All Stats</span>
                    <span className="ms-c-flame">+{selectedItem.flameAllStatPct}%</span>
                  </div>
                )}
                {(selectedItem.flameBossDmgPct ?? 0) > 0 && (
                  <div className="ms-tooltip-stat">
                    <span>Boss Damage</span>
                    <span className="ms-c-flame">+{selectedItem.flameBossDmgPct}%</span>
                  </div>
                )}
                {(selectedItem.flameDmgPct ?? 0) > 0 && (
                  <div className="ms-tooltip-stat">
                    <span>Damage</span>
                    <span className="ms-c-flame">+{selectedItem.flameDmgPct}%</span>
                  </div>
                )}

                {selectedCaps?.canFlame && (
                  <div
                    className="ms-tooltip-stat"
                    style={{
                      marginTop: 2,
                      paddingTop: 4,
                      borderTop: '1px dotted rgba(255,255,255,0.1)',
                    }}
                  >
                    <span className="ms-c-flame">Exact Flame Score</span>
                    <span className="ms-c-flame">
                      {Math.round(selectedFlameScore)} equiv {primaryStat}
                    </span>
                  </div>
                )}

                {selectedItem.potentialTier !== 'none' && (
                  <>
                    <div className="ms-tooltip-divider" />
                    <div
                      className={`ms-tooltip-tier tier-${selectedItem.potentialTier}`}
                      style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: 6 }}
                    >
                      <span className={`ms-tier-pip tier-${selectedItem.potentialTier}`}>
                        {tierLetter(selectedItem.potentialTier)}
                      </span>
                      <span>Potential</span>
                    </div>
                    {selectedItem.potentialLines.length > 0 ? (
                      selectedItem.potentialLines.map((l, idx) => (
                        <div key={idx} className="ms-pot-line">
                          {l.label ?? `${l.statKind} +${l.value}`}
                        </div>
                      ))
                    ) : (
                      <div className="ms-pot-line" style={{ color: 'var(--ink-muted)' }}>
                        No lines entered yet
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Fast Structured Editor */}
              <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="panel-header" style={{ marginBottom: 0 }}>
                  <h3 className="panel-title">Edit {selectedItem.slot.toUpperCase()}</h3>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ color: 'var(--accent-terracotta)' }}
                    onClick={handleDeleteSelected}
                  >
                    Remove Piece
                  </button>
                </div>

                {/* Per-Slot Equipment Preset Dropdown */}
                {slotCatalogOptions.length > 0 && (
                  <div className="field">
                    <label htmlFor="edit-gear-preset">
                      Select Equipment Preset (auto-fills Lv., Base Stats, Flame Tier &amp; SF)
                    </label>
                    <select
                      id="edit-gear-preset"
                      className="select"
                      value={matchedCatalogId}
                      onChange={(e) => handleSelectCatalogPreset(e.target.value)}
                    >
                      <option value="">— Custom / Select {selectedItem.slot} preset —</option>
                      {slotCatalogOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name} (Lv. {opt.itemLevel}
                          {opt.quanahOnly ? ' · Quanah Only' : ''}
                          {opt.isSpecialSkillRing ? ' · Oz Ring' : ''})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Identity & Star Force */}
                <div className="field-row">
                  <div className="field" style={{ flex: 1, minWidth: 150 }}>
                    <label htmlFor="edit-name">Item Name</label>
                    <input
                      id="edit-name"
                      className="input"
                      value={selectedItem.name}
                      onChange={(e) => {
                        const nextName = e.target.value;
                        updateItem({
                          name: nextName,
                          isLibae: /\blibae\b/i.test(nextName),
                          isHologram: /^\s*\[Hologram\]/i.test(nextName),
                          isMapaeBadge:
                            selectedItem.slot === 'badge' && /\bmapae\b/i.test(nextName),
                        });
                      }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-lv">Lv.</label>
                    <input
                      id="edit-lv"
                      type="number"
                      className="input mono"
                      style={{ width: 64 }}
                      value={selectedItem.itemLevel}
                      onChange={(e) => handleItemLevelChange(numVal(e.target.value, 160))}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-stars">Stars ★</label>
                    <input
                      id="edit-stars"
                      type="number"
                      min={0}
                      max={selectedItem.maxStars ?? 30}
                      className="input mono"
                      style={{ width: 64 }}
                      value={selectedItem.stars}
                      onChange={(e) => handleStarsChange(numVal(e.target.value, 0))}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-spares">Spares</label>
                    <input
                      id="edit-spares"
                      type="number"
                      min={0}
                      className="input mono"
                      style={{ width: 60 }}
                      value={selectedItem.ownedSpares}
                      onChange={(e) =>
                        updateItem({ ownedSpares: Math.max(0, numVal(e.target.value, 0)) })
                      }
                    />
                  </div>
                </div>

                {/* Base Stats & Role / Policy */}
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="edit-base-stat">Base {primaryStat}</label>
                    <input
                      id="edit-base-stat"
                      type="number"
                      className="input mono"
                      style={{ width: 76 }}
                      value={selectedItem.baseStat[primaryStat] ?? 0}
                      onChange={(e) =>
                        updateItem({
                          baseStat: {
                            ...selectedItem.baseStat,
                            [primaryStat]: Math.max(0, numVal(e.target.value)),
                          },
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-base-att">Base {profile.attackType}</label>
                    <input
                      id="edit-base-att"
                      type="number"
                      className="input mono"
                      style={{ width: 76 }}
                      value={
                        selectedItem.slot === 'weapon'
                          ? (selectedItem.baseWeaponAttack ?? selectedItem.baseAttack)
                          : selectedItem.baseAttack
                      }
                      onChange={(e) => {
                        const v = Math.max(0, numVal(e.target.value));
                        if (selectedItem.slot === 'weapon') {
                          const sf = computeSfStatsForItem(
                            selectedItem.itemLevel,
                            selectedItem.stars,
                            'weapon',
                            v,
                            profile,
                          );
                          updateItem({
                            baseWeaponAttack: v,
                            baseAttack: v,
                            sfAttack: sf.sfAttack,
                          });
                        } else {
                          updateItem({ baseAttack: v });
                        }
                      }}
                    />
                  </div>
                  {selectedItem.slot === 'weapon' && (
                    <div className="field">
                      <label htmlFor="edit-wep-sf-att">SF {profile.attackType}</label>
                      <input
                        id="edit-wep-sf-att"
                        type="number"
                        className="input mono"
                        style={{ width: 76 }}
                        value={selectedItem.sfAttack}
                        onChange={(e) =>
                          updateItem({ sfAttack: Math.max(0, numVal(e.target.value)) })
                        }
                      />
                    </div>
                  )}
                  <div className="field" style={{ flex: 1, minWidth: 130 }}>
                    <label htmlFor="edit-role">Role</label>
                    <select
                      id="edit-role"
                      className="select"
                      value={selectedItem.gearRole ?? 'damage'}
                      onChange={(e) =>
                        updateItem({ gearRole: e.target.value as EquipmentRole })
                      }
                    >
                      <option value="damage">Bossing &amp; Mobbing</option>
                      <option value="mobbing">Mobbing 4th Ring (Oz Swap in Boss)</option>
                      <option value="drop">Drop / Farm</option>
                    </select>
                  </div>
                </div>

                <div className="field-row">
                  <div className="field" style={{ flex: 1 }}>
                    <label htmlFor="edit-sf-preset">Star Force Policy</label>
                    <select
                      id="edit-sf-preset"
                      className="select"
                      value={selectedItem.sfPreset ?? selectedCaps?.defaultSfPreset ?? 'auto'}
                      onChange={(e) =>
                        updateItem({ sfPreset: e.target.value as StarForcePresetId })
                      }
                    >
                      {SF_PRESETS.map((p) => (
                        <option key={p} value={p}>
                          {STARFORCE_PRESET_LABELS[p]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="edit-spare-cat">Spare Category</label>
                    <select
                      id="edit-spare-cat"
                      className="select"
                      value={
                        selectedItem.spareCategory ??
                        selectedCaps?.recommendedSpareCategory ??
                        'default'
                      }
                      onChange={(e) =>
                        updateItem({ spareCategory: e.target.value as SpareCategory })
                      }
                    >
                      {SPARE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Exact Flame Lines Section */}
                {selectedCaps?.canFlame && (
                  <>
                    <div className="divider" style={{ margin: '4px 0' }} />
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <h4 style={{ fontSize: 12.5, color: '#a3e635' }}>
                        Exact Bonus Stats (Flames)
                      </h4>
                      <label className="checkbox-label" style={{ padding: '2px 7px' }}>
                        <input
                          type="checkbox"
                          checked={selectedItem.isFlameAdvantaged}
                          onChange={(e) =>
                            updateItem({ isFlameAdvantaged: e.target.checked })
                          }
                        />
                        Flame-Advantaged (Boss Drop / Libae)
                      </label>
                    </div>

                    <div className="field-row">
                      <div className="field">
                        <label htmlFor="fl-primary">Flame {primaryStat}</label>
                        <input
                          id="fl-primary"
                          type="number"
                          className="input mono"
                          style={{ width: 82 }}
                          value={selectedItem.flameStat[primaryStat] ?? 0}
                          onChange={(e) =>
                            updateItem({
                              flameStat: {
                                ...selectedItem.flameStat,
                                [primaryStat]: Math.max(0, numVal(e.target.value)),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="fl-secondary">Flame {secondaryStat}</label>
                        <input
                          id="fl-secondary"
                          type="number"
                          className="input mono"
                          style={{ width: 82 }}
                          value={selectedItem.flameStat[secondaryStat] ?? 0}
                          onChange={(e) =>
                            updateItem({
                              flameStat: {
                                ...selectedItem.flameStat,
                                [secondaryStat]: Math.max(0, numVal(e.target.value)),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="fl-att">Flame {profile.attackType}</label>
                        <input
                          id="fl-att"
                          type="number"
                          className="input mono"
                          style={{ width: 82 }}
                          value={selectedItem.flameAttack}
                          onChange={(e) =>
                            updateItem({
                              flameAttack: Math.max(0, numVal(e.target.value)),
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="fl-allstat">All Stat %</label>
                        <input
                          id="fl-allstat"
                          type="number"
                          className="input mono"
                          style={{ width: 78 }}
                          value={selectedItem.flameAllStatPct ?? 0}
                          onChange={(e) =>
                            updateItem({
                              flameAllStatPct: Math.max(0, numVal(e.target.value)),
                            })
                          }
                        />
                      </div>
                      {selectedItem.slot === 'weapon' && (
                        <>
                          <div className="field">
                            <label htmlFor="fl-boss">Boss %</label>
                            <input
                              id="fl-boss"
                              type="number"
                              className="input mono"
                              style={{ width: 72 }}
                              value={selectedItem.flameBossDmgPct ?? 0}
                              onChange={(e) =>
                                updateItem({
                                  flameBossDmgPct: Math.max(0, numVal(e.target.value)),
                                })
                              }
                            />
                          </div>
                          <div className="field">
                            <label htmlFor="fl-dmg">Dmg %</label>
                            <input
                              id="fl-dmg"
                              type="number"
                              className="input mono"
                              style={{ width: 72 }}
                              value={selectedItem.flameDmgPct ?? 0}
                              onChange={(e) =>
                                updateItem({
                                  flameDmgPct: Math.max(0, numVal(e.target.value)),
                                })
                              }
                            />
                          </div>
                        </>
                      )}
                    </div>
                  </>
                )}

                {/* Potential Tier & 3 Slot-Filtered Line Pickers */}
                {(selectedCaps?.canPotential ||
                  selectedItem.isMapaeBadge ||
                  selectedItem.potentialTier !== 'none') && (
                  <>
                    <div className="divider" style={{ margin: '4px 0' }} />
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <h4 style={{ fontSize: 12.5, color: '#4ade80' }}>Potential Lines</h4>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <label
                          className="checkbox-label"
                          style={{ padding: '2px 7px' }}
                          title="Keep existing Potential lines (e.g., Drop/Meso hybrid) while still ranking Star Force & Flames"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(selectedItem.lockPotential)}
                            onChange={(e) =>
                              updateItem({ lockPotential: e.target.checked })
                            }
                          />
                          Lock Potential (Keep Drop/Meso)
                        </label>
                        <select
                          id="edit-pot-tier"
                          className="select"
                          value={selectedItem.potentialTier}
                          onChange={(e) =>
                            updateItem({
                              potentialTier: e.target.value as PotentialTier | 'none',
                            })
                          }
                        >
                          <option value="none">None</option>
                          <option value="rare">Rare</option>
                          <option value="epic">Epic</option>
                          <option value="unique">Unique</option>
                          <option value="legendary">Legendary</option>
                        </select>
                      </div>
                    </div>

                    {selectedItem.potentialTier !== 'none' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {[0, 1, 2].map((lineIdx) => {
                          const cur = selectedItem.potentialLines[lineIdx];
                          const curVal =
                            cur && cur.statKind !== 'utility'
                              ? `${cur.statKind}:${cur.value}`
                              : '';
                          const hasInPool = potentialOptions.some(
                            (o) => `${o.statKind}:${o.value}` === curVal,
                          );
                          return (
                            <select
                              key={lineIdx}
                              aria-label={`Potential Line ${lineIdx + 1}`}
                              className="select"
                              value={curVal}
                              onChange={(e) =>
                                handlePotentialLinePick(lineIdx, e.target.value)
                              }
                            >
                              <option value="">
                                Line {lineIdx + 1}: — None / Unhelpful Line —
                              </option>
                              {curVal && !hasInPool && cur && (
                                <option value={curVal}>
                                  {cur.label ?? `${cur.statKind} +${cur.value}`}
                                </option>
                              )}
                              {potentialOptions.map((opt) => (
                                <option
                                  key={`${opt.statKind}:${opt.value}`}
                                  value={`${opt.statKind}:${opt.value}`}
                                >
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          ) : pendingSlot ? (
            <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <div>
                  <h3 className="panel-title">Add {pendingSlot.label}</h3>
                  <div className="panel-subtitle">
                    Choose an equipment piece from the dropdown below to pre-fill its level, base stats, and icon.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setPendingSlot(null)}
                >
                  Cancel
                </button>
              </div>

              {slotCatalogOptions.length > 0 && (
                <div className="field">
                  <label htmlFor="add-gear-preset">Equipment Preset</label>
                  <select
                    id="add-gear-preset"
                    className="select"
                    value=""
                    onChange={(e) => handlePickPresetForPendingSlot(e.target.value)}
                  >
                    <option value="">— Select {pendingSlot.label} to equip —</option>
                    {slotCatalogOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.name} (Lv. {opt.itemLevel}
                        {opt.quanahOnly ? ' · Quanah Only' : ''}
                        {opt.isSpecialSkillRing ? ' · Oz Ring' : ''})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="divider" style={{ margin: '2px 0' }} />

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => handleCreateItemInSlot(pendingSlot.slot, pendingSlot.label)}
              >
                + Create Custom Blank {pendingSlot.label}
              </button>
            </div>
          ) : (
            <div className="surface-panel">
              <div className="panel-title">Select a slot on the Equipment Grid</div>
              <p className="panel-subtitle">
                Click any slot on the left to inspect an equipped piece or pick a preset for an empty slot.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
