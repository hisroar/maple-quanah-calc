import { useMemo, useState } from 'react';
import {
  STARFORCE_PRESET_LABELS,
  classifyEquipmentCapabilities,
  getClassProfile,
  type EnhancementMode,
  type StarForcePresetId,
} from '@maple-opt/rate-data';
import { getHeroicPassiveFdPct } from '@maple-opt/heroic-rules';
import {
  buildBudgetRoadmap,
  evaluateDropMesoProgression,
  type CharacterState,
  type FarmRates,
  type OptimizationReport,
  type OptimizerConfig,
  type SpareCategory,
  type UpgradeCandidate,
  type UpgradeCurrency,
  type UpgradeSortMetric,
} from '@maple-opt/optimizer';
import {
  formatCompactPower,
  formatCurrency,
  formatHours,
  formatSignedPct,
} from './format.ts';

export interface OptimizerViewProps {
  readonly charState: CharacterState;
  readonly config: OptimizerConfig;
  readonly report: OptimizationReport;
  readonly onUpdateChar: (next: CharacterState) => void;
  readonly onUpdateConfig: (next: OptimizerConfig) => void;
  readonly onUpdateFarmRates: (rates: FarmRates) => void;
}

const SF_PRESETS: readonly StarForcePresetId[] = [
  'auto',
  'full_safeguard_m4',
  'safe_step_m3_m4',
  'safeguard_15_17',
  'no_safeguard',
  'custom',
];

