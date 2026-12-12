import { useState } from 'react';
import {
  CLASS_REGISTRY,
  DROP_MESO_ELIGIBLE_SLOTS,
  STARFORCE_PRESET_LABELS,
  classifyEquipmentCapabilities,
  getClassProfile,
  isDropMesoEligibleSlot,
  type EnhancementMode,
  type EquipSlot,
  type PotentialTier,
  type StarForcePresetId,
} from '@maple-opt/rate-data';
import {
  ANGELIC_BUSTER_HEROIC_PRESET,
  EREL_QUANAH_PRESET,
  type CharacterState,
  type EquipmentItem,
  type EquipmentRole,
  type ReconciledCharacter,
  type SpareCategory,
} from '@maple-opt/optimizer';
import { exportCharacterJson, importCharacterJson } from '../state/storage.ts';

export interface GearInspectorViewProps {
  readonly charState: CharacterState;
  readonly reconciled: ReconciledCharacter;
  readonly onUpdateChar: (next: CharacterState) => void;
  readonly onAddCharacter: (charState: CharacterState) => void;
}

const SPARE_CATEGORIES: readonly SpareCategory[] = [
  'default',
  'libae',
  'dawn',
  'gollux',
  'arcane',
  'eternal',
  'cra',
  'pitched',
  'mapae',
];

const SF_PRESETS: readonly StarForcePresetId[] = [
  'auto',
  'full_safeguard_m4',
  'safe_step_m3_m4',
  'safeguard_15_17',
  'no_safeguard',
  'custom',
];

