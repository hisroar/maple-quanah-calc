import { useState } from 'react';
import { CLASS_REGISTRY, getClassProfile, type PotentialTier } from '@maple-opt/rate-data';
import {
  ANGELIC_BUSTER_HEROIC_PRESET,
  EREL_QUANAH_PRESET,
  type CharacterState,
  type EquipmentItem,
  type ReconciledCharacter,
} from '@maple-opt/optimizer';
import { exportCharacterJson, importCharacterJson } from '../state/storage.ts';

export interface GearInspectorViewProps {
  readonly charState: CharacterState;
  readonly reconciled: ReconciledCharacter;
  readonly onUpdateChar: (next: CharacterState) => void;
  readonly onAddCharacter: (charState: CharacterState) => void;
}

export function GearInspectorView({
  charState,
  reconciled,
  onUpdateChar,
  onAddCharacter,
}: GearInspectorViewProps) {
  const [selectedId, setSelectedId] = useState<string>(
    charState.equipped[0]?.id ?? '',
  );
  const [jsonBuffer, setJsonBuffer] = useState<string>('');
  const [jsonMsg, setJsonMsg] = useState<string>('');
  const [newCharName, setNewCharName] = useState<string>('Reboot Mule');
  const [newCharClass, setNewCharClass] = useState<string>('angelic_buster');
  const [newCharMode, setNewCharMode] = useState<'quanah' | 'heroic'>('heroic');

  const selectedItem =
    charState.equipped.find((e) => e.id === selectedId) ?? charState.equipped[0];
  const profile = getClassProfile(charState.classId);
  const primaryStat = profile.primaryStats[0] ?? 'STR';

  const updateItem = (patch: Partial<EquipmentItem>) => {
    if (!selectedItem) return;
    onUpdateChar({
      ...charState,
      equipped: charState.equipped.map((eq) =>
        eq.id === selectedItem.id ? { ...eq, ...patch } : eq,
      ),
    });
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
    });
  };

  return (
    <div className="grid-sidebar">
      {/* Equipment Matrix */}
      <section className="surface-panel" aria-label="Equipped Gear Matrix">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Equipment Matrix ({charState.equipped.length} Slots)</h2>
            <p className="panel-subtitle">Select any slot to edit stars, spares, potential, or Quanah tags</p>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Slot</th>
                <th>Equipment</th>
                <th className="num">Stars</th>
                <th>Potential</th>
                <th className="num">Spares</th>
                <th>Sockets / Notes</th>
              </tr>
            </thead>
            <tbody>
              {charState.equipped.map((item) => {
                const isSelected = selectedItem?.id === item.id;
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
                      {item.isHologram && (
                        <span className="badge badge-terracotta" style={{ marginLeft: '6px' }}>
                          Temp Hologram
                        </span>
                      )}
                      {item.isMapaeBadge && (
                        <span className="badge badge-gold" style={{ marginLeft: '6px' }}>
                          Mapae
                        </span>
                      )}
                    </td>
                    <td className="num">{item.stars}★</td>
                    <td>
                      <span className="badge">{item.potentialTier}</span>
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
                      ) : (
                        <span style={{ color: 'var(--ink-muted)', fontSize: '11.5px' }}>
                          Lv.{item.itemLevel}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
                </p>
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="edit-stars">Stars</label>
                <input
                  id="edit-stars"
                  type="number"
                  min={0}
                  max={30}
                  className="input input-num"
                  value={selectedItem.stars}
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
            </div>

            <div className="divider" />
            <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
              <strong>Potential Lines:</strong>{' '}
              {selectedItem.potentialLines.length > 0
                ? selectedItem.potentialLines
                    .map((l) => l.label ?? `${l.statKind}+${l.value}`)
                    .join(' · ')
                : 'None'}
            </div>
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
