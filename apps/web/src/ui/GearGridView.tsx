import { useMemo, useState } from 'react';
import {
  STARFORCE_PRESET_LABELS,
  classifyEquipmentCapabilities,
  getClassProfile,
  getPotentialLinePool,
  getStarForceStatDelta,
  type EquipSlot,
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

interface GridCellDef {
  readonly key: string;
  readonly slot?: EquipSlot;
  readonly slotIndex?: number;
  readonly label?: string;
}

/** Classic MapleStory 5x6 Equipment Inventory grid layout. */
const MAPLE_EQUIP_GRID: readonly GridCellDef[] = [
  // Row 1
  { key: 'ring-0', slot: 'ring', slotIndex: 0, label: 'Ring 1' },
  { key: 'pocket-0', slot: 'pocket', slotIndex: 0, label: 'Pocket' },
  { key: 'hat-0', slot: 'hat', slotIndex: 0, label: 'Hat' },
  { key: 'emblem-0', slot: 'emblem', slotIndex: 0, label: 'Emblem' },
  { key: 'badge-0', slot: 'badge', slotIndex: 0, label: 'Badge' },
  // Row 2
  { key: 'ring-1', slot: 'ring', slotIndex: 1, label: 'Ring 2' },
  { key: 'pendant-0', slot: 'pendant', slotIndex: 0, label: 'Pendant 1' },
  { key: 'face-0', slot: 'face', slotIndex: 0, label: 'Face' },
  { key: 'medal-0', slot: 'medal', slotIndex: 0, label: 'Medal' },
  { key: 'shoulder-0', slot: 'shoulder', slotIndex: 0, label: 'Shoulder' },
  // Row 3
  { key: 'ring-2', slot: 'ring', slotIndex: 2, label: 'Ring 3' },
  { key: 'pendant-1', slot: 'pendant', slotIndex: 1, label: 'Pendant 2' },
  { key: 'eye-0', slot: 'eye', slotIndex: 0, label: 'Eye' },
  { key: 'weapon-0', slot: 'weapon', slotIndex: 0, label: 'Weapon' },
  { key: 'secondary-0', slot: 'secondary', slotIndex: 0, label: 'Secondary' },
  // Row 4
  { key: 'ring-3', slot: 'ring', slotIndex: 3, label: 'Ring 4' },
  { key: 'belt-0', slot: 'belt', slotIndex: 0, label: 'Belt' },
  { key: 'top-0', slot: 'top', slotIndex: 0, label: 'Top' },
  { key: 'earring-0', slot: 'earring', slotIndex: 0, label: 'Earrings' },
  { key: 'cape-0', slot: 'cape', slotIndex: 0, label: 'Cape' },
  // Row 5
  { key: 'spacer-1' },
  { key: 'spacer-2' },
  { key: 'bottom-0', slot: 'bottom', slotIndex: 0, label: 'Bottom' },
  { key: 'gloves-0', slot: 'gloves', slotIndex: 0, label: 'Gloves' },
  { key: 'heart-0', slot: 'heart', slotIndex: 0, label: 'Heart' },
  // Row 6
  { key: 'spacer-3' },
  { key: 'spacer-4' },
  { key: 'shoes-0', slot: 'shoes', slotIndex: 0, label: 'Shoes' },
  { key: 'title-0', slot: 'title', slotIndex: 0, label: 'Title' },
  { key: 'spacer-5' },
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
  if (mainPct + allPct > 0) parts.push(`${mainPct + allPct}% ${primaryStat}`);
  if (dropPct > 0) parts.push(`${dropPct}%Drop`);
  if (mesoPct > 0) parts.push(`${mesoPct}%Meso`);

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
  const [showJsonPanel, setShowJsonPanel] = useState(false);
  const [jsonBuffer, setJsonBuffer] = useState('');
  const [jsonMsg, setJsonMsg] = useState('');

  const profile = getClassProfile(charState.classId);
  const primaryStat = profile.primaryStats[0] ?? 'STR';
  const secondaryStat = profile.secondaryStats[0] ?? 'DEX';
  const eq = reconciled.equivalences;

  // Map equipped items onto MapleStory's 5x6 Equipment Grid cells
  const { cellItemMap, overflowItems } = useMemo(() => {
    const bySlot = new Map<EquipSlot, EquipmentItem[]>();
    for (const item of charState.equipped) {
      const arr = bySlot.get(item.slot) ?? [];
      arr.push(item);
      bySlot.set(item.slot, arr);
    }
    const cellMap = new Map<string, EquipmentItem>();
    const placedIds = new Set<string>();

    for (const cell of MAPLE_EQUIP_GRID) {
      if (!cell.slot) continue;
      const list = bySlot.get(cell.slot);
      const item = list?.[cell.slotIndex ?? 0];
      if (item) {
        cellMap.set(cell.key, item);
        placedIds.add(item.id);
      }
    }

    const overflow = charState.equipped.filter((i) => !placedIds.has(i.id));
    return { cellItemMap: cellMap, overflowItems: overflow };
  }, [charState.equipped]);

  const selectedItem =
    charState.equipped.find((e) => e.id === selectedId) ?? charState.equipped[0];

  const selectedCaps = selectedItem
    ? classifyEquipmentCapabilities(selectedItem.name, selectedItem.slot, {
        isMapaeBadge: selectedItem.isMapaeBadge,
        isHologram: selectedItem.isHologram,
        serverMode: charState.serverMode,
      })
    : undefined;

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

  const handleStarsChange = (nextStars: number) => {
    if (!selectedItem) return;
    const clamped = Math.max(0, Math.min(30, nextStars));
    const sfDelta = getStarForceStatDelta(
      selectedItem.itemLevel,
      0,
      clamped,
      selectedItem.slot,
      selectedItem.baseWeaponAttack ?? selectedItem.baseAttack,
    );
    const nextSfStat: Partial<Record<StatType, number>> = {};
    for (const ps of profile.primaryStats) {
      if (ps !== 'HP') nextSfStat[ps] = sfDelta.stat;
    }
    for (const ss of profile.secondaryStats) {
      if (ss !== 'HP') nextSfStat[ss] = sfDelta.stat;
    }
    if (sfDelta.hp > 0) nextSfStat.HP = sfDelta.hp;

    updateItem({
      stars: clamped,
      sfStat: nextSfStat,
      sfAttack: sfDelta.attack,
    });
  };

  const handleAddItemForSlot = (slot: EquipSlot, label: string) => {
    const isQuanah = charState.serverMode === 'quanah';
    const isLibaeSlot =
      isQuanah &&
      ['weapon', 'hat', 'top', 'bottom', 'shoes', 'gloves', 'cape', 'shoulder'].includes(
        slot,
      );
    const isBadge = slot === 'badge';
    const name = isLibaeSlot
      ? `Libae Supercharged ${label}`
      : isBadge && isQuanah
        ? "Inspector's Mapae"
        : `New ${label}`;
    const itemLevel = isLibaeSlot || isBadge ? 200 : 160;
    const caps = classifyEquipmentCapabilities(name, slot, {
      isMapaeBadge: isBadge && isQuanah,
      serverMode: charState.serverMode,
    });

    const created: EquipmentItem = {
      id: `item-${slot}-${Date.now()}`,
      name,
      slot,
      itemLevel,
      stars: 0,
      baseStat: { [primaryStat]: 30, [secondaryStat]: 30 },
      sfStat: {},
      flameStat: {},
      baseAttack: slot === 'weapon' ? 353 : 5,
      sfAttack: 0,
      flameAttack: 0,
      baseWeaponAttack: slot === 'weapon' ? 353 : undefined,
      isFlameAdvantaged: caps.canFlame,
      potentialTier: caps.canPotential ? 'legendary' : 'none',
      potentialLines: [],
      ownedSpares: isLibaeSlot ? 2 : 0,
      isLibae: isLibaeSlot,
      isMapaeBadge: isBadge && isQuanah,
      spareCategory: caps.recommendedSpareCategory,
    };

    onUpdateChar({
      ...charState,
      equipped: [...charState.equipped, created],
    });
    setSelectedId(created.id);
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

  const handleLoadPreset = () => {
    const preset =
      charState.serverMode === 'quanah'
        ? EREL_QUANAH_PRESET.equipped
        : ANGELIC_BUSTER_HEROIC_PRESET.equipped;
    onUpdateChar({ ...charState, equipped: preset });
    setSelectedId(preset[0]?.id ?? '');
  };

  const handleExportJson = () => {
    setJsonBuffer(exportCharacterJson(charState));
    setShowJsonPanel(true);
    setJsonMsg('Exported current character JSON (copy or save as backup).');
  };

  const handleImportJson = () => {
    try {
      const parsed = importCharacterJson(jsonBuffer);
      onUpdateChar({ ...parsed, id: charState.id });
      setSelectedId(parsed.equipped[0]?.id ?? '');
      setJsonMsg('✓ Imported character JSON and autosaved.');
    } catch (err) {
      setJsonMsg(`Import failed: ${(err as Error).message}`);
    }
  };

  const selectedFlameScore = selectedItem
    ? computeExactFlameScore(selectedItem, primaryStat, profile.secondaryStats, eq)
    : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Two-Pane MapleStory Equipment Studio */}
      <div className="grid-sidebar">
        {/* Left: MapleStory 5x6 Equipment Grid */}
        <section className="ms-equip-shell">
          <div className="panel-header" style={{ marginBottom: 12 }}>
            <div>
              <h2 className="panel-title">Equipment Inventory</h2>
              <div className="panel-subtitle">
                At-a-glance loadout · Potential border glow, Gold Stars, Lime Flame Score &amp; Potential summary
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={handleLoadPreset}>
                Reset Sample Gear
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
                placeholder="Paste character JSON here to import..."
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
            {MAPLE_EQUIP_GRID.map((cell) => {
              if (!cell.slot) {
                return <div key={cell.key} className="ms-equip-spacer" />;
              }

              const item = cellItemMap.get(cell.key);
              if (!item) {
                return (
                  <button
                    key={cell.key}
                    type="button"
                    className="ms-equip-tile empty"
                    onClick={() => handleAddItemForSlot(cell.slot!, cell.label ?? cell.slot!)}
                    title={`Click to add ${cell.label}`}
                  >
                    <span className="ms-tile-slot">{cell.label}</span>
                    <span style={{ fontSize: 10 }}>+ Add</span>
                  </button>
                );
              }

              const isSel = selectedItem?.id === item.id;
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

              return (
                <button
                  key={cell.key}
                  type="button"
                  className={`ms-equip-tile ${tierClass} ${isSel ? 'selected' : ''}`}
                  onClick={() => setSelectedId(item.id)}
                >
                  <div className="ms-tile-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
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

                  <div className="ms-tile-name">{item.name}</div>

                  <div className="ms-tile-pills">
                    {item.isHologram && <span className="ms-pill-tag">HOLO</span>}
                    {item.isMapaeBadge && <span className="ms-pill-tag">MAPAE</span>}
                    {item.gearRole === 'drop' && <span className="ms-pill-tag">DROP</span>}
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
                    onClick={() => setSelectedId(item.id)}
                  >
                    {item.name} (★{item.stars})
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right: Live MapleStory Tooltip Preview + Fast Editor */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {selectedItem ? (
            <>
              {/* Authentic MapleStory Dark Tooltip Preview */}
              <div className="ms-tooltip">
                {(selectedCaps?.canStarForce || selectedItem.stars > 0) &&
                  renderStarGroups(
                    selectedItem.stars,
                    selectedItem.maxStars ?? (selectedItem.isLibae ? 30 : 22),
                  )}
                <div className="ms-tooltip-title">{selectedItem.name}</div>
                <div className={`ms-tooltip-tier tier-${selectedItem.potentialTier}`}>
                  {selectedItem.potentialTier !== 'none'
                    ? `(${selectedItem.potentialTier.charAt(0).toUpperCase()}${selectedItem.potentialTier.slice(1)} Item)`
                    : '(No Potential)'}
                  {' · '}Lv. {selectedItem.itemLevel} {selectedItem.slot.toUpperCase()}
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

                {(selectedItem.baseAttack +
                  selectedItem.sfAttack +
                  selectedItem.flameAttack >
                  0) && (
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
                  <h3 className="panel-title">Edit Item</h3>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ color: 'var(--accent-terracotta)' }}
                    onClick={handleDeleteSelected}
                  >
                    Remove Piece
                  </button>
                </div>

                {/* Identity & Star Force */}
                <div className="field-row">
                  <div className="field" style={{ flex: 1, minWidth: 160 }}>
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
                      style={{ width: 68 }}
                      value={selectedItem.itemLevel}
                      onChange={(e) =>
                        updateItem({ itemLevel: Math.max(10, numVal(e.target.value, 200)) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-stars">Stars ★</label>
                    <input
                      id="edit-stars"
                      type="number"
                      min={0}
                      max={30}
                      className="input mono"
                      style={{ width: 68 }}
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
                      style={{ width: 68 }}
                      value={selectedItem.ownedSpares}
                      onChange={(e) =>
                        updateItem({ ownedSpares: Math.max(0, numVal(e.target.value, 0)) })
                      }
                    />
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
                  <div className="field">
                    <label htmlFor="edit-role">Role</label>
                    <select
                      id="edit-role"
                      className="select"
                      value={selectedItem.gearRole ?? 'damage'}
                      onChange={(e) =>
                        updateItem({ gearRole: e.target.value as EquipmentRole })
                      }
                    >
                      <option value="damage">Bossing</option>
                      <option value="drop">Drop / Farm</option>
                    </select>
                  </div>
                </div>

                {selectedItem.slot === 'weapon' && (
                  <div className="field-row">
                    <div className="field">
                      <label htmlFor="edit-wep-base-att">Weapon Base {profile.attackType}</label>
                      <input
                        id="edit-wep-base-att"
                        type="number"
                        className="input mono input-num"
                        value={selectedItem.baseWeaponAttack ?? selectedItem.baseAttack}
                        onChange={(e) => {
                          const v = Math.max(0, numVal(e.target.value));
                          updateItem({ baseWeaponAttack: v, baseAttack: v });
                        }}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="edit-wep-sf-att">Weapon SF {profile.attackType}</label>
                      <input
                        id="edit-wep-sf-att"
                        type="number"
                        className="input mono input-num"
                        value={selectedItem.sfAttack}
                        onChange={(e) =>
                          updateItem({ sfAttack: Math.max(0, numVal(e.target.value)) })
                        }
                      />
                    </div>
                  </div>
                )}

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
                {(selectedCaps?.canPotential || selectedItem.potentialTier !== 'none') && (
                  <>
                    <div className="divider" style={{ margin: '4px 0' }} />
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <h4 style={{ fontSize: 12.5, color: '#4ade80' }}>Potential Lines</h4>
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
          ) : (
            <div className="surface-panel">
              <div className="panel-title">Select a slot on the Equipment Grid</div>
              <p className="panel-subtitle">
                Click any slot on the left to inspect or add a gear piece.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
