import { useMemo, useState } from 'react';
import { getClassProfile } from '@maple-opt/rate-data';
import { getHeroicPassiveFdPct } from '@maple-opt/heroic-rules';
import {
  buildBudgetRoadmap,
  type CharacterState,
  type FarmRates,
  type OptimizationReport,
  type OptimizerConfig,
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

      {/* Hologram Expiry & Mapae Enforcement Notices */}
      {isQuanah && blockedNotices.length > 0 && (
        <div className="notice-banner" role="status">
          <div>
            <strong>Quanah Policy Guardrails:</strong>{' '}
            {blockedNotices
              .map(
                (n) =>
                  `${n.itemName} (${
                    n.category === 'hologram_temporary'
                      ? `QC blocked · expires ${n.expiresAtIso?.slice(0, 10) ?? 'soon'}`
                      : 'Mapae Fragments only'
                  })`,
              )
              .join(' · ')}
          </div>
          <span className="badge badge-terracotta">
            {blockedNotices.filter((n) => n.category === 'hologram_temporary').length} Expiring Hologram(s) Excluded from QC
          </span>
        </div>
      )}

      {/* Ranked Upgrade Table */}
      <section className="surface-panel" aria-label="Ranked Upgrade Queue">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Ranked Progression Upgrades</h2>
            <p className="panel-subtitle">
              Evaluated with exact Markov chains, Subset Flame DP &amp; KMS post-DEF potential combinatorics
            </p>
          </div>
        </div>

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
                  <td className="mono">
                    {c.sparesOwned}/{c.sparesNeeded}
                  </td>
                  <td>
                    <span
                      className="badge"
                      style={{ maxWidth: '130px', overflow: 'hidden', textOverflow: 'ellipsis' }}
                      title={c.recommendedModeSummary}
                    >
                      {c.recommendedModeSummary}
                    </span>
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
