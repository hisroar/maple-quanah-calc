import { useMemo, useState } from 'react';
import type { CubeType, EquipSlot, FlameType, PotentialTier } from '@maple-opt/rate-data';
import {
  computePotentialEventProb,
  computeStarForcePareto,
  computeTierUpCost,
  evaluateFlameDistribution,
  optimizeStarForceModes,
  simulateStarForceMonteCarlo,
} from '@maple-opt/prob-core';
import { quanahRuleset } from '@maple-opt/quanah-rules';
import { heroicRuleset } from '@maple-opt/heroic-rules';
import type { ServerMode } from '@maple-opt/optimizer';
import { formatCurrency } from './format.ts';

export interface CalculatorsLabViewProps {
  readonly serverMode: ServerMode;
}

export function CalculatorsLabView({ serverMode }: CalculatorsLabViewProps) {
  const isQuanah = serverMode === 'quanah';
  const ruleset = isQuanah ? quanahRuleset : heroicRuleset;
  const currency = isQuanah ? 'quanah_crystal' : 'meso';

  // Star Force lab state
  const [sfLevel, setSfLevel] = useState(200);
  const [sfFrom, setSfFrom] = useState(0);
  const [sfTo, setSfTo] = useState(22);
  const [sfSpareVal, setSfSpareVal] = useState(isQuanah ? 1500 : 2_000_000_000);

  // Potential lab state
  const [potSlot, setPotSlot] = useState<EquipSlot>('ring');
  const [potTier, setPotTier] = useState<PotentialTier>('legendary');
  const [potCube, setPotCube] = useState<CubeType>(isQuanah ? 'quanah_qc' : 'bright');

  // Flame lab state
  const [flSlot, setFlSlot] = useState<'armor' | 'weapon'>('armor');
  const [flLv, setFlLv] = useState(200);
  const [flAdv, setFlAdv] = useState(true);
  const [flType, setFlType] = useState<FlameType>(isQuanah ? 'quanah_qc' : 'eternal');

  const sfResults = useMemo(() => {
    const safeTo = Math.max(sfFrom + 1, Math.min(30, sfTo));
    const opt = optimizeStarForceModes(ruleset, {
      itemLevel: sfLevel,
      currentStar: sfFrom,
      targetStar: safeTo,
      spareValue: sfSpareVal,
    });
    const pareto = computeStarForcePareto(ruleset, {
      itemLevel: sfLevel,
      currentStar: sfFrom,
      targetStar: safeTo,
    });
    const mc = simulateStarForceMonteCarlo(
      ruleset,
      {
        itemLevel: sfLevel,
        currentStar: sfFrom,
        targetStar: safeTo,
        modesByStar: opt.policy,
      },
      { trials: 5000, seed: 42 },
    );
    return { opt, pareto, mc };
  }, [ruleset, sfLevel, sfFrom, sfTo, sfSpareVal]);

  const potStats = useMemo(() => {
    const activeCube: CubeType = isQuanah
      ? 'quanah_qc'
      : potCube === 'quanah_qc'
        ? 'bright'
        : potCube;
    const cfg = ruleset.getCubeConfig(activeCube);
    const tierUp = computeTierUpCost(ruleset, 'rare', potTier, { cubeType: activeCube });
    const twoLineStat = computePotentialEventProb(
      potSlot,
      potTier,
      200,
      cfg,
      (lines) =>
        lines.filter(
          (l) =>
            l.statKind === 'strPct' ||
            l.statKind === 'dexPct' ||
            l.statKind === 'attPct' ||
            l.statKind === 'bossDmgPct',
        ).length >= 2,
    );
    const twoLineMesoDrop = computePotentialEventProb(
      potSlot,
      potTier,
      200,
      cfg,
      (lines) =>
        lines.filter((l) => l.statKind === 'mesoPct' || l.statKind === 'dropPct')
          .length >= 2,
    );
    return { cfg, tierUp, twoLineStat, twoLineMesoDrop };
  }, [ruleset, isQuanah, potSlot, potTier, potCube]);

  const flameDist = useMemo(() => {
    return evaluateFlameDistribution(ruleset, {
      slot: flSlot,
      itemLevel: flLv,
      baseWeaponAttack: flSlot === 'weapon' ? 353 : undefined,
      isFlameAdvantaged: flAdv,
      flameType: isQuanah ? 'quanah_qc' : flType,
      scoreQuantizationScale: flSlot === 'weapon' ? 2 : 10,
      scoreLine(opt, _t, val) {
        if (opt.id === 'str') return val;
        if (opt.id === 'str_dex' || opt.id === 'str_int' || opt.id === 'str_luk')
          return val * 1.1;
        if (opt.id === 'dex' || opt.id === 'dex_int' || opt.id === 'dex_luk')
          return val * 0.1;
        if (opt.id === 'att') return val * 4;
        if (opt.id === 'all_stat_pct') return val * 15;
        if (opt.id === 'boss_dmg_pct' || opt.id === 'dmg_pct') return val * 8;
        return 0;
      },
    });
  }, [ruleset, isQuanah, flSlot, flLv, flAdv, flType]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Star Force Markov + Mode DP Lab */}
      <section className="surface-panel" aria-label="Star Force Markov and Enhancement Mode Calculator">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              Star Force Markov, DP Mode Policy &amp; Risk Lab ({ruleset.label})
            </h2>
            <p className="panel-subtitle">
              Exact absorbing Markov solver paired with 5,000-trial seeded Monte Carlo
            </p>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="lab-sf-lv">Item Lv</label>
              <input
                id="lab-sf-lv"
                type="number"
                className="input input-num"
                value={sfLevel}
                onChange={(e) => setSfLevel(Number(e.target.value) || 200)}
              />
            </div>
            <div className="field">
              <label htmlFor="lab-sf-from">From ★</label>
              <input
                id="lab-sf-from"
                type="number"
                min={0}
                max={29}
                className="input input-num"
                value={sfFrom}
                onChange={(e) => setSfFrom(Math.max(0, Math.min(29, Number(e.target.value) || 0)))}
              />
            </div>
            <div className="field">
              <label htmlFor="lab-sf-to">To ★</label>
              <input
                id="lab-sf-to"
                type="number"
                min={1}
                max={30}
                className="input input-num"
                value={sfTo}
                onChange={(e) => setSfTo(Math.max(1, Math.min(30, Number(e.target.value) || 22)))}
              />
            </div>
            <div className="field">
              <label htmlFor="lab-sf-spare">Spare Value ({currency})</label>
              <input
                id="lab-sf-spare"
                type="number"
                className="input input-num"
                value={sfSpareVal}
                onChange={(e) => setSfSpareVal(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          </div>
        </div>

        <div className="kpi-strip" style={{ marginBottom: '12px' }}>
          <div className="kpi-card">
            <span className="kpi-label">DP Optimal E[Cost]</span>
            <span className="kpi-value">
              {formatCurrency(sfResults.opt.expectedCost, currency)}
            </span>
            <span className="kpi-meta">
              {sfResults.opt.expectedAttempts.toFixed(1)} avg attempts
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Expected Booms</span>
            <span className="kpi-value">{sfResults.opt.expectedBooms.toFixed(4)}</span>
            <span className="kpi-meta">
              Zero-boom chance: {(sfResults.opt.zeroBoomProbability * 100).toFixed(2)}%
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">MC P50 / P90 Cost</span>
            <span className="kpi-value">
              {formatCurrency(sfResults.mc.p50Cost, currency)} /{' '}
              {formatCurrency(sfResults.mc.p90Cost, currency)}
            </span>
            <span className="kpi-meta">
              P99 worst-case: {formatCurrency(sfResults.mc.p99Cost, currency)}
            </span>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>15–21★ Pareto Policy</th>
                <th className="num">E[Cost]</th>
                <th className="num">E[Booms]</th>
                <th className="num">0-Boom %</th>
                <th className="num">Optimal For Spare Value Range</th>
              </tr>
            </thead>
            <tbody>
              {sfResults.pareto.map((pt, idx) => (
                <tr key={idx}>
                  <td className="mono">
                    [{[15, 16, 17, 18, 19, 20, 21].map((s) => pt.policy[s] ?? 1).join(',')}]
                  </td>
                  <td className="num">{formatCurrency(pt.expectedCost, currency)}</td>
                  <td className="num">{pt.expectedBooms.toFixed(4)}</td>
                  <td className="num">{(pt.zeroBoomProbability * 100).toFixed(2)}%</td>
                  <td className="num">
                    {formatCurrency(pt.minSpareValue, currency)} –{' '}
                    {Number.isFinite(pt.maxSpareValue)
                      ? formatCurrency(pt.maxSpareValue, currency)
                      : '∞'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid-2">
        {/* Potential Combinatorics */}
        <section className="surface-panel" aria-label="Potential Cube Probability Lab">
          <div className="panel-header">
            <h2 className="panel-title">Potential Exact Combinatorics</h2>
            <div className="field-row">
              <select
                aria-label="Potential Slot"
                className="select"
                value={potSlot}
                onChange={(e) => setPotSlot(e.target.value as EquipSlot)}
              >
                <option value="weapon">Weapon</option>
                <option value="emblem">Emblem</option>
                <option value="secondary">Secondary</option>
                <option value="hat">Hat</option>
                <option value="gloves">Gloves</option>
                <option value="ring">Accessory (Ring)</option>
              </select>
              <select
                aria-label="Potential Tier"
                className="select"
                value={potTier}
                onChange={(e) => setPotTier(e.target.value as PotentialTier)}
              >
                <option value="epic">Epic</option>
                <option value="unique">Unique</option>
                <option value="legendary">Legendary</option>
              </select>
              {!isQuanah && (
                <select
                  aria-label="Cube Type"
                  className="select"
                  value={potCube}
                  onChange={(e) => setPotCube(e.target.value as CubeType)}
                >
                  <option value="bright">Bright Cube</option>
                  <option value="glowing">Glowing Cube</option>
                </select>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12.5px' }}>
            <div>
              <strong>{potStats.cfg.label}:</strong>{' '}
              <span className="mono">{formatCurrency(potStats.cfg.costPerRoll, currency)}/roll</span> ·
              Prime [{potStats.cfg.primeRates.map((r) => `${(r * 100).toFixed(0)}%`).join(' / ')}]
            </div>
            <div>
              Rare → {potTier} expected tier-up:{' '}
              <strong className="mono">{potStats.tierUp.expectedRolls.toFixed(1)} rolls</strong> (
              {formatCurrency(potStats.tierUp.expectedCost, currency)})
            </div>
            <div>
              2L+ Primary Offense lines:{' '}
              <strong className="mono">
                {(potStats.twoLineStat.hitProbability * 100).toFixed(4)}%
              </strong>{' '}
              ({potStats.twoLineStat.expectedRolls.toFixed(1)} avg rolls)
            </div>
            <div>
              2L+ Meso/Drop lines:{' '}
              <strong className="mono">
                {(potStats.twoLineMesoDrop.hitProbability * 100).toFixed(4)}%
              </strong>{' '}
              (
              {Number.isFinite(potStats.twoLineMesoDrop.expectedRolls)
                ? `${potStats.twoLineMesoDrop.expectedRolls.toFixed(1)} avg rolls`
                : 'N/A for slot'}
              )
            </div>
          </div>
        </section>

        {/* Flame Exact Subset DP */}
        <section className="surface-panel" aria-label="Bonus Stat Flame Subset DP Lab">
          <div className="panel-header">
            <h2 className="panel-title">Bonus Stat (Flame) Subset DP</h2>
            <div className="field-row">
              <select
                aria-label="Flame Slot"
                className="select"
                value={flSlot}
                onChange={(e) => setFlSlot(e.target.value as 'armor' | 'weapon')}
              >
                <option value="armor">Armor / Accessory</option>
                <option value="weapon">Weapon (353 Base ATT)</option>
              </select>
              <input
                aria-label="Flame Level"
                type="number"
                className="input input-num"
                style={{ width: '74px' }}
                value={flLv}
                onChange={(e) => setFlLv(Number(e.target.value) || 200)}
              />
              {!isQuanah && (
                <select
                  aria-label="Flame Type"
                  className="select"
                  value={flType}
                  onChange={(e) => setFlType(e.target.value as FlameType)}
                >
                  <option value="eternal">Eternal</option>
                  <option value="powerful">Powerful</option>
                </select>
              )}
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={flAdv}
                  onChange={(e) => setFlAdv(e.target.checked)}
                />
                Advantaged
              </label>
            </div>
          </div>

          <div className="kpi-strip">
            <div className="kpi-card">
              <span className="kpi-label">P50 / P80 Score</span>
              <span className="kpi-value">
                {flameDist.percentiles.p50.toFixed(1)} / {flameDist.percentiles.p80.toFixed(1)}
              </span>
              <span className="kpi-meta">Exact DP ({flameDist.elapsedMs.toFixed(1)} ms)</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">P95 / P99 Score</span>
              <span className="kpi-value" style={{ color: 'var(--accent-gold)' }}>
                {flameDist.percentiles.p95.toFixed(1)} / {flameDist.percentiles.p99.toFixed(1)}
              </span>
              <span className="kpi-meta">P99.9: {flameDist.percentiles.p99_9.toFixed(1)}</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
