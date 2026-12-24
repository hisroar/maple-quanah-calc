import { useMemo, useState } from 'react';
import {
  buildBudgetRoadmap,
  formatSpareCount,
  updateSharedItemConfig,
  type CharacterState,
  type FarmRates,
  type OptimizationReport,
  type OptimizerConfig,
  type TrackSummary,
  type UpgradeCandidate,
  type UpgradeSortMetric,
  type UpgradeTrackId,
} from '@maple-opt/optimizer';
import { formatCurrency, formatHours, formatSignedPct } from './format.ts';

export interface OptimizerViewProps {
  readonly charState: CharacterState;
  readonly config: OptimizerConfig;
  readonly report: OptimizationReport;
  readonly onUpdateChar: (next: CharacterState) => void;
  readonly onUpdateConfig: (patch: Partial<OptimizerConfig>) => void;
  readonly onUpdateFarmRates: (rates: FarmRates) => void;
}

function formatEff(
  c: UpgradeCandidate,
  sortBy: UpgradeSortMetric,
  serverMode: 'quanah' | 'heroic',
): string {
  if (sortBy === 'fdPerHour') return `${c.efficiency.fdPerHour.toFixed(2)}% / hr`;
  if (c.currency === 'mapae_fragment') {
    return `${c.efficiency.fdPerMapaeFrag.toFixed(3)}% / Frag`;
  }
  if (serverMode === 'quanah') {
    return `${c.efficiency.fdPer1kQc.toFixed(3)}% / 1k QC`;
  }
  return `${c.efficiency.fdPer1BMeso.toFixed(3)}% / 1B`;
}