export function OptimizerView({
  charState,
  config,
  report,
  onUpdateChar,
  onUpdateConfig,
  onUpdateFarmRates,
}: OptimizerViewProps) {
  const isQuanah = charState.serverMode === 'quanah';
  const profile = getClassProfile(charState.classId);
  const { reconciled, candidates, blockedNotices, elapsedMs } = report;
  const eq = reconciled.equivalences;

  const [budgetType, setBudgetType] = useState<'hours' | UpgradeCurrency>('hours');
  const [budgetAmount, setBudgetAmount] = useState<number>(10);
  const [roadmapResult, setRoadmapResult] = useState(() =>
    buildBudgetRoadmap(charState, config, { budgetType: 'hours', budgetAmount: 10 }),
  );
  const [filterSystem, setFilterSystem] = useState<string>('all');
  const [editingSfItemId, setEditingSfItemId] = useState<string | null>(null);
  const [showCompleteDropDetails, setShowCompleteDropDetails] = useState(false);

  const dropReport = useMemo(
    () => evaluateDropMesoProgression(charState, config),
    [charState, config],
  );

  const activeRoadmap = useMemo(() => {
    if (
      roadmapResult.initialState === charState &&
      roadmapResult.budgetType === budgetType &&
      roadmapResult.initialBudget === budgetAmount
    ) {
      return roadmapResult;
    }
    return buildBudgetRoadmap(charState, config, { budgetType, budgetAmount });
  }, [charState, config, budgetType, budgetAmount, roadmapResult]);

  const sortBy = config.sortBy ?? 'fdPerHour';
  const visibleCandidates = useMemo(() => {
    const filtered =
      filterSystem === 'all'
        ? candidates
        : candidates.filter((c) => c.system === filterSystem);
    return filtered.slice(0, 35);
  }, [candidates, filterSystem]);

  const handleApplyCandidate = (cand: UpgradeCandidate) => {
    onUpdateChar(cand.apply(charState));
  };

  const handleRunRoadmap = () => {
    setRoadmapResult(
      buildBudgetRoadmap(charState, config, {
        budgetType,
        budgetAmount,
        sortBy,
      }),
    );
  };

  const pdrPreset =
    config.combatContext.isBoss === false
      ? 'mobbing'
      : (config.combatContext.enemyPdrPct ?? 300) >= 380
        ? 'boss_380'
        : 'boss_300';

  const setPdrPreset = (preset: string) => {
    if (preset === 'mobbing') {
      onUpdateConfig({
        ...config,
        combatContext: { isBoss: false, enemyPdrPct: 0 },
      });
    } else if (preset === 'boss_380') {
      onUpdateConfig({
        ...config,
        combatContext: { isBoss: true, enemyPdrPct: 380 },
      });
    } else {
      onUpdateConfig({
        ...config,
        combatContext: { isBoss: true, enemyPdrPct: 300 },
      });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* KPI & Stat Equivalence Strip */}
      <section className="kpi-strip" aria-label="Character Progression Summary">
        <div className="kpi-card">
          <span className="kpi-label">Calibrated Boss DPS</span>
          <span className="kpi-value">
            {formatCompactPower(reconciled.evaluation.relativeDps)}
          </span>
          <span className="kpi-meta">
            {profile.name} · Lv.{charState.level} · {profile.weaponName} ({profile.weaponMultiplier}×)
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">
            {isQuanah ? 'Hidden Quanah Skill FD%' : 'Heroic Passive FD%'}
          </span>
          <span className="kpi-value" style={{ color: 'var(--accent-emerald)' }}>
            {isQuanah
              ? `+${reconciled.hiddenQuanahFdPct.toFixed(1)}%`
              : `+${getHeroicPassiveFdPct(charState.level)}%`}
          </span>
          <span className="kpi-meta">
            {isQuanah
              ? 'Omitted from in-game Combat Power'
              : `Lv.${charState.level} Reboot multiplier active`}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Eff. {eq.primaryStat} &amp; IED</span>
          <span className="kpi-value">
            {Math.round(reconciled.evaluation.statBreakdown.byStat[eq.primaryStat]).toLocaleString()}
          </span>
          <span className="kpi-meta">
            IED {reconciled.evaluation.iedPct.toFixed(2)}% · Crit Dmg{' '}
            {(
              reconciled.snapshot.critDamagePct + profile.innateCritDmgPct
            ).toFixed(0)}
            %
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">1 {profile.attackType} / 1% CritDmg</span>
          <span className="kpi-value">
            {eq.attackInScaledPrimaryStat.toFixed(2)} /{' '}
            {eq.pctCritDamageInScaledPrimaryStat.toFixed(1)}
          </span>
          <span className="kpi-meta">Scaled {eq.primaryStat} equivalents</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">1% {profile.attackType} / 1% Boss</span>
          <span className="kpi-value">
            {eq.pctAttackInScaledPrimaryStat.toFixed(1)} /{' '}
            {eq.pctBossOrDamageInScaledPrimaryStat.toFixed(1)}
          </span>
          <span className="kpi-meta">
            +30% IED source = +{eq.fdPctPer30PctIedSource.toFixed(2)}% FD
          </span>
        </div>
      </section>

      {/* Farm Rates, Combat Context & Server Events */}
      <section className="surface-panel" aria-label="Optimization Parameters">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Economy, Events &amp; Ranking Controls</h2>
            <p className="panel-subtitle">
              Computed {candidates.length} candidates in {elapsedMs.toFixed(0)} ms
            </p>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="select-combat-ctx">Combat Context</label>
              <select
                id="select-combat-ctx"
                className="select"
                value={pdrPreset}
                onChange={(e) => setPdrPreset(e.target.value)}
              >
                <option value="boss_300">Bossing (300% PDR)</option>
                <option value="boss_380">Endgame Boss (380% PDR)</option>
                <option value="mobbing">Farming / Proving Fields (0% PDR)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="select-sort-metric">Sort Ranking By</label>
              <select
                id="select-sort-metric"
                className="select"
                value={sortBy}
                onChange={(e) =>
                  onUpdateConfig({
                    ...config,
                    sortBy: e.target.value as UpgradeSortMetric,
                  })
                }
              >
                <option value="fdPerHour">FD% per Farming Hour (Default)</option>
                {isQuanah ? (
                  <>
                    <option value="fdPer1kQc">FD% per 1,000 QC</option>
                    <option value="fdPerMapaeFrag">FD% per Mapae Fragment</option>
                  </>
                ) : (
                  <option value="fdPer1BMeso">FD% per 1B Meso</option>
                )}
                <option value="fdGainPct">Raw ΔFD% Gain</option>
                <option value="expectedCost">Lowest Expected Cost</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="select-filter-system">Filter System</label>
              <select
                id="select-filter-system"
                className="select"
                value={filterSystem}
                onChange={(e) => setFilterSystem(e.target.value)}
              >
                <option value="all">All Systems</option>
                <option value="starforce">Star Force</option>
                <option value="potential">Potential</option>
                <option value="flame">Bonus Stats (Flames)</option>
                {isQuanah && (
                  <>
                    <option value="jewel">Jewels</option>
                    <option value="equip_skill">18/18 &amp; Orbs</option>
                  </>
                )}
              </select>
            </div>
          </div>
        </div>

        <div className="field-row">
          {isQuanah ? (
            <>
              <div className="field">
                <label htmlFor="rate-qc">QC / Hour</label>
                <input
                  id="rate-qc"
                  type="number"
                  className="input input-num"
                  value={config.farmRates.qcPerHour}
                  onChange={(e) =>
                    onUpdateFarmRates({
                      ...config.farmRates,
                      qcPerHour: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="rate-mapae">Mapae Frags / Hr</label>
                <input
                  id="rate-mapae"
                  type="number"
                  className="input input-num"
                  value={config.farmRates.mapaeFragmentsPerHour}
                  onChange={(e) =>
                    onUpdateFarmRates({
                      ...config.farmRates,
                      mapaeFragmentsPerHour: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="rate-dust">Dust / Hour</label>
                <input
                  id="rate-dust"
                  type="number"
                  className="input input-num"
                  value={config.farmRates.dustPerHour}
                  onChange={(e) =>
                    onUpdateFarmRates({
                      ...config.farmRates,
                      dustPerHour: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="rate-bytes">Bytes / Hour</label>
                <input
                  id="rate-bytes"
                  type="number"
                  className="input input-num"
                  value={config.farmRates.bytesPerHour}
                  onChange={(e) =>
                    onUpdateFarmRates({
                      ...config.farmRates,
                      bytesPerHour: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                />
              </div>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={Boolean(config.sfEvents?.sunnySunday30PctLessBoom)}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      sfEvents: {
                        ...config.sfEvents,
                        sunnySunday30PctLessBoom: e.target.checked,
                      },
                    })
                  }
                />
                Sunny Sunday -30% Boom (≤21★)
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={charState.jewelsAffectedByStatPct}
                  onChange={(e) =>
                    onUpdateChar({
                      ...charState,
                      jewelsAffectedByStatPct: e.target.checked,
                    })
                  }
                />
                Jewels Scaled by %Stat
              </label>
            </>
          ) : (
            <>
              <div className="field">
                <label htmlFor="rate-mesos">Mesos / Hour (B)</label>
                <input
                  id="rate-mesos"
                  type="number"
                  step="0.1"
                  className="input input-num"
                  value={Number((config.farmRates.mesosPerHour / 1e9).toFixed(2))}
                  onChange={(e) =>
                    onUpdateFarmRates({
                      ...config.farmRates,
                      mesosPerHour: Math.max(0.05, Number(e.target.value) || 0.1) * 1e9,
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="select-heroic-cube">Cube Policy</label>
                <select
                  id="select-heroic-cube"
                  className="select"
                  value={config.heroicCubePreference ?? 'auto'}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      heroicCubePreference: e.target.value as 'auto' | 'bright' | 'glowing',
                    })
                  }
                >
                  <option value="auto">Auto (Cheaper E[Meso])</option>
                  <option value="bright">Bright Only (22M)</option>
                  <option value="glowing">Glowing Only (12M)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="select-heroic-flame">Flame Type</label>
                <select
                  id="select-heroic-flame"
                  className="select"
                  value={config.heroicFlameType ?? 'eternal'}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      heroicFlameType: e.target.value as 'eternal' | 'powerful',
                    })
                  }
                >
                  <option value="eternal">Eternal Flame</option>
                  <option value="powerful">Powerful Flame</option>
                </select>
              </div>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={Boolean(config.sfEvents?.shiningStarForce)}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      sfEvents: {
                        ...config.sfEvents,
                        shiningStarForce: e.target.checked,
                      },
                    })
                  }
                />
                Shining Star Force (-30% Cost &amp; Boom)
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={Boolean(config.sfSafeguard15To17)}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      sfSafeguard15To17: e.target.checked,
                    })
                  }
                />
                Safeguard 15–17★
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={Boolean(config.dmt)}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      dmt: e.target.checked,
                    })
                  }
                />
                Double Miracle Time (2×)
              </label>
            </>
          )}
        </div>
      </section>

      {/* Policy Guardrails (Holograms, Mapae, Special Skill Rings) */}
      {blockedNotices.length > 0 && (
        <div className="notice-banner" role="status">
          <div>
            <strong>Item Policy Guardrails:</strong>{' '}
            {blockedNotices
              .map(
                (n) =>
                  `${n.itemName} (${
                    n.category === 'hologram_temporary'
                      ? `QC blocked · expires ${n.expiresAtIso?.slice(0, 10) ?? 'soon'}`
                      : n.category === 'mapae_badge'
                        ? 'Mapae Fragments only'
                        : 'Oz skill ring · excluded'
                  })`,
              )
              .join(' · ')}
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {blockedNotices.some((n) => n.category === 'hologram_temporary') && (
              <span className="badge badge-terracotta">
                {blockedNotices.filter((n) => n.category === 'hologram_temporary').length}{' '}
                Expiring Hologram(s) Excluded
              </span>
            )}
            {blockedNotices.some((n) => n.category === 'special_skill_ring') && (
              <span className="badge badge-gold">
                {blockedNotices.filter((n) => n.category === 'special_skill_ring').length}{' '}
                Skill Ring(s) Excluded
              </span>
            )}
          </div>
        </div>
      )}

      {/* Ranked Upgrade Table */}
      <section className="surface-panel" aria-label="Ranked Upgrade Queue">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Ranked Bossing Progression Upgrades</h2>
            <p className="panel-subtitle">
              Evaluated with exact Markov chains, Subset Flame DP &amp; KMS post-DEF potential combinatorics (Drop/Farm gear excluded)
            </p>
          </div>
        </div>

        {editingSfItemId &&
          (() => {
            const editItem = charState.equipped.find((eq) => eq.id === editingSfItemId);
            if (!editItem) return null;
            const editCaps = classifyEquipmentCapabilities(editItem.name, editItem.slot, {
              isMapaeBadge: editItem.isMapaeBadge,
              isHologram: editItem.isHologram,
              serverMode: charState.serverMode,
            });
            const curPreset = editItem.sfPreset ?? editCaps.defaultSfPreset;
            const patchEditItem = (patch: Partial<typeof editItem>) => {
              onUpdateChar({
                ...charState,
                equipped: charState.equipped.map((eq) =>
                  eq.id === editItem.id ? { ...eq, ...patch } : eq,
                ),
              });
            };
            return (
              <div className="surface-elevated" style={{ marginBottom: '12px' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '8px',
                    gap: '8px',
                  }}
                >
                  <strong style={{ fontSize: '12.5px' }}>
                    SF Safeguard &amp; Spares: {editItem.name} ({editItem.stars}★)
                  </strong>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setEditingSfItemId(null)}
                  >
                    Done
                  </button>
                </div>
                <div className="field-row">
                  <div className="field" style={{ flex: '1 1 240px' }}>
                    <label htmlFor="quick-sf-preset">Safeguard Preset</label>
                    <select
                      id="quick-sf-preset"
                      className="select"
                      value={curPreset}
                      onChange={(e) =>
                        patchEditItem({ sfPreset: e.target.value as StarForcePresetId })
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
                    <label htmlFor="quick-sf-spares">Owned Spares</label>
                    <input
                      id="quick-sf-spares"
                      type="number"
                      min={0}
                      className="input input-num"
                      style={{ width: '80px' }}
                      value={editItem.ownedSpares}
                      onChange={(e) =>
                        patchEditItem({
                          ownedSpares: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="quick-sf-spare-cat">Spare Source</label>
                    <select
                      id="quick-sf-spare-cat"
                      className="select"
                      value={
                        editItem.spareCategory ?? editCaps.recommendedSpareCategory
                      }
                      onChange={(e) =>
                        patchEditItem({ spareCategory: e.target.value as SpareCategory })
                      }
                    >
                      {(
                        [
                          'default',
                          'libae',
                          'dawn',
                          'gollux',
                          'arcane',
                          'eternal',
                          'cra',
                          'pitched',
                          'mapae',
                        ] as const
                      ).map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {curPreset === 'custom' && (
                  <div className="field-row" style={{ marginTop: '8px' }}>
                    {[15, 16, 17, 18, 19, 20, 21].map((star) => (
                      <div key={star} className="field">
                        <label htmlFor={`quick-custom-mode-${star}`}>{star}★</label>
                        <select
                          id={`quick-custom-mode-${star}`}
                          className="select"
                          value={editItem.sfCustomModes?.[star] ?? 1}
                          onChange={(e) =>
                            patchEditItem({
                              sfCustomModes: {
                                ...editItem.sfCustomModes,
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
              </div>
            );
          })()}

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Item &amp; Upgrade</th>
                <th className="num">FD%</th>
                <th className="num">CP</th>
                <th className="num">E[Cost]</th>
                <th className="num">P50 / P90</th>
                <th className="num">Booms</th>
                <th className="num">Time</th>
                <th>Spares</th>
                <th>Strategy</th>
                <th>{isQuanah ? 'Leap' : 'Sys'}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleCandidates.map((c, idx) => (
                <tr key={c.id}>
                  <td className="num">{idx + 1}</td>
                  <td style={{ maxWidth: '235px' }}>
                    <div style={{ fontWeight: 600 }}>{c.itemName}</div>
                    <div style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>
                      {c.title} · {c.detail}
                    </div>
                  </td>
                  <td className="num" style={{ color: 'var(--accent-emerald)', fontWeight: 600 }}>
                    {formatSignedPct(c.fdGainPct)}
                  </td>
                  <td className="num">
                    <span>{formatSignedPct(c.cpDeltaPct)}</span>
                    {c.isCpTrap && (
                      <span
                        className="badge badge-terracotta"
                        style={{ marginLeft: '4px' }}
                        title="Displayed Combat Power drops even though true Boss FD increases"
                      >
                        CP TRAP
                      </span>
                    )}
                  </td>
                  <td className="num">{formatCurrency(c.expectedCost, c.currency)}</td>
                  <td className="num" style={{ color: 'var(--ink-secondary)' }}>
                    {formatCurrency(c.p50Cost, c.currency)} /{' '}
                    {formatCurrency(c.p90Cost, c.currency)}
                  </td>
                  <td className="num">
                    {c.expectedBooms > 0 ? c.expectedBooms.toFixed(2) : '0'}
                  </td>
                  <td className="num">{formatHours(c.farmingHours)}</td>
                  <td className="mono" style={{ fontSize: '11px' }}>
                    {c.sparesOwned} owned
                    {c.system === 'starforce' &&
                      (c.expectedBooms === 0
                        ? ' · 0 boom'
                        : c.sparesNeeded > 0
                          ? ` · need ${c.sparesNeeded}`
                          : '')}
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span
                        className={`badge ${
                          c.sfPresetUsed && c.sfPresetUsed !== 'auto'
                            ? 'badge-gold'
                            : ''
                        }`}
                        style={{ maxWidth: '130px', overflow: 'hidden', textOverflow: 'ellipsis' }}
                        title={c.recommendedModeSummary}
                      >
                        {c.recommendedModeSummary}
                      </span>
                      {c.system === 'starforce' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '1px 5px', fontSize: '10.5px' }}
                          title="Edit SF Safeguard preset & owned spares"
                          onClick={() =>
                            setEditingSfItemId((cur) =>
                              cur === c.itemId ? null : c.itemId,
                            )
                          }
                        >
                          SF
                        </button>
                      )}
                    </div>
                  </td>
                  <td>
                    {isQuanah ? (
                      <span
                        className={`badge ${
                          c.transfersOnWorldLeap ? 'badge-emerald' : 'badge-gold'
                        }`}
                      >
                        {c.transfersOnWorldLeap ? 'Transfers' : 'Quanah Only'}
                      </span>
                    ) : (
                      <span className="badge">{c.system}</span>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleApplyCandidate(c)}
                    >
                      Apply
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Drop / Meso Gear Progression Tracker (drops automatically once maxed) */}
      {dropReport.isComplete && !showCompleteDropDetails ? (
        <div className="notice-banner" role="status" aria-label="Drop and Meso Cap Reached">
          <div>
            <strong>Drop / Meso Progression Complete:</strong>{' '}
            Equipment caps reached ({dropReport.currentDropPct}% / 200% Drop
            {!isQuanah && ` · ${dropReport.currentMesoPct}% / 100% Meso`}
            {dropReport.hasGreedPendant ? ' · Greed Pendant +20% Equip Drop' : ''}).
            Tracker collapsed automatically.
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowCompleteDropDetails(true)}
          >
            Show Details
          </button>
        </div>
      ) : (
        <section className="surface-panel" aria-label="Drop and Meso Progression Tracker">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                Drop / Meso Gear Progression ({dropReport.equippedDropCount}/
                {dropReport.maxAccessorySlots} Slots)
              </h2>
              <p className="panel-subtitle">
                {isQuanah
                  ? 'Quanah prioritizes Equipment Item Drop Rate (200% equip cap) while excluding Drop gear from Bossing FD'
                  : 'Heroic weighs Mesos Obtained (100% cap) & Item Drop Rate (200% cap) with Bright vs Glowing Cube optimization'}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span
                className={`badge ${
                  dropReport.currentDropPct >= 200 ? 'badge-emerald' : 'badge-gold'
                }`}
              >
                Drop: {dropReport.currentDropPct}% / {dropReport.maxDropPct}%
              </span>
              {!isQuanah && (
                <span
                  className={`badge ${
                    dropReport.currentMesoPct >= 100 ? 'badge-emerald' : 'badge-gold'
                  }`}
                >
                  Meso: {dropReport.currentMesoPct}% / {dropReport.maxMesoPct}%
                </span>
              )}
              {dropReport.hasGreedPendant && (
                <span className="badge badge-emerald">Greed Pendant (+20% Equip Drop)</span>
              )}
              {dropReport.isComplete && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowCompleteDropDetails(false)}
                >
                  Collapse
                </button>
              )}
            </div>
          </div>

          {dropReport.misplacedDropItems.length > 0 && (
            <div className="notice-banner" style={{ marginBottom: '12px' }}>
              <div>
                <strong>Drop / Meso Items Currently Tagged as Bossing:</strong>{' '}
                {dropReport.misplacedDropItems.map((m) => m.name).join(', ')}
              </div>
              <button
                id="btn-move-misplaced-drop-gear"
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  const ids = new Set(dropReport.misplacedDropItems.map((m) => m.id));
                  onUpdateChar({
                    ...charState,
                    equipped: charState.equipped.map((eq) =>
                      ids.has(eq.id) ? { ...eq, gearRole: 'drop' } : eq,
                    ),
                  });
                }}
              >
                Move to Drop/Farm Gear ({dropReport.misplacedDropItems.length})
              </button>
            </div>
          )}

          {dropReport.equippedDropCount === 0 ? (
            <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
              No accessories tagged as <strong>Drop / Farm</strong> yet. Tag Drop/Meso rings, pendants, face, eye, or earrings in{' '}
              <strong>Gear &amp; Stats</strong> or <strong>Stream Capture</strong> (keep separate Bossing accessories for your Bossing tracker).
            </p>
          ) : dropReport.candidates.length > 0 ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Accessory</th>
                    <th>Goal</th>
                    <th className="num">+Rates</th>
                    <th>Cube</th>
                    <th className="num">E[Cost]</th>
                    <th className="num">P50 / P90</th>
                    <th className="num">E[Rolls]</th>
                    <th className="num">Time</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {dropReport.candidates.map((dc) => (
                    <tr key={dc.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{dc.itemName}</div>
                        <div style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>
                          {dc.slot === 'new_slot' ? 'unfilled slot' : dc.slot}
                        </div>
                      </td>
                      <td style={{ maxWidth: '240px' }}>
                        <div>{dc.title}</div>
                        <div style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>
                          {dc.detail}
                        </div>
                        {dc.warningNote && (
                          <span
                            className={`badge ${
                              dc.isDoubleLine ? 'badge-terracotta' : 'badge-gold'
                            }`}
                            style={{ marginTop: '4px' }}
                          >
                            {dc.warningNote}
                          </span>
                        )}
                      </td>
                      <td className="num" style={{ color: 'var(--accent-emerald)', fontWeight: 600 }}>
                        {dc.addedDropPct > 0 ? `+${dc.addedDropPct}% Drop` : ''}
                        {dc.addedMesoPct > 0
                          ? `${dc.addedDropPct > 0 ? ' · ' : ''}+${dc.addedMesoPct}% Meso`
                          : ''}
                      </td>
                      <td>
                        <span className="badge">{dc.cubeName}</span>
                      </td>
                      <td className="num">{formatCurrency(dc.expectedCost, dc.currency)}</td>
                      <td className="num" style={{ color: 'var(--ink-secondary)' }}>
                        {formatCurrency(dc.p50Cost, dc.currency)} /{' '}
                        {formatCurrency(dc.p90Cost, dc.currency)}
                      </td>
                      <td className="num">{dc.expectedRolls.toFixed(1)}</td>
                      <td className="num">{formatHours(dc.farmingHours)}</td>
                      <td>
                        {dc.apply && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onUpdateChar(dc.apply!(charState))}
                          >
                            Apply
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
              All tagged drop accessories are Lv.&lt;71, non-pottable, or already 2L+. Add remaining empty slots ({dropReport.missingSlotLabels.join(', ')}) to push toward caps.
            </p>
          )}
        </section>
      )}

      {/* Dynamic Budget Roadmap */}
      <section className="surface-panel" aria-label="Dynamic Multi-Step Budget Roadmap">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Dynamic Budget Roadmap</h2>
            <p className="panel-subtitle">
              Recomputes full character stats &amp; diminishing returns after each simulated step
            </p>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="roadmap-budget-type">Budget Unit</label>
              <select
                id="roadmap-budget-type"
                className="select"
                value={budgetType}
                onChange={(e) =>
                  setBudgetType(e.target.value as 'hours' | UpgradeCurrency)
                }
              >
                <option value="hours">Farming Hours</option>
                {isQuanah ? (
                  <>
                    <option value="quanah_crystal">Quanah Crystals (QC)</option>
                    <option value="mapae_fragment">Mapae Fragments</option>
                    <option value="dust">Jewel Dust</option>
                    <option value="bytes">Bytes</option>
                  </>
                ) : (
                  <option value="meso">Mesos</option>
                )}
              </select>
            </div>
            <div className="field">
              <label htmlFor="roadmap-budget-input">Amount</label>
              <input
                id="roadmap-budget-input"
                type="number"
                className="input input-num"
                value={budgetAmount}
                onChange={(e) =>
                  setBudgetAmount(Math.max(1, Number(e.target.value) || 0))
                }
              />
            </div>
            <button
              id="roadmap-run-btn"
              type="button"
              className="btn btn-primary"
              onClick={handleRunRoadmap}
            >
              Simulate Path
            </button>
          </div>
        </div>

        <div className="surface-elevated" style={{ marginBottom: '12px', display: 'flex', flexWrap: 'wrap', gap: '18px' }}>
          <span>
            Steps Selected: <strong className="mono">{activeRoadmap.steps.length}</strong>
          </span>
          <span>
            Cumulative True FD Gain:{' '}
            <strong className="mono" style={{ color: 'var(--accent-emerald)' }}>
              {formatSignedPct(activeRoadmap.cumulativeFdGainPct)}
            </strong>
          </span>
          <span>
            Simulated Farming Time:{' '}
            <strong className="mono">{formatHours(activeRoadmap.totalHoursSpent)}</strong>
          </span>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Step</th>
                <th>Item</th>
                <th>Upgrade Action</th>
                <th className="num">Step Cost</th>
                <th className="num">Step Hours</th>
                <th className="num">Cumulative FD%</th>
              </tr>
            </thead>
            <tbody>
              {activeRoadmap.steps.map((s) => (
                <tr key={s.stepNumber}>
                  <td className="num">{s.stepNumber}</td>
                  <td>{s.candidate.itemName}</td>
                  <td>{s.candidate.title}</td>
                  <td className="num">
                    {formatCurrency(s.costSpent, s.candidate.currency)}
                  </td>
                  <td className="num">{formatHours(s.hoursSpent)}</td>
                  <td className="num" style={{ color: 'var(--accent-emerald)' }}>
                    {formatSignedPct(s.cumulativeFdGainPct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