export function GearInspectorView({
  charState,
  reconciled,
  onUpdateChar,
  onAddCharacter,
}: GearInspectorViewProps) {
  const [selectedId, setSelectedId] = useState<string>(
    charState.equipped[0]?.id ?? '',
  );
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [roleFilter, setRoleFilter] = useState<'all' | 'damage' | 'drop'>('all');
  const [showAddAccessory, setShowAddAccessory] = useState(false);
  const [newAccSlot, setNewAccSlot] = useState<EquipSlot>('ring');
  const [newAccRole, setNewAccRole] = useState<EquipmentRole>('drop');
  const [newAccName, setNewAccName] = useState('Drop / Meso Accessory');
  const [newAccLevel, setNewAccLevel] = useState(140);
  const [newAccStars, setNewAccStars] = useState(0);
  const [newAccPotTier, setNewAccPotTier] = useState<PotentialTier | 'none'>('legendary');
  const [jsonBuffer, setJsonBuffer] = useState<string>('');
  const [jsonMsg, setJsonMsg] = useState<string>('');
  const [newCharName, setNewCharName] = useState<string>('Reboot Mule');
  const [newCharClass, setNewCharClass] = useState<string>('angelic_buster');
  const [newCharMode, setNewCharMode] = useState<'quanah' | 'heroic'>('heroic');
  const [startEmptyProfile, setStartEmptyProfile] = useState(true);

  const selectedItem =
    charState.equipped.find((e) => e.id === selectedId) ?? charState.equipped[0];
  const profile = getClassProfile(charState.classId);
  const primaryStat = profile.primaryStats[0] ?? 'STR';

  const selectedCaps = selectedItem
    ? classifyEquipmentCapabilities(selectedItem.name, selectedItem.slot, {
        isMapaeBadge: selectedItem.isMapaeBadge,
        isHologram: selectedItem.isHologram,
        starForceBlockedByOcr: selectedItem.canStarForce === false,
        flameBlockedByOcr: selectedItem.canFlame === false,
        potentialBlockedByOcr: selectedItem.canPotential === false,
        serverMode: charState.serverMode,
      })
    : undefined;
  const effectiveCanSf = selectedItem
    ? (selectedItem.canStarForce ?? selectedCaps?.canStarForce ?? false)
    : false;
  const effectiveSfPreset: StarForcePresetId = selectedItem
    ? (selectedItem.sfPreset ?? selectedCaps?.defaultSfPreset ?? 'auto')
    : 'auto';

  const formatUtcShort = (iso?: string) =>
    iso ? iso.replace('T', ' ').replace(/:00Z$/, ' UTC').replace(/Z$/, ' UTC') : '';

  const updateItem = (patch: Partial<EquipmentItem>) => {
    if (!selectedItem) return;
    onUpdateChar({
      ...charState,
      equipped: charState.equipped.map((eq) =>
        eq.id === selectedItem.id ? { ...eq, ...patch } : eq,
      ),
    });
  };

  const handleRemoveItem = (itemId: string) => {
    const remaining = charState.equipped.filter((eq) => eq.id !== itemId);
    if (selectedId === itemId) {
      setSelectedId(remaining[0]?.id ?? '');
    }
    onUpdateChar({ ...charState, equipped: remaining });
  };

  const handleClearAllGear = () => {
    setSelectedId('');
    setConfirmClearAll(false);
    onUpdateChar({ ...charState, equipped: [] });
  };

  const handleLoadPreset = () => {
    const presetEquipped =
      charState.serverMode === 'quanah'
        ? EREL_QUANAH_PRESET.equipped
        : ANGELIC_BUSTER_HEROIC_PRESET.equipped;
    setConfirmClearAll(false);
    setSelectedId(presetEquipped[0]?.id ?? '');
    onUpdateChar({ ...charState, equipped: presetEquipped });
  };

  const handleAddAccessory = () => {
    const cleanName =
      newAccName.trim() || `${newAccRole === 'drop' ? 'Drop' : 'Bossing'} ${newAccSlot}`;
    const caps = classifyEquipmentCapabilities(cleanName, newAccSlot, {
      serverMode: charState.serverMode,
    });
    const newItem: EquipmentItem = {
      id: `custom-${newAccSlot}-${newAccRole}-${Date.now()}`,
      name: cleanName,
      slot: newAccSlot,
      gearRole: newAccRole,
      itemLevel: Math.max(10, Math.min(300, newAccLevel || 140)),
      stars: caps.canStarForce ? Math.max(0, Math.min(25, newAccStars || 0)) : 0,
      baseStat: {},
      sfStat: {},
      flameStat: {},
      baseAttack: 0,
      sfAttack: 0,
      flameAttack: 0,
      isFlameAdvantaged: false,
      potentialTier: caps.canPotential ? newAccPotTier : 'none',
      potentialLines: [],
      ownedSpares: 0,
      canStarForce: caps.canStarForce,
      canPotential: caps.canPotential,
      canFlame: caps.canFlame,
      isSpecialSkillRing: caps.isSpecialSkillRing,
      spareCategory: caps.recommendedSpareCategory,
    };
    onUpdateChar({
      ...charState,
      equipped: [...charState.equipped, newItem],
    });
    setSelectedId(newItem.id);
    setShowAddAccessory(false);
  };

  const handleExport = () => {
    setJsonBuffer(exportCharacterJson(charState));
    setJsonMsg('Exported current character JSON below.');
  };

  const handleImport = () => {
    try {
      const imported = importCharacterJson(jsonBuffer);
      onAddCharacter(imported);
      setJsonMsg(`Imported "${imported.name}" successfully.`);
    } catch (err) {
      setJsonMsg((err as Error).message);
    }
  };

  const handleCreateCharacter = () => {
    const base =
      newCharMode === 'quanah'
        ? EREL_QUANAH_PRESET
        : ANGELIC_BUSTER_HEROIC_PRESET;
    onAddCharacter({
      ...base,
      id: `char-${Date.now()}`,
      name: newCharName.trim() || 'New Character',
      classId: newCharClass,
      serverMode: newCharMode,
      equipped: startEmptyProfile ? [] : base.equipped,
    });
  };

  const filteredEquipped = charState.equipped.filter((item) => {
    if (roleFilter === 'damage') return item.gearRole !== 'drop';
    if (roleFilter === 'drop') return item.gearRole === 'drop';
    return true;
  });

  const handleQuickAddPotLine = (statKind: 'dropPct' | 'mesoPct') => {
    if (!selectedItem) return;
    if (selectedItem.potentialLines.length >= 3) return;
    const label =
      statKind === 'dropPct' ? 'Item Drop Rate +20%' : 'Mesos Obtained +20%';
    updateItem({
      potentialTier: 'legendary',
      potentialLines: [
        ...selectedItem.potentialLines,
        { statKind, value: 20, label },
      ],
    });
  };

  return (
    <div className="grid-sidebar">
      {/* Equipment Matrix */}
      <section className="surface-panel" aria-label="Equipped Gear Matrix">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h2 className="panel-title">Equipment Matrix ({charState.equipped.length} Slots)</h2>
            <p className="panel-subtitle">
              Separate Bossing damage gear from Drop/Farm accessories &amp; set per-item SF safeguards
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '4px' }}>
              {(['all', 'damage', 'drop'] as const).map((rf) => (
                <button
                  key={rf}
                  id={`btn-role-filter-${rf}`}
                  type="button"
                  className={`btn btn-sm ${roleFilter === rf ? 'btn-primary' : ''}`}
                  onClick={() => setRoleFilter(rf)}
                >
                  {rf === 'all' ? 'All' : rf === 'damage' ? 'Bossing' : 'Drop / Farm'}
                </button>
              ))}
            </div>
            <button
              id="btn-toggle-add-accessory"
              type="button"
              className="btn btn-sm"
              onClick={() => setShowAddAccessory((v) => !v)}
            >
              {showAddAccessory ? 'Close Add Form' : '+ Add Accessory'}
            </button>
            {charState.equipped.length > 0 ? (
              confirmClearAll ? (
                <>
                  <button
                    id="btn-confirm-clear-gear"
                    type="button"
                    className="btn btn-sm"
                    style={{ color: 'var(--accent-terracotta)', borderColor: 'var(--accent-terracotta)' }}
                    onClick={handleClearAllGear}
                  >
                    Confirm Clear All
                  </button>
                  <button
                    id="btn-cancel-clear-gear"
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setConfirmClearAll(false)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  id="btn-clear-all-gear"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmClearAll(true)}
                >
                  Clear All Gear
                </button>
              )
            ) : (
              <button
                id="btn-load-demo-preset"
                type="button"
                className="btn btn-sm"
                onClick={handleLoadPreset}
              >
                Load Demo Preset
              </button>
            )}
          </div>
        </div>

        {showAddAccessory && (
          <div className="surface-elevated" style={{ marginBottom: '12px' }}>
            <div style={{ fontWeight: 600, fontSize: '12.5px', marginBottom: '8px' }}>
              Add Separate Damage or Drop/Farm Accessory
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="new-acc-slot">Slot</label>
                <select
                  id="new-acc-slot"
                  className="select"
                  value={newAccSlot}
                  onChange={(e) => setNewAccSlot(e.target.value as EquipSlot)}
                >
                  {DROP_MESO_ELIGIBLE_SLOTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="new-acc-role">Role</label>
                <select
                  id="new-acc-role"
                  className="select"
                  value={newAccRole}
                  onChange={(e) => setNewAccRole(e.target.value as EquipmentRole)}
                >
                  <option value="drop">Drop / Farm</option>
                  <option value="damage">Bossing (Damage)</option>
                </select>
              </div>
              <div className="field" style={{ flex: '1 1 180px' }}>
                <label htmlFor="new-acc-name">Item Name</label>
                <input
                  id="new-acc-name"
                  type="text"
                  className="input"
                  value={newAccName}
                  onChange={(e) => setNewAccName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="new-acc-lv">Lv</label>
                <input
                  id="new-acc-lv"
                  type="number"
                  min={10}
                  max={300}
                  className="input input-num"
                  style={{ width: '72px' }}
                  value={newAccLevel}
                  onChange={(e) => setNewAccLevel(Number(e.target.value) || 140)}
                />
              </div>
              <div className="field">
                <label htmlFor="new-acc-stars">Stars</label>
                <input
                  id="new-acc-stars"
                  type="number"
                  min={0}
                  max={25}
                  className="input input-num"
                  style={{ width: '64px' }}
                  value={newAccStars}
                  onChange={(e) => setNewAccStars(Number(e.target.value) || 0)}
                />
              </div>
              <div className="field">
                <label htmlFor="new-acc-pot">Pot Tier</label>
                <select
                  id="new-acc-pot"
                  className="select"
                  value={newAccPotTier}
                  onChange={(e) => setNewAccPotTier(e.target.value as PotentialTier | 'none')}
                >
                  <option value="legendary">Legendary</option>
                  <option value="unique">Unique</option>
                  <option value="epic">Epic</option>
                  <option value="rare">Rare</option>
                  <option value="none">None</option>
                </select>
              </div>
              <button
                id="btn-submit-add-accessory"
                type="button"
                className="btn btn-primary btn-sm"
                style={{ alignSelf: 'flex-end' }}
                onClick={handleAddAccessory}
              >
                Add Item
              </button>
            </div>
          </div>
        )}

        {filteredEquipped.length === 0 ? (
          <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
            {charState.equipped.length === 0
              ? `No equipment loaded for ${charState.name}. Use Stream Capture (CV) to scan your own items, click + Add Accessory, or click Load Demo Preset.`
              : 'No items match this role filter.'}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Slot</th>
                  <th>Equipment</th>
                  <th className="num">Stars</th>
                  <th>Potential</th>
                  <th className="num">Spares</th>
                  <th>Notes / Rules</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filteredEquipped.map((item) => {
                  const isSelected = selectedItem?.id === item.id;
                  const itemCaps = classifyEquipmentCapabilities(item.name, item.slot, {
                    isMapaeBadge: item.isMapaeBadge,
                    isHologram: item.isHologram,
                    starForceBlockedByOcr: item.canStarForce === false,
                    flameBlockedByOcr: item.canFlame === false,
                    potentialBlockedByOcr: item.canPotential === false,
                    serverMode: charState.serverMode,
                  });
                  const itemCanSf = item.canStarForce ?? itemCaps.canStarForce;
                  const itemPreset = item.sfPreset ?? itemCaps.defaultSfPreset;
                  const itemDropPct = item.potentialLines.reduce(
                    (s, l) => s + (l.statKind === 'dropPct' ? l.value : 0),
                    0,
                  );
                  const itemMesoPct = item.potentialLines.reduce(
                    (s, l) => s + (l.statKind === 'mesoPct' ? l.value : 0),
                    0,
                  );
                  return (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedId(item.id)}
                      style={{
                        cursor: 'pointer',
                        backgroundColor: isSelected ? 'var(--bg-hover)' : undefined,
                      }}
                    >
                      <td style={{ textTransform: 'capitalize' }}>{item.slot}</td>
                      <td>
                        <span style={{ fontWeight: 600 }}>{item.name}</span>
                        {item.gearRole === 'drop' && (
                          <span className="badge badge-emerald" style={{ marginLeft: '6px' }}>
                            Drop/Farm
                          </span>
                        )}
                        {(item.isSpecialSkillRing ?? itemCaps.isSpecialSkillRing) && (
                          <span className="badge badge-gold" style={{ marginLeft: '6px' }}>
                            Skill Ring
                          </span>
                        )}
                        {item.isHologram && (
                          <span className="badge badge-terracotta" style={{ marginLeft: '6px' }}>
                            Temp Hologram
                          </span>
                        )}
                        {item.expiresAtIso && (
                          <span
                            className="mono"
                            style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--accent-terracotta)' }}
                            title={`Expires at ${item.expiresAtIso}`}
                          >
                            {formatUtcShort(item.expiresAtIso)}
                          </span>
                        )}
                        {item.isMapaeBadge && (
                          <span className="badge badge-gold" style={{ marginLeft: '6px' }}>
                            Mapae
                          </span>
                        )}
                      </td>
                      <td className="num">
                        {itemCanSf ? (
                          `${item.stars}★`
                        ) : (
                          <span style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>
                            No SF
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="badge">{item.potentialTier}</span>
                        {item.gearRole === 'drop' && (itemDropPct > 0 || itemMesoPct > 0) && (
                          <span className="mono" style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--accent-emerald)' }}>
                            {itemDropPct > 0 ? `+${itemDropPct}%D` : ''}
                            {itemMesoPct > 0 ? ` +${itemMesoPct}%M` : ''}
                          </span>
                        )}
                      </td>
                      <td className="num">{item.ownedSpares}</td>
                      <td>
                        {item.socketColors && item.socketColors.length > 0 ? (
                          <span className="socket-row">
                            {item.socketColors.map((sc, i) => (
                              <span
                                key={i}
                                className={`dot dot-${sc}`}
                                title={`Socket #${i + 1}: ${sc}`}
                              />
                            ))}
                          </span>
                        ) : itemCanSf && item.gearRole !== 'drop' && itemPreset !== 'auto' ? (
                          <span className="badge badge-gold" style={{ fontSize: '10.5px' }}>
                            {itemPreset === 'full_safeguard_m4'
                              ? 'M4 Safe'
                              : itemPreset === 'safe_step_m3_m4'
                                ? 'M3→M4'
                                : itemPreset === 'safeguard_15_17'
                                  ? 'SG 15–17'
                                  : itemPreset === 'no_safeguard'
                                    ? 'Raw M1'
                                    : 'Custom SF'}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--ink-muted)', fontSize: '11.5px' }}>
                            Lv.{item.itemLevel}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          title={`Remove ${item.name}`}
                          aria-label={`Remove ${item.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveItem(item.id);
                          }}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Right Column: Selected Item Inspector + Stat Reconciliation + JSON */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {selectedItem && (
          <section className="surface-panel" aria-label="Selected Equipment Editor">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">{selectedItem.name}</h2>
                <p className="panel-subtitle">
                  {selectedItem.slot.toUpperCase()} · Lv.{selectedItem.itemLevel}
                  {selectedCaps?.reason ? ` · ${selectedCaps.reason}` : ''}
                </p>
              </div>
              <button
                id="btn-delete-selected-item"
                type="button"
                className="btn btn-sm"
                style={{ color: 'var(--accent-terracotta)' }}
                onClick={() => handleRemoveItem(selectedItem.id)}
              >
                Delete Item
              </button>
            </div>

            <div className="field-row">
              {isDropMesoEligibleSlot(selectedItem.slot) && (
                <div className="field">
                  <label htmlFor="edit-gear-role">Gear Role</label>
                  <select
                    id="edit-gear-role"
                    className="select"
                    value={selectedItem.gearRole ?? 'damage'}
                    onChange={(e) =>
                      updateItem({ gearRole: e.target.value as EquipmentRole })
                    }
                  >
                    <option value="damage">Bossing (Damage)</option>
                    <option value="drop">Drop / Farm</option>
                  </select>
                </div>
              )}
              <div className="field">
                <label htmlFor="edit-stars">Stars</label>
                <input
                  id="edit-stars"
                  type="number"
                  min={0}
                  max={30}
                  disabled={!effectiveCanSf}
                  className="input input-num"
                  value={effectiveCanSf ? selectedItem.stars : 0}
                  onChange={(e) =>
                    updateItem({
                      stars: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="edit-spares">Owned Spares</label>
                <input
                  id="edit-spares"
                  type="number"
                  min={0}
                  className="input input-num"
                  value={selectedItem.ownedSpares}
                  onChange={(e) =>
                    updateItem({
                      ownedSpares: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="edit-pot-tier">Potential Tier</label>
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
              <div className="field">
                <label htmlFor="edit-flame-att">Flame ATT/MATT</label>
                <input
                  id="edit-flame-att"
                  type="number"
                  className="input input-num"
                  value={selectedItem.flameAttack}
                  onChange={(e) =>
                    updateItem({ flameAttack: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="edit-expires-utc">Expires (UTC)</label>
                <input
                  id="edit-expires-utc"
                  type="datetime-local"
                  className="input"
                  value={selectedItem.expiresAtIso ? selectedItem.expiresAtIso.slice(0, 16) : ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    updateItem({
                      expiresAtIso: v ? `${v}:00Z` : undefined,
                      isHologram: v ? true : selectedItem.isHologram,
                    });
                  }}
                />
              </div>
              <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
                <input
                  id="chk-can-starforce"
                  type="checkbox"
                  checked={effectiveCanSf}
                  onChange={(e) =>
                    updateItem({
                      canStarForce: e.target.checked,
                      stars: e.target.checked ? selectedItem.stars : 0,
                    })
                  }
                />
                Starforceable
              </label>
              <label className="checkbox-label" style={{ alignSelf: 'flex-end' }}>
                <input
                  id="chk-temp-hologram"
                  type="checkbox"
                  checked={Boolean(selectedItem.isHologram)}
                  onChange={(e) =>
                    updateItem({
                      isHologram: e.target.checked,
                      expiresAtIso: e.target.checked ? selectedItem.expiresAtIso : undefined,
                    })
                  }
                />
                Temp Hologram
              </label>
            </div>

            {effectiveCanSf &&
              !selectedItem.isHologram &&
              !(selectedItem.isSpecialSkillRing ?? selectedCaps?.isSpecialSkillRing) &&
              selectedItem.gearRole !== 'drop' && (
                <>
                  <div className="divider" />
                  <div className="field-row">
                    <div className="field" style={{ flex: '1 1 220px' }}>
                      <label htmlFor="edit-sf-preset">
                        SF Safeguard Preset
                        {selectedItem.sfPreset === undefined && selectedCaps && (
                          <span style={{ color: 'var(--ink-muted)', marginLeft: '6px' }}>
                            (default: {selectedCaps.defaultSfPreset})
                          </span>
                        )}
                      </label>
                      <select
                        id="edit-sf-preset"
                        className="select"
                        value={effectiveSfPreset}
                        onChange={(e) =>
                          updateItem({ sfPreset: e.target.value as StarForcePresetId })
                        }
                      >
                        {SF_PRESETS.map((pid) => (
                          <option key={pid} value={pid}>
                            {STARFORCE_PRESET_LABELS[pid]}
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
                        {SPARE_CATEGORIES.map((sc) => (
                          <option key={sc} value={sc}>
                            {sc}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {effectiveSfPreset === 'custom' && (
                    <div className="field-row" style={{ marginTop: '8px' }}>
                      {[15, 16, 17, 18, 19, 20, 21].map((star) => (
                        <div key={star} className="field">
                          <label htmlFor={`custom-mode-${star}`}>{star}★</label>
                          <select
                            id={`custom-mode-${star}`}
                            className="select"
                            value={selectedItem.sfCustomModes?.[star] ?? 1}
                            onChange={(e) =>
                              updateItem({
                                sfCustomModes: {
                                  ...selectedItem.sfCustomModes,
                                  [star]: Number(e.target.value) as EnhancementMode,
                                },
                              })
                            }
                          >
                            <option value={1}>M1</option>
                            <option value={2}>M2</option>
                            <option value={3}>M3</option>
                            <option value={4}>M4</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

            <div className="divider" />
            <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
              <strong>Potential Lines:</strong>{' '}
              {selectedItem.potentialLines.length > 0
                ? selectedItem.potentialLines
                    .map((l) => l.label ?? `${l.statKind}+${l.value}`)
                    .join(' · ')
                : 'None'}
            </div>
            {isDropMesoEligibleSlot(selectedItem.slot) &&
              selectedItem.gearRole === 'drop' && (
                <div className="field-row" style={{ marginTop: '8px', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={selectedItem.potentialLines.length >= 3}
                    onClick={() => handleQuickAddPotLine('dropPct')}
                  >
                    +20% Drop
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={selectedItem.potentialLines.length >= 3}
                    onClick={() => handleQuickAddPotLine('mesoPct')}
                  >
                    +20% Meso
                  </button>
                  {selectedItem.potentialLines.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => updateItem({ potentialLines: [] })}
                    >
                      Clear Pots
                    </button>
                  )}
                </div>
              )}
            {selectedItem.equipSkills && selectedItem.equipSkills.length > 0 && (
              <div style={{ fontSize: '12px', color: 'var(--accent-gold)', marginTop: '6px' }}>
                <strong>Equip Skills:</strong> {selectedItem.equipSkills.join(' · ')}
              </div>
            )}
          </section>
        )}

        {/* Stat Reconciliation & Baseline Calibration */}
        <section className="surface-panel" aria-label="Stat Window Baseline Calibration">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Stat Window &amp; Calibration</h2>
              <p className="panel-subtitle">
                Calibration factor:{' '}
                <span className="mono">{reconciled.calibrationFactor.toFixed(4)}</span>
              </p>
            </div>
          </div>

          <div className="field-row" style={{ marginBottom: '10px' }}>
            <div className="field">
              <label htmlFor="obs-cp">Observed Combat Power</label>
              <input
                id="obs-cp"
                type="number"
                className="input input-num"
                value={charState.observedStats?.combatPower ?? 0}
                onChange={(e) =>
                  onUpdateChar({
                    ...charState,
                    observedStats: {
                      ...charState.observedStats,
                      combatPower: Number(e.target.value) || 0,
                    },
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="obs-boss">Observed Boss%</label>
              <input
                id="obs-boss"
                type="number"
                className="input input-num"
                value={charState.observedStats?.bossDamagePct ?? 0}
                onChange={(e) =>
                  onUpdateChar({
                    ...charState,
                    observedStats: {
                      ...charState.observedStats,
                      bossDamagePct: Number(e.target.value) || 0,
                    },
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="obs-ied">Observed IED%</label>
              <input
                id="obs-ied"
                type="number"
                step="0.1"
                className="input input-num"
                value={charState.observedStats?.iedPct ?? 0}
                onChange={(e) =>
                  onUpdateChar({
                    ...charState,
                    observedStats: {
                      ...charState.observedStats,
                      iedPct: Number(e.target.value) || 0,
                    },
                  })
                }
              />
            </div>
          </div>

          <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }} className="mono">
            Computed {primaryStat}:{' '}
            {Math.round(reconciled.evaluation.statBreakdown.byStat[primaryStat]).toLocaleString()} ·
            Boss Δ: {reconciled.baselineOffset.bossDmgDelta.toFixed(1)}% ·
            IED Δ: {reconciled.baselineOffset.iedDeltaPct.toFixed(2)}%
          </div>
        </section>

        {/* Character Roster & JSON Backup */}
        <section className="surface-panel" aria-label="Character Profiles & JSON Import">
          <div className="panel-header">
            <h2 className="panel-title">Characters &amp; JSON Import/Export</h2>
          </div>

          <div className="field-row" style={{ marginBottom: '12px' }}>
            <div className="field">
              <label htmlFor="new-char-name">New Profile Name</label>
              <input
                id="new-char-name"
                type="text"
                className="input"
                value={newCharName}
                onChange={(e) => setNewCharName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="new-char-class">Class</label>
              <select
                id="new-char-class"
                className="select"
                value={newCharClass}
                onChange={(e) => setNewCharClass(e.target.value)}
              >
                {Object.values(CLASS_REGISTRY).map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} ({cls.primaryStats.join('/')})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="new-char-world">Server</label>
              <select
                id="new-char-world"
                className="select"
                value={newCharMode}
                onChange={(e) =>
                  setNewCharMode(e.target.value as 'quanah' | 'heroic')
                }
              >
                <option value="heroic">GMS Heroic</option>
                <option value="quanah">Quanah</option>
              </select>
            </div>
            <label className="checkbox-label">
              <input
                id="chk-start-empty-gear"
                type="checkbox"
                checked={startEmptyProfile}
                onChange={(e) => setStartEmptyProfile(e.target.checked)}
              />
              Start with empty gear (for Stream Capture)
            </label>
            <button type="button" className="btn" onClick={handleCreateCharacter}>
              Add Profile
            </button>
          </div>

          <div className="field-row" style={{ marginBottom: '8px' }}>
            <button type="button" className="btn" onClick={handleExport}>
              Export JSON
            </button>
            <button type="button" className="btn" onClick={handleImport}>
              Import JSON
            </button>
            {jsonMsg && (
              <span style={{ fontSize: '12px', color: 'var(--accent-gold)' }}>
                {jsonMsg}
              </span>
            )}
          </div>
          <textarea
            aria-label="Character JSON Data"
            className="input mono"
            rows={4}
            style={{ width: '100%', resize: 'vertical', fontSize: '11px' }}
            placeholder="Paste exported CharacterState JSON here..."
            value={jsonBuffer}
            onChange={(e) => setJsonBuffer(e.target.value)}
          />
        </section>
      </div>
    </div>
  );
}