function formatTrackEff(
  t: TrackSummary,
  sortBy: UpgradeSortMetric,
  serverMode: 'quanah' | 'heroic',
): string {
  if (!t.bestCandidate) return 'No upgrades';
  return formatEff(t.bestCandidate, sortBy, serverMode);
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
  const sortBy = config.sortBy ?? (isQuanah ? 'fdPer1kQc' : 'fdPer1BMeso');

  const [trackFilter, setTrackFilter] = useState<'all' | UpgradeTrackId>('all');
  const [showRoadmap, setShowRoadmap] = useState(false);
  const [showFarmRates, setShowFarmRates] = useState(false);
  const [budgetAmount, setBudgetAmount] = useState<number>(isQuanah ? 30_000 : 20);
  const [budgetMode, setBudgetMode] = useState<'currency' | 'hours'>('currency');

  const eligibleCandidates = useMemo(
    () =>
      report.candidates.filter((c) => {
        if (c.blocked || c.effectiveFdGainPct <= 0.001) return false;
        if (trackFilter !== 'all' && c.trackId !== trackFilter) return false;
        return true;
      }),
    [report.candidates, trackFilter],
  );

  const roadmap = useMemo(() => {
    if (!showRoadmap) return null;
    const primaryCurrency = isQuanah ? 'quanah_crystal' : 'meso';
    const rawBudget =
      budgetMode === 'hours'
        ? Math.max(0.5, budgetAmount)
        : isQuanah
          ? Math.max(100, budgetAmount)
          : Math.max(0.1, budgetAmount) * 1e9;

    return buildBudgetRoadmap(charState, config, {
      budgetType: budgetMode === 'hours' ? 'hours' : primaryCurrency,
      budgetAmount: rawBudget,
      maxSteps: 10,
      sortBy,
    });
  }, [showRoadmap, isQuanah, budgetMode, budgetAmount, charState, config, sortBy]);

  const bestTrack = report.bestTrack;
  const runnerUpTrack = report.trackSummaries.find(
    (t) =>
      !t.isBestOverall &&
      t.bestCandidate !== null &&
      (sortBy === 'fdPerHour' || t.currency === bestTrack?.currency),
  );
  const leadRatio =
    bestTrack && runnerUpTrack && runnerUpTrack.primaryEfficiency > 0
      ? bestTrack.primaryEfficiency / runnerUpTrack.primaryEfficiency
      : null;

  const sfEvents = config.sfEvents ?? {};
  const setSfEvent = (key: keyof NonNullable<OptimizerConfig['sfEvents']>, val: boolean) => {
    onUpdateConfig({
      sfEvents: {
        ...sfEvents,
        [key]: val,
      },
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Top Controls Strip */}
      <section className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div className="field-row" style={{ alignItems: 'center' }}>
            <div className="field">
              <label htmlFor="opt-combat-ctx">Combat Context</label>
              <select
                id="opt-combat-ctx"
                className="select"
                value={
                  config.combatContext.isBoss === false
                    ? 'mob'
                    : String(config.combatContext.enemyPdrPct ?? 300)
                }
                onChange={(e) => {
                  if (e.target.value === 'mob') {
                    onUpdateConfig({ combatContext: { isBoss: false, enemyPdrPct: 0 } });
                  } else {
                    onUpdateConfig({
                      combatContext: { isBoss: true, enemyPdrPct: Number(e.target.value) },
                    });
                  }
                }}
              >
                <option value="300">Bossing · 300% PDR</option>
                <option value="380">Endgame Boss · 380% PDR</option>
                <option value="mob">Mobbing · 0% PDR</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="opt-sort-by">Rank By</label>
              <select
                id="opt-sort-by"
                className="select"
                value={sortBy}
                onChange={(e) =>
                  onUpdateConfig({ sortBy: e.target.value as UpgradeSortMetric })
                }
              >
                {isQuanah ? (
                  <>
                    <option value="fdPer1kQc">FD% per 1,000 QC (Recommended)</option>
                    <option value="fdPerHour">FD% per Farming Hour (QC + Mapae)</option>
                    <option value="fdPerMapaeFrag">FD% per Mapae Fragment</option>
                    <option value="fdGainPct">Largest Single FD% Gain</option>
                    <option value="expectedCost">Lowest Expected Cost</option>
                  </>
                ) : (
                  <>
                    <option value="fdPer1BMeso">FD% per 1B Meso (Recommended)</option>
                    <option value="fdPerHour">FD% per Farming Hour</option>
                    <option value="fdGainPct">Largest Single FD% Gain</option>
                    <option value="expectedCost">Lowest Expected Cost</option>
                  </>
                )}
              </select>
            </div>

            {!isQuanah && (
              <>
                <div className="field">
                  <label htmlFor="heroic-cubes">Cubes</label>
                  <select
                    id="heroic-cubes"
                    className="select"
                    value={config.heroicCubePreference ?? 'auto'}
                    onChange={(e) =>
                      onUpdateConfig({
                        heroicCubePreference: e.target.value as 'auto' | 'bright' | 'glowing',
                      })
                    }
                  >
                    <option value="auto">Auto (Bright / Glowing)</option>
                    <option value="bright">Bright Cubes</option>
                    <option value="glowing">Glowing Cubes</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="heroic-flames">Flames</label>
                  <select
                    id="heroic-flames"
                    className="select"
                    value={config.heroicFlameType ?? 'eternal'}
                    onChange={(e) =>
                      onUpdateConfig({
                        heroicFlameType: e.target.value as 'eternal' | 'powerful',
                      })
                    }
                  >
                    <option value="eternal">Eternal Flame</option>
                    <option value="powerful">Powerful Flame</option>
                  </select>
                </div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {isQuanah ? (
              <span
                className="badge badge-gold"
                title="Nexon removed Sunny Sunday / 30% boom reduction from Quanah in v.273"
              >
                Quanah v.273 · No SSF Boom Reduction
              </span>
            ) : (
              <>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={Boolean(sfEvents.shiningStarForce)}
                    onChange={(e) => setSfEvent('shiningStarForce', e.target.checked)}
                  />
                  Shining SF
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={Boolean(sfEvents.thirtyPctOffCost)}
                    onChange={(e) => setSfEvent('thirtyPctOffCost', e.target.checked)}
                  />
                  30% Off
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={Boolean(sfEvents.sunnySunday30PctLessBoom)}
                    onChange={(e) =>
                      setSfEvent('sunnySunday30PctLessBoom', e.target.checked)
                    }
                  />
                  -30% Boom
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={Boolean(config.dmt)}
                    onChange={(e) => onUpdateConfig({ dmt: e.target.checked })}
                  />
                  DMT
                </label>
              </>
            )}

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowFarmRates((v) => !v)}
            >
              {showFarmRates ? 'Hide Rates' : 'Farm Rates'}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${showRoadmap ? 'btn-primary' : ''}`}
              onClick={() => {
                setShowRoadmap((v) => !v);
                setBudgetAmount(isQuanah ? 30_000 : 20);
              }}
            >
              {showRoadmap ? 'Hide Budget Planner' : 'Budget Planner'}
            </button>
          </div>
        </div>

        {showFarmRates && (
          <div className="surface-elevated field-row">
            {isQuanah ? (
              <>
                <div className="field">
                  <label htmlFor="rate-qc">QC / Hour</label>
                  <input
                    id="rate-qc"
                    type="number"
                    className="input mono input-num"
                    value={config.farmRates.qcPerHour}
                    onChange={(e) =>
                      onUpdateFarmRates({
                        ...config.farmRates,
                        qcPerHour: Math.max(100, Number(e.target.value) || 7500),
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="rate-mapae">Mapae Frags / Hour</label>
                  <input
                    id="rate-mapae"
                    type="number"
                    className="input mono input-num"
                    value={config.farmRates.mapaeFragmentsPerHour}
                    onChange={(e) =>
                      onUpdateFarmRates({
                        ...config.farmRates,
                        mapaeFragmentsPerHour: Math.max(1, Number(e.target.value) || 60),
                      })
                    }
                  />
                </div>
              </>
            ) : (
              <div className="field">
                <label htmlFor="rate-meso">Meso / Hour (Billions)</label>
                <input
                  id="rate-meso"
                  type="number"
                  step="0.1"
                  className="input mono input-num"
                  value={Number((config.farmRates.mesosPerHour / 1e9).toFixed(2))}
                  onChange={(e) =>
                    onUpdateFarmRates({
                      ...config.farmRates,
                      mesosPerHour: Math.max(0.1, Number(e.target.value) || 1.2) * 1e9,
                    })
                  }
                />
              </div>
            )}
            <span className="panel-subtitle">
              Used for spare replacement weighting in Star Force DP and Farming Hour comparisons.
            </span>
          </div>
        )}
      </section>

      {/* Hero Winner Track Banner */}
      {bestTrack && bestTrack.bestCandidate ? (
        <section className="track-winner-banner">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="badge badge-emerald">★ BEST TRACK RIGHT NOW</span>
              <span style={{ fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>
                {bestTrack.label}
              </span>
              {leadRatio && leadRatio > 1.02 && runnerUpTrack && (
                <span className="badge badge-gold mono">
                  {leadRatio.toFixed(2)}× more efficient than {runnerUpTrack.label}
                </span>
              )}
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--ink-primary)' }}>
              <strong>{bestTrack.bestCandidate.itemName}</strong> —{' '}
              {bestTrack.bestCandidate.title}{' '}
              <span className="panel-subtitle">({bestTrack.bestCandidate.detail})</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 2 }}>
              <span className="badge badge-emerald mono">
                {formatSignedPct(bestTrack.bestCandidate.effectiveFdGainPct, 2)} FD
              </span>
              <span className="badge mono">
                E[Cost]: {formatCurrency(bestTrack.bestCandidate.expectedCost, bestTrack.bestCandidate.currency)}
              </span>
              <span className="badge badge-gold mono">
                {formatEff(bestTrack.bestCandidate, sortBy, charState.serverMode)}
              </span>
              {bestTrack.bestCandidate.expectedBooms > 0 && (
                <span className="badge badge-terracotta mono">
                  E[Booms]: {bestTrack.bestCandidate.expectedBooms.toFixed(2)}
                </span>
              )}
              {bestTrack.bestCandidate.system === 'starforce' &&
                bestTrack.bestCandidate.survivalProbability !== undefined && (
                  <span
                    className={`badge mono ${
                      bestTrack.bestCandidate.survivalProbability >= 0.9 - 1e-9
                        ? 'badge-emerald'
                        : 'badge-gold'
                    }`}
                  >
                    {bestTrack.bestCandidate.sparesCount === 'infinite'
                      ? '∞ Spares'
                      : `${(bestTrack.bestCandidate.survivalProbability * 100).toFixed(0)}% ≤ ${formatSpareCount(bestTrack.bestCandidate.sparesCount ?? bestTrack.bestCandidate.sparesOwned)} sp`}
                  </span>
                )}
              <span className="badge">{bestTrack.bestCandidate.recommendedModeSummary}</span>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onUpdateChar(bestTrack.bestCandidate!.apply(charState))}
          >
            Mark Upgraded &amp; Recompute
          </button>
        </section>
      ) : (
        <section className="surface-panel">
          <div className="panel-title">No eligible upgrades found</div>
          <p className="panel-subtitle">
            Add or edit your equipment on the Equipment Grid tab to evaluate Star Force, Potential, and Flame upgrades.
          </p>
        </section>
      )}

      {/* Side-by-Side Track Comparison Cards */}
      <section className="track-grid">
        {report.trackSummaries.map((track) => {
          const top = track.bestCandidate;
          const pctBar = Math.max(4, Math.min(100, Math.round(track.relativeToBest * 100)));
          return (
            <div
              key={track.trackId}
              className={`track-card ${track.isBestOverall ? 'winner' : ''}`}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <h3 className="panel-title">{track.label}</h3>
                    {track.isBestOverall && (
                      <span className="badge badge-emerald">#1 Best</span>
                    )}
                  </div>
                  <div className="panel-subtitle">{track.subtitle}</div>
                </div>
                <span className="badge mono">
                  {formatTrackEff(track, sortBy, charState.serverMode)}
                </span>
              </div>

              {track.relativeToBest > 0 && (
                <div>
                  <div className="track-meter">
                    <div className="track-meter-fill" style={{ width: `${pctBar}%` }} />
                  </div>
                  <div
                    className="panel-subtitle mono"
                    style={{ marginTop: 4, textAlign: 'right' }}
                  >
                    {pctBar}% of #1 track efficiency
                  </div>
                </div>
              )}

              {top ? (
                <div className="track-top-list">
                  {track.topCandidates.map((cand, idx) => (
                    <div key={cand.id} className="track-top-row">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontWeight: idx === 0 ? 600 : 500,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {idx + 1}. {cand.itemName} · {cand.title}
                        </div>
                        <div className="panel-subtitle mono">
                          {formatSignedPct(cand.effectiveFdGainPct, 2)} FD ·{' '}
                          {formatCurrency(cand.expectedCost, cand.currency)}
                          {cand.expectedBooms > 0
                            ? ` · ${cand.expectedBooms.toFixed(1)} booms`
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onUpdateChar(cand.apply(charState))}
                      >
                        Apply
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="panel-subtitle">No profitable upgrades remaining in this track.</div>
              )}
            </div>
          );
        })}
      </section>

      {/* Optional Dynamic Budget Roadmap */}
      {showRoadmap && roadmap && (
        <section className="surface-panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Sequential Budget Roadmap</h2>
              <div className="panel-subtitle">
                Simulates each upgrade step-by-step and recomputes your Stat Window diminishing returns after every pick.
              </div>
            </div>
            <div className="field-row" style={{ alignItems: 'center' }}>
              <div className="segmented">
                <button
                  type="button"
                  className={`seg-btn ${budgetMode === 'currency' ? 'active' : ''}`}
                  onClick={() => {
                    setBudgetMode('currency');
                    setBudgetAmount(isQuanah ? 30_000 : 20);
                  }}
                >
                  {isQuanah ? 'QC Budget' : 'Meso (B) Budget'}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${budgetMode === 'hours' ? 'active' : ''}`}
                  onClick={() => {
                    setBudgetMode('hours');
                    setBudgetAmount(10);
                  }}
                >
                  Farming Hours
                </button>
              </div>
              <input
                type="number"
                className="input mono input-num"
                value={budgetAmount}
                onChange={(e) => setBudgetAmount(Math.max(1, Number(e.target.value) || 1))}
              />
              <span className="badge badge-emerald mono">
                Total: {formatSignedPct(roadmap.cumulativeFdGainPct, 2)} FD ({roadmap.steps.length} steps)
              </span>
            </div>
          </div>

          {roadmap.steps.length > 0 ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Track</th>
                    <th>Item &amp; Upgrade</th>
                    <th className="num">Step FD%</th>
                    <th className="num">Cumul. FD%</th>
                    <th className="num">E[Cost]</th>
                    <th className="num">Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {roadmap.steps.map((st) => (
                    <tr key={st.stepNumber}>
                      <td className="mono">{st.stepNumber}</td>
                      <td>
                        <span className="badge">{st.candidate.trackId.toUpperCase()}</span>
                      </td>
                      <td>
                        <strong>{st.candidate.itemName}</strong> — {st.candidate.title}
                      </td>
                      <td className="num" style={{ color: 'var(--accent-emerald)' }}>
                        {formatSignedPct(st.candidate.effectiveFdGainPct, 2)}
                      </td>
                      <td className="num">{formatSignedPct(st.cumulativeFdGainPct, 2)}</td>
                      <td className="num">
                        {formatCurrency(st.costSpent, st.candidate.currency)}
                      </td>
                      <td className="num">{formatHours(st.hoursSpent)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="panel-subtitle">
              No upgrades fit inside this budget — try increasing your budget amount.
            </div>
          )}
        </section>
      )}

      {/* Full Ranked Upgrade Table */}
      <section className="surface-panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              All Ranked Upgrades ({eligibleCandidates.length})
            </h2>
            <div className="panel-subtitle">
              Computed in {report.elapsedMs.toFixed(0)} ms · Anchored directly to your Stat Window
            </div>
          </div>

          <div className="segmented" role="group" aria-label="Filter by Upgrade Track">
            {(
              [
                { id: 'all', label: 'All Tracks' },
                { id: 'starforce', label: 'Star Force' },
                { id: 'potential', label: 'Potential' },
                { id: 'flame', label: 'Flames' },
                ...(isQuanah ? [{ id: 'mapae' as const, label: 'Mapae' }] : []),
              ] satisfies ReadonlyArray<{ readonly id: 'all' | UpgradeTrackId; readonly label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={`seg-btn ${trackFilter === f.id ? 'active' : ''}`}
                onClick={() => setTrackFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Track</th>
                <th>Item &amp; Upgrade</th>
                <th className="num">ΔFD%</th>
                <th className="num">E[Cost]</th>
                <th className="num">P50 / P90</th>
                <th className="num">Efficiency</th>
                <th className="num">E[Booms]</th>
                <th>Strategy</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {eligibleCandidates.slice(0, 40).map((c, idx) => (
                <tr key={c.id}>
                  <td className="mono">{idx + 1}</td>
                  <td>
                    <span
                      className={`badge ${
                        c.trackId === bestTrack?.trackId ? 'badge-emerald' : ''
                      }`}
                    >
                      {c.trackId === 'starforce'
                        ? 'SF'
                        : c.trackId === 'potential'
                          ? 'POT'
                          : c.trackId === 'flame'
                            ? 'FLAME'
                            : 'MAPAE'}
                    </span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>
                      {c.itemName} · {c.title}
                    </div>
                    <div className="panel-subtitle">{c.detail}</div>
                  </td>
                  <td className="num" style={{ color: 'var(--accent-emerald)', fontWeight: 600 }}>
                    {formatSignedPct(c.effectiveFdGainPct, 2)}
                  </td>
                  <td className="num">{formatCurrency(c.expectedCost, c.currency)}</td>
                  <td className="num" style={{ color: 'var(--ink-secondary)' }}>
                    {formatCurrency(c.p50Cost, c.currency)} /{' '}
                    {formatCurrency(c.p90Cost, c.currency)}
                  </td>
                  <td className="num" style={{ color: 'var(--accent-gold)', fontWeight: 600 }}>
                    {formatEff(c, sortBy, charState.serverMode)}
                  </td>
                  <td className="num">
                    <div>
                      {c.expectedBooms > 0 ? c.expectedBooms.toFixed(2) : '0'}
                    </div>
                    {c.system === 'starforce' && c.slot !== 'account' && (
                      <div className="inline-spare-ctrl">
                        {c.sparesCount === 'infinite' ? (
                          <span
                            className="panel-subtitle mono"
                            title="Infinite spares configured"
                          >
                            ∞ sp
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="inline-spare-btn"
                              title="Decrement shared spares (e.g. after a boom)"
                              aria-label={`Decrement spares for ${c.itemName}`}
                              disabled={(c.sparesCount ?? c.sparesOwned) <= 0}
                              onClick={() => {
                                const cur =
                                  typeof c.sparesCount === 'number'
                                    ? c.sparesCount
                                    : c.sparesOwned;
                                if (cur > 0) {
                                  onUpdateChar(
                                    updateSharedItemConfig(
                                      charState,
                                      { name: c.itemName, slot: c.slot as CharacterState['equipped'][number]['slot'] },
                                      { spares: cur - 1 },
                                    ),
                                  );
                                }
                              }}
                            >
                              −
                            </button>
                            <span
                              className="panel-subtitle mono"
                              title={
                                c.survivalProbability !== undefined
                                  ? `Exact chance to finish within ${formatSpareCount(c.sparesCount ?? c.sparesOwned)} spares: ${(c.survivalProbability * 100).toFixed(1)}%`
                                  : undefined
                              }
                            >
                              {formatSpareCount(c.sparesCount ?? c.sparesOwned)}sp
                              {c.survivalProbability !== undefined
                                ? ` · ${(c.survivalProbability * 100).toFixed(0)}%`
                                : ''}
                            </span>
                            <button
                              type="button"
                              className="inline-spare-btn"
                              title="Increment shared spares"
                              aria-label={`Increment spares for ${c.itemName}`}
                              onClick={() => {
                                const cur =
                                  typeof c.sparesCount === 'number'
                                    ? c.sparesCount
                                    : c.sparesOwned;
                                onUpdateChar(
                                  updateSharedItemConfig(
                                    charState,
                                    { name: c.itemName, slot: c.slot as CharacterState['equipped'][number]['slot'] },
                                    { spares: cur + 1 },
                                  ),
                                );
                              }}
                            >
                              +
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="badge">{c.recommendedModeSummary}</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onUpdateChar(c.apply(charState))}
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
    </div>
  );
}
