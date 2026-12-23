import { useState } from 'react';
import {
  BOW_TIER_PRESETS,
  CLASS_REGISTRY,
  getClassProfile,
  inferBowBaseAttack,
} from '@maple-opt/rate-data';
import {
  EREL_SUSTAINED_COMBAT_BUFFS,
  type CombatBuffsConfig,
  type StatWindowInput,
} from '@maple-opt/damage-core';
import {
  ANGELIC_BUSTER_HEROIC_PRESET,
  EREL_QUANAH_PRESET,
  resolveEffectiveStatWindow,
  type CharacterState,
  type ReconciledCharacter,
} from '@maple-opt/optimizer';
import { formatSignedInt, formatSignedPct } from './format.ts';

export interface StatWindowViewProps {
  readonly charState: CharacterState;
  readonly reconciled: ReconciledCharacter;
  readonly onUpdateChar: (next: CharacterState) => void;
  readonly onAddCharacter: (newChar: CharacterState) => void;
}

function numVal(raw: string, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function StatWindowView({
  charState,
  reconciled,
  onUpdateChar,
  onAddCharacter,
}: StatWindowViewProps) {
  const [showNewChar, setShowNewChar] = useState(false);
  const [newName, setNewName] = useState('New Character');
  const [newClassId, setNewClassId] = useState('erel_light');
  const [newServer, setNewServer] = useState<'quanah' | 'heroic'>(charState.serverMode);

  const profile = getClassProfile(charState.classId);
  const primaryStat = profile.primaryStats[0] ?? 'STR';
  const secondaryStat = profile.secondaryStats[0] ?? 'DEX';
  const attLabel = profile.attackType === 'MATT' ? 'MAGIC ATT' : 'ATTACK POWER';

  const effectiveSw = resolveEffectiveStatWindow(charState) ?? {
    classId: charState.classId,
    level: charState.level,
    serverMode: charState.serverMode,
    str: 4,
    dex: 4,
    int: 4,
    luk: 4,
    hp: 10_000,
    mainStatPct: 100,
    secondaryStatPct: 20,
    allStatPct: 20,
    unaffectedMainStat: 0,
    unaffectedSecondaryStat: 0,
    attack: 1000,
    attackPct: 30,
    damagePct: 50,
    bossDamagePct: 200,
    critRatePct: 100,
    critDamagePct: 60,
    iedPct: 90,
    finalDamagePct: 45,
  };

  const cpEval = reconciled.combatPowerEvaluation;
  const diag = cpEval?.diagnostics;
  const isExact = Boolean(diag?.isExactMatch);
  const eq = reconciled.equivalences;

  const equippedWeapon = charState.equipped.find(
    (e) => e.slot === 'weapon' && e.gearRole !== 'drop',
  );

  const patchSw = (patch: Partial<StatWindowInput>) => {
    onUpdateChar({
      ...charState,
      statWindow: {
        ...effectiveSw,
        ...patch,
      },
    });
  };

  const buffs: CombatBuffsConfig = effectiveSw.combatBuffs ?? {
    enabled: false,
    decentSharpEyes: true,
    guildSkills: false,
  };

  const patchBuffs = (patch: Partial<CombatBuffsConfig>) => {
    patchSw({
      combatBuffs: {
        ...buffs,
        ...patch,
      },
    });
  };

  const patchWeaponConv = (
    patch: Partial<NonNullable<StatWindowInput['weaponConversion']>>,
  ) => {
    const base = effectiveSw.weaponConversion ?? {
      itemLevel: equippedWeapon?.itemLevel ?? 200,
      stars: equippedWeapon?.stars ?? 21,
      weaponBaseAtt:
        equippedWeapon?.baseWeaponAttack ?? equippedWeapon?.baseAttack ?? 353,
      weaponSfAtt: equippedWeapon?.sfAttack ?? 0,
      weaponFlameAtt: equippedWeapon?.flameAttack ?? 0,
      isFlameAdvantaged: equippedWeapon?.isFlameAdvantaged ?? true,
      bowBaseAtt: inferBowBaseAttack(
        equippedWeapon?.name ?? 'Libae',
        equippedWeapon?.itemLevel ?? 200,
      ),
    };
    patchSw({
      weaponConversion: {
        ...base,
        ...patch,
      },
    });
  };

  const handleCreateChar = () => {
    const template =
      newServer === 'quanah' ? EREL_QUANAH_PRESET : ANGELIC_BUSTER_HEROIC_PRESET;
    onAddCharacter({
      ...template,
      id: `char-${Date.now()}`,
      name: newName.trim() || 'Character',
      serverMode: newServer,
      classId: newClassId,
      statWindow: template.statWindow
        ? { ...template.statWindow, classId: newClassId, serverMode: newServer }
        : undefined,
    });
    setShowNewChar(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Live Exact Combat Power Banner */}
      <section className={`ms-cp-banner ${isExact ? 'exact' : ''}`}>
        <div className="ms-cp-top">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, alignItems: 'baseline' }}>
            <div>
              <div className="ms-cp-label">Computed Combat Power</div>
              <div className="ms-cp-number">
                {cpEval ? cpEval.combatPower.toLocaleString() : '—'}
              </div>
            </div>

            <div>
              <div className="ms-cp-label" style={{ color: 'var(--ink-secondary)' }}>
                Observed In-Game CP
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
                <input
                  id="input-observed-cp"
                  type="number"
                  className="input mono"
                  style={{ width: 156, fontSize: 16, fontWeight: 600 }}
                  value={effectiveSw.observedCombatPower ?? ''}
                  placeholder="Enter in-game CP"
                  onChange={(e) =>
                    patchSw({
                      observedCombatPower:
                        e.target.value === '' ? undefined : Math.max(0, numVal(e.target.value)),
                    })
                  }
                />
                {diag && (
                  <span
                    className={`badge mono ${
                      diag.isExactMatch
                        ? 'badge-emerald'
                        : Math.abs(diag.pctDiff) < 0.5
                          ? 'badge-gold'
                          : 'badge-terracotta'
                    }`}
                  >
                    {diag.isExactMatch
                      ? '✓ EXACT MATCH (Diff: 0)'
                      : `Diff: ${formatSignedInt(diag.diff)} (${formatSignedPct(diag.pctDiff, 3)})`}
                  </span>
                )}
              </div>
            </div>

            <div>
              <div className="ms-cp-label" style={{ color: 'var(--ink-secondary)' }}>
                Max Damage Range Check
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <span className="mono" style={{ fontSize: 16, fontWeight: 600 }}>
                  {cpEval ? cpEval.maxDamageRange.toLocaleString() : '—'}
                </span>
                {cpEval?.maxDamageRangeDiff !== undefined && (
                  <span
                    className={`badge mono ${
                      Math.abs(cpEval.maxDamageRangeDiff) /
                        Math.max(1, effectiveSw.observedMaxDamageRange ?? 1) <
                      0.0005
                        ? 'badge-emerald'
                        : 'badge-gold'
                    }`}
                  >
                    vs {(effectiveSw.observedMaxDamageRange ?? 0).toLocaleString()} (
                    {formatSignedInt(cpEval.maxDamageRangeDiff)})
                  </span>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowNewChar((v) => !v)}
            >
              {showNewChar ? 'Close' : '+ New Character'}
            </button>
          </div>
        </div>

        {/* Formula Breakdown Strip */}
        {cpEval && (
          <div className="ms-formula-strip">
            <span className="ms-formula-term">
              <span>0.01×</span>
              {cpEval.weaponConstantRatio.toFixed(2)}
            </span>
            <span>×</span>
            <span className="ms-formula-term" title={`4×${cpEval.cpMainStat.toLocaleString()} + ${cpEval.cpSecondaryStat.toLocaleString()}`}>
              <span>Stat</span>
              {cpEval.cpStatFactor.toLocaleString()}
            </span>
            <span>×</span>
            <span
              className="ms-formula-term"
              title={`floor((${cpEval.cpRawFlatAttack.toFixed(1)} raw + ${cpEval.cpBowAttDelta} bowΔ) × ${(1 + cpEval.cpAttackPct / 100).toFixed(2)})`}
            >
              <span>ATT(Bow)</span>
              {cpEval.cpEffectiveAttack.toLocaleString()}
            </span>
            <span>×</span>
            <span className="ms-formula-term" title={`1 + (${cpEval.cpDamagePct}% + ${cpEval.cpBossDamagePct}%)`}>
              <span>Dmg+Boss</span>
              {cpEval.cpDamageMultiplier.toFixed(4)}
            </span>
            <span>×</span>
            <span className="ms-formula-term" title="CP-eligible Final Damage multiplier">
              <span>FD</span>
              {cpEval.cpFinalDamageMultiplier.toFixed(4)}
            </span>
            <span>×</span>
            <span className="ms-formula-term" title={`1.35 + ${cpEval.cpCritDamagePct.toFixed(2)}%`}>
              <span>Crit</span>
              {cpEval.cpCritMultiplier.toFixed(4)}
            </span>
          </div>
        )}

        {/* CP Diff Diagnostics when not yet at 0 */}
        {diag && !diag.isExactMatch && (
          <div className="ms-diag-bar">
            <strong style={{ color: 'var(--accent-gold)' }}>CP Diff Helper:</strong>
            <span className="mono">
              Ratio Obs/Calc = {diag.observedToComputedRatio.toFixed(5)}×
            </span>
            <span className="panel-subtitle">
              Single-term delta to hit 0:
            </span>
            <span className="badge mono">
              ATT: {diag.impliedEffectiveAttDelta >= 0 ? '+' : ''}
              {diag.impliedEffectiveAttDelta.toFixed(1)}
            </span>
            <span className="badge mono">
              {primaryStat}: {formatSignedInt(diag.impliedMainStatDelta)}
            </span>
            <span className="badge mono">
              Dmg/Boss: {formatSignedPct(diag.impliedDmgOrBossPctDelta, 2)}
            </span>
            <span className="badge mono">
              CritDmg: {formatSignedPct(diag.impliedCritDmgPctDelta, 2)}
            </span>
          </div>
        )}

        {showNewChar && (
          <div className="surface-elevated field-row">
            <div className="field">
              <label htmlFor="new-char-name">Character Name</label>
              <input
                id="new-char-name"
                className="input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="new-char-server">Server</label>
              <select
                id="new-char-server"
                className="select"
                value={newServer}
                onChange={(e) => setNewServer(e.target.value as 'quanah' | 'heroic')}
              >
                <option value="quanah">Quanah (QC · No SSF)</option>
                <option value="heroic">GMS Heroic (Meso)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="new-char-class">Class</label>
              <select
                id="new-char-class"
                className="select"
                value={newClassId}
                onChange={(e) => setNewClassId(e.target.value)}
              >
                {Object.values(CLASS_REGISTRY).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.primaryStats.join('/')})
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="btn btn-primary" onClick={handleCreateChar}>
              Create Character
            </button>
          </div>
        )}
      </section>

      {/* Main 2-Column Stat Window Layout */}
      <div className="grid-2">
        {/* Left: In-Game Stat Window Inputs */}
        <section className="ms-stat-window-card">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Character Info · Stat Window</h2>
              <div className="panel-subtitle">
                Enter the numbers shown in your in-game Stat Window. These anchor all upgrade FD% math.
              </div>
            </div>
          </div>

          <div className="field-row" style={{ marginBottom: 12 }}>
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <label htmlFor="sw-name">Character Name</label>
              <input
                id="sw-name"
                className="input"
                value={charState.name}
                onChange={(e) => onUpdateChar({ ...charState, name: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="sw-class">Job / Class</label>
              <select
                id="sw-class"
                className="select"
                value={charState.classId}
                onChange={(e) =>
                  onUpdateChar({
                    ...charState,
                    classId: e.target.value,
                    statWindow: { ...effectiveSw, classId: e.target.value },
                  })
                }
              >
                {Object.values(CLASS_REGISTRY).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.weaponName} {c.weaponMultiplier}×)
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sw-level">Level</label>
              <input
                id="sw-level"
                type="number"
                className="input mono"
                style={{ width: 78 }}
                value={charState.level}
                onChange={(e) => {
                  const lv = Math.max(1, Math.min(350, numVal(e.target.value, 260)));
                  onUpdateChar({
                    ...charState,
                    level: lv,
                    statWindow: { ...effectiveSw, level: lv },
                  });
                }}
              />
            </div>
          </div>

          <div className="ms-stat-grid">
            <div className="ms-stat-row">
              <label htmlFor="sw-str">
                STR {primaryStat === 'STR' ? '(Main)' : secondaryStat === 'STR' ? '(Sec)' : ''}
              </label>
              <input
                id="sw-str"
                type="number"
                className="input mono"
                value={effectiveSw.str}
                onChange={(e) => patchSw({ str: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-dex">
                DEX {primaryStat === 'DEX' ? '(Main)' : secondaryStat === 'DEX' ? '(Sec)' : ''}
              </label>
              <input
                id="sw-dex"
                type="number"
                className="input mono"
                value={effectiveSw.dex}
                onChange={(e) => patchSw({ dex: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-int">
                INT {primaryStat === 'INT' ? '(Main)' : secondaryStat === 'INT' ? '(Sec)' : ''}
              </label>
              <input
                id="sw-int"
                type="number"
                className="input mono"
                value={effectiveSw.int}
                onChange={(e) => patchSw({ int: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-luk">
                LUK {primaryStat === 'LUK' ? '(Main)' : secondaryStat === 'LUK' ? '(Sec)' : ''}
              </label>
              <input
                id="sw-luk"
                type="number"
                className="input mono"
                value={effectiveSw.luk}
                onChange={(e) => patchSw({ luk: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-hp">Max HP</label>
              <input
                id="sw-hp"
                type="number"
                className="input mono"
                value={effectiveSw.hp}
                onChange={(e) => patchSw({ hp: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-att">{attLabel}</label>
              <input
                id="sw-att"
                type="number"
                className="input mono"
                value={effectiveSw.attack}
                onChange={(e) => patchSw({ attack: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-dmg">DAMAGE (%)</label>
              <input
                id="sw-dmg"
                type="number"
                step="0.01"
                className="input mono"
                value={effectiveSw.damagePct}
                onChange={(e) => patchSw({ damagePct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-boss">BOSS DAMAGE (%)</label>
              <input
                id="sw-boss"
                type="number"
                step="0.01"
                className="input mono"
                value={effectiveSw.bossDamagePct}
                onChange={(e) => patchSw({ bossDamagePct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-fd">FINAL DAMAGE (%)</label>
              <input
                id="sw-fd"
                type="number"
                step="0.01"
                className="input mono"
                value={effectiveSw.finalDamagePct}
                onChange={(e) => patchSw({ finalDamagePct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-ied">IGNORE DEFENSE (%)</label>
              <input
                id="sw-ied"
                type="number"
                step="0.01"
                className="input mono"
                value={effectiveSw.iedPct}
                onChange={(e) => patchSw({ iedPct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-cr">CRITICAL RATE (%)</label>
              <input
                id="sw-cr"
                type="number"
                className="input mono"
                value={effectiveSw.critRatePct}
                onChange={(e) => patchSw({ critRatePct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-cd">CRITICAL DAMAGE (%)</label>
              <input
                id="sw-cd"
                type="number"
                step="0.01"
                className="input mono"
                value={effectiveSw.critDamagePct}
                onChange={(e) => patchSw({ critDamagePct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-range">Observed Max Range</label>
              <input
                id="sw-range"
                type="number"
                className="input mono"
                value={effectiveSw.observedMaxDamageRange ?? ''}
                placeholder="Optional check"
                onChange={(e) =>
                  patchSw({
                    observedMaxDamageRange:
                      e.target.value === '' ? undefined : numVal(e.target.value),
                  })
                }
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-cdr">CDR Hat (sec)</label>
              <input
                id="sw-cdr"
                type="number"
                className="input mono"
                value={effectiveSw.cdrHatSec ?? 0}
                onChange={(e) => patchSw({ cdrHatSec: numVal(e.target.value) })}
              />
            </div>
          </div>

          <div className="divider" />

          <h3 style={{ fontSize: 13, marginBottom: 8 }}>
            Stat Scaling Split (From Stat Hover Tooltips)
          </h3>
          <div className="panel-subtitle" style={{ marginBottom: 10 }}>
            Used to separate Flat Stat vs. %Stat vs. %All Stat (critical for accurate Quanah Flame &amp; Potential math).
          </div>

          <div className="ms-stat-grid">
            <div className="ms-stat-row">
              <label htmlFor="sw-base-main">Base {primaryStat} (Hover Applied)</label>
              <input
                id="sw-base-main"
                type="number"
                className="input mono"
                placeholder="Auto"
                value={effectiveSw.baseMainStat ?? ''}
                onChange={(e) =>
                  patchSw({
                    baseMainStat:
                      e.target.value === '' ? undefined : numVal(e.target.value),
                  })
                }
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-base-sec">Base {secondaryStat} (Hover Applied)</label>
              <input
                id="sw-base-sec"
                type="number"
                className="input mono"
                placeholder="Auto"
                value={effectiveSw.baseSecondaryStat ?? ''}
                onChange={(e) =>
                  patchSw({
                    baseSecondaryStat:
                      e.target.value === '' ? undefined : numVal(e.target.value),
                  })
                }
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-base-att">Base {profile.attackType} (Hover Applied)</label>
              <input
                id="sw-base-att"
                type="number"
                className="input mono"
                placeholder="Auto"
                value={effectiveSw.baseAttack ?? ''}
                onChange={(e) =>
                  patchSw({
                    baseAttack:
                      e.target.value === '' ? undefined : numVal(e.target.value),
                  })
                }
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-att-pct">Total {profile.attackType} %</label>
              <input
                id="sw-att-pct"
                type="number"
                className="input mono"
                value={effectiveSw.attackPct}
                onChange={(e) => patchSw({ attackPct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-main-pct">{primaryStat} % (excl. AllStat%)</label>
              <input
                id="sw-main-pct"
                type="number"
                className="input mono"
                value={effectiveSw.mainStatPct}
                onChange={(e) => patchSw({ mainStatPct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-all-pct">All Stat %</label>
              <input
                id="sw-all-pct"
                type="number"
                className="input mono"
                value={effectiveSw.allStatPct}
                onChange={(e) => patchSw({ allStatPct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-sec-pct">{secondaryStat} % (excl. AllStat%)</label>
              <input
                id="sw-sec-pct"
                type="number"
                className="input mono"
                value={effectiveSw.secondaryStatPct}
                onChange={(e) => patchSw({ secondaryStatPct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-unaf-main">Final {primaryStat} (Not Applied)</label>
              <input
                id="sw-unaf-main"
                type="number"
                className="input mono"
                value={effectiveSw.unaffectedMainStat}
                onChange={(e) => patchSw({ unaffectedMainStat: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-unaf-sec">Final {secondaryStat} (Not Applied)</label>
              <input
                id="sw-unaf-sec"
                type="number"
                className="input mono"
                value={effectiveSw.unaffectedSecondaryStat}
                onChange={(e) => patchSw({ unaffectedSecondaryStat: numVal(e.target.value) })}
              />
            </div>
          </div>
        </section>

        {/* Right: CP Skill Exclusions + Weapon Bow Conversion + Live Equivalences */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="ms-stat-window-card">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Combat Power Exclusions (Hover → Skills)</h2>
                <div className="panel-subtitle">
                  {charState.serverMode === 'quanah'
                    ? 'Enter excluded Skill lines directly from each hover tooltip. In Quanah, Erda Link, Mapae Power Module (+18% ATT / +12% CD), and Inspector Acumen COUNT in CP; Job/Link/V-Matrix passives, Quanah Buff, and Hologram Skills are excluded.'
                    : 'Enter excluded Skill / Consumable lines directly from each stat hover tooltip. Skill Base Stat is subtracted before %Stat automatically.'}
                </div>
              </div>
            </div>

            <div className="ms-stat-grid">
              <div className="ms-stat-row">
                <label htmlFor="cp-ex-main">Skill Base {primaryStat} (pre-%)</label>
                <input
                  id="cp-ex-main"
                  type="number"
                  className="input mono"
                  value={effectiveSw.excludedSkillBaseMainStat ?? 0}
                  onChange={(e) =>
                    patchSw({
                      excludedSkillBaseMainStat: numVal(e.target.value),
                      excludedSkillMainStat: undefined,
                    })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="cp-ex-sec">Skill Base {secondaryStat} (pre-%)</label>
                <input
                  id="cp-ex-sec"
                  type="number"
                  className="input mono"
                  value={effectiveSw.excludedSkillBaseSecondaryStat ?? 0}
                  onChange={(e) =>
                    patchSw({
                      excludedSkillBaseSecondaryStat: numVal(e.target.value),
                      excludedSkillSecondaryStat: undefined,
                    })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="cp-ex-att">Excluded Flat {profile.attackType}</label>
                <input
                  id="cp-ex-att"
                  type="number"
                  className="input mono"
                  value={effectiveSw.excludedSkillFlatAttack ?? 0}
                  onChange={(e) =>
                    patchSw({ excludedSkillFlatAttack: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="cp-ex-attpct">Excluded Skill {profile.attackType}%</label>
                <input
                  id="cp-ex-attpct"
                  type="number"
                  className="input mono"
                  value={effectiveSw.excludedSkillAttackPct ?? 0}
                  onChange={(e) =>
                    patchSw({ excludedSkillAttackPct: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="cp-ex-dmg">Excluded Skill Damage%</label>
                <input
                  id="cp-ex-dmg"
                  type="number"
                  step="0.1"
                  className="input mono"
                  value={effectiveSw.excludedSkillDamagePct ?? 0}
                  onChange={(e) =>
                    patchSw({ excludedSkillDamagePct: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="cp-ex-boss">Excluded Skill Boss%</label>
                <input
                  id="cp-ex-boss"
                  type="number"
                  step="0.1"
                  className="input mono"
                  value={effectiveSw.excludedSkillBossDamagePct ?? 0}
                  onChange={(e) =>
                    patchSw({ excludedSkillBossDamagePct: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="cp-ex-cd">Excluded Skill CritDmg%</label>
                <input
                  id="cp-ex-cd"
                  type="number"
                  step="0.01"
                  className="input mono"
                  value={effectiveSw.excludedSkillCritDamagePct ?? 0}
                  onChange={(e) =>
                    patchSw({ excludedSkillCritDamagePct: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="cp-fd">CP-Eligible FD% (Heroic=45)</label>
                <input
                  id="cp-fd"
                  type="number"
                  step="0.01"
                  className="input mono"
                  value={effectiveSw.cpFinalDamagePct ?? 45}
                  onChange={(e) =>
                    patchSw({ cpFinalDamagePct: numVal(e.target.value) })
                  }
                />
              </div>
            </div>

            <div className="divider" />

            <div className="panel-header" style={{ marginBottom: 8 }}>
              <div>
                <h3 style={{ fontSize: 13 }}>Weapon Bow-ATT Conversion</h3>
                <div className="panel-subtitle">
                  Auto-synced from your equipped weapon ({equippedWeapon?.name ?? 'None'})
                </div>
              </div>
              {cpEval?.bowConversion && (
                <span className="badge badge-gold mono">
                  Weapon {cpEval.bowConversion.weaponTotalAtt} → Bow{' '}
                  {cpEval.bowConversion.bowTotalAtt} ({formatSignedInt(cpEval.bowConversion.attDelta)}{' '}
                  ATT)
                </span>
              )}
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="bow-tier-select">Equivalent Bow Tier</label>
                <select
                  id="bow-tier-select"
                  className="select"
                  value={effectiveSw.weaponConversion?.bowBaseAtt ?? 276}
                  onChange={(e) =>
                    patchWeaponConv({ bowBaseAtt: numVal(e.target.value, 276) })
                  }
                >
                  {BOW_TIER_PRESETS.map((b) => (
                    <option key={b.id} value={b.bowBaseAtt}>
                      {b.label} — {b.bowBaseAtt} Base ATT
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="bow-custom-delta">Manual Bow Δ ATT (optional)</label>
                <input
                  id="bow-custom-delta"
                  type="number"
                  className="input mono input-num"
                  placeholder="Auto"
                  value={effectiveSw.weaponConversion?.manualAttDeltaOverride ?? ''}
                  onChange={(e) =>
                    patchWeaponConv({
                      manualAttDeltaOverride:
                        e.target.value === '' ? undefined : numVal(e.target.value),
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="wep-const-ratio">Weapon Constant Ratio</label>
                <input
                  id="wep-const-ratio"
                  type="number"
                  step="0.001"
                  className="input mono"
                  style={{ width: 92 }}
                  value={effectiveSw.weaponConstantRatio ?? 1.0}
                  onChange={(e) =>
                    patchSw({ weaponConstantRatio: numVal(e.target.value, 1.0) })
                  }
                />
              </div>
            </div>
          </section>

          {/* Combat / Bossing Buffs (Applied to DPS & Upgrade Advisor only; ignored by CP) */}
          <section className="ms-stat-window-card">
            <div className="panel-header" style={{ marginBottom: 8 }}>
              <div>
                <h2 className="panel-title">Combat / Bossing Buffs (DSE, DCO &amp; Class Buffs)</h2>
                <div className="panel-subtitle">
                  Applied to Bossing FD% &amp; Upgrade Advisor — excluded from Combat Power (matching in-game CP).
                </div>
              </div>
              <label className="checkbox-label" style={{ fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={Boolean(buffs.enabled)}
                  onChange={(e) => patchBuffs({ enabled: e.target.checked })}
                />
                Apply to Advisor
              </label>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 12,
                marginBottom: 10,
                opacity: buffs.enabled ? 1 : 0.55,
              }}
            >
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={Boolean(buffs.decentSharpEyes)}
                  onChange={(e) =>
                    patchBuffs({ enabled: true, decentSharpEyes: e.target.checked })
                  }
                />
                Decent Sharp Eyes (+10% CR, +8% CD)
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={Boolean(buffs.guildSkills)}
                  onChange={(e) =>
                    patchBuffs({ enabled: true, guildSkills: e.target.checked })
                  }
                />
                Guild Skills 15/15/15 (+30% Boss/Dmg/CD)
              </label>
              {profile.id === 'erel_light' && (
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '4px 10px', fontSize: 11.5 }}
                  onClick={() =>
                    patchBuffs({
                      ...EREL_SUSTAINED_COMBAT_BUFFS,
                      guildSkills: Boolean(buffs.guildSkills),
                    })
                  }
                >
                  Load Erel DSE + DCO + Self-Buffs
                </button>
              )}
            </div>

            <div
              className="ms-stat-grid"
              style={{ opacity: buffs.enabled ? 1 : 0.55 }}
            >
              <div className="ms-stat-row">
                <label htmlFor="buff-main-stat">+{primaryStat} (DCO / Class)</label>
                <input
                  id="buff-main-stat"
                  type="number"
                  className="input mono"
                  value={buffs.flatMainStat ?? 0}
                  onChange={(e) =>
                    patchBuffs({ enabled: true, flatMainStat: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="buff-flat-att">+Base {profile.attackType} (Active)</label>
                <input
                  id="buff-flat-att"
                  type="number"
                  className="input mono"
                  value={buffs.flatAttack ?? 0}
                  onChange={(e) =>
                    patchBuffs({ enabled: true, flatAttack: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="buff-att-pct">+{profile.attackType}% (Active)</label>
                <input
                  id="buff-att-pct"
                  type="number"
                  step="0.5"
                  className="input mono"
                  value={buffs.attackPct ?? 0}
                  onChange={(e) =>
                    patchBuffs({ enabled: true, attackPct: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="buff-dmg-pct">+Damage % (Active)</label>
                <input
                  id="buff-dmg-pct"
                  type="number"
                  step="0.5"
                  className="input mono"
                  value={buffs.damagePct ?? 0}
                  onChange={(e) =>
                    patchBuffs({ enabled: true, damagePct: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="buff-boss-pct">+Boss % (Hyper / Pots)</label>
                <input
                  id="buff-boss-pct"
                  type="number"
                  step="0.5"
                  className="input mono"
                  value={buffs.bossDamagePct ?? 0}
                  onChange={(e) =>
                    patchBuffs({ enabled: true, bossDamagePct: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="buff-cr-pct">+Crit Rate % (Class / DCO)</label>
                <input
                  id="buff-cr-pct"
                  type="number"
                  step="1"
                  className="input mono"
                  value={buffs.critRatePct ?? 0}
                  onChange={(e) =>
                    patchBuffs({ enabled: true, critRatePct: numVal(e.target.value) })
                  }
                />
              </div>
              <div className="ms-stat-row">
                <label htmlFor="buff-cd-pct">+Crit Dmg % (Class / DCO)</label>
                <input
                  id="buff-cd-pct"
                  type="number"
                  step="0.5"
                  className="input mono"
                  value={buffs.critDamagePct ?? 0}
                  onChange={(e) =>
                    patchBuffs({ enabled: true, critDamagePct: numVal(e.target.value) })
                  }
                />
              </div>
            </div>

            {buffs.enabled && (
              <div
                style={{
                  marginTop: 10,
                  paddingTop: 8,
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 8,
                  fontSize: 11.5,
                }}
              >
                <span className="badge badge-blue mono">
                  Crit Rate: {effectiveSw.critRatePct}% →{' '}
                  {Math.min(100, Math.round(reconciled.snapshot.critRatePct))}%
                  {reconciled.snapshot.critRatePct > 100
                    ? ` (${Math.round(reconciled.snapshot.critRatePct)}%)`
                    : ''}
                </span>
                <span className="badge mono">
                  Crit Dmg: {effectiveSw.critDamagePct.toFixed(1)}% →{' '}
                  {reconciled.snapshot.critDamagePct.toFixed(1)}%
                </span>
                <span className="badge mono">
                  Damage: {effectiveSw.damagePct.toFixed(1)}% →{' '}
                  {reconciled.snapshot.damagePct.toFixed(1)}%
                </span>
                <span className="badge mono">
                  Boss: {effectiveSw.bossDamagePct.toFixed(1)}% →{' '}
                  {reconciled.snapshot.bossDamagePct.toFixed(1)}%
                </span>
                <span className="badge mono">
                  {profile.attackType}: {effectiveSw.attack.toLocaleString()} →{' '}
                  {Math.round(reconciled.evaluation.statBreakdown.effectiveAttack).toLocaleString()}
                </span>
              </div>
            )}
          </section>

          {/* Live Stat Equivalences */}
          <section className="ms-stat-window-card">
            <div className="panel-header" style={{ marginBottom: 10 }}>
              <div>
                <h2 className="panel-title">
                  Live Stat Equivalences (Bossing{buffs.enabled ? ' · Buffed' : ''})
                </h2>
                <div className="panel-subtitle">
                  Exact marginal value in Flat {primaryStat} (scaled by %Stat) at your current Stat Window.
                </div>
              </div>
              <span className="badge mono">
                1% FD ≈ {Math.round(eq.scaledPrimaryStatPer1PctFd).toLocaleString()} {primaryStat}
              </span>
            </div>

            <div className="equiv-grid">
              <div className="equiv-pill">
                <span className="equiv-pill-label">1% All Stat</span>
                <span className="equiv-pill-val">
                  {eq.pctAllStatInScaledPrimaryStat.toFixed(2)} {primaryStat}
                </span>
              </div>
              <div className="equiv-pill">
                <span className="equiv-pill-label">1% {primaryStat}</span>
                <span className="equiv-pill-val">
                  {eq.pctPrimaryStatInScaledPrimaryStat.toFixed(2)} {primaryStat}
                </span>
              </div>
              <div className="equiv-pill">
                <span className="equiv-pill-label">1 {profile.attackType}</span>
                <span className="equiv-pill-val">
                  {eq.attackInScaledPrimaryStat.toFixed(2)} {primaryStat}
                </span>
              </div>
              <div className="equiv-pill">
                <span className="equiv-pill-label">1% {profile.attackType}</span>
                <span className="equiv-pill-val">
                  {eq.pctAttackInScaledPrimaryStat.toFixed(1)} {primaryStat}
                </span>
              </div>
              <div className="equiv-pill">
                <span className="equiv-pill-label">1% Boss / Dmg</span>
                <span className="equiv-pill-val">
                  {eq.pctBossOrDamageInScaledPrimaryStat.toFixed(2)} {primaryStat}
                </span>
              </div>
              <div className="equiv-pill">
                <span className="equiv-pill-label">1% Crit Dmg</span>
                <span className="equiv-pill-val">
                  {eq.pctCritDamageInScaledPrimaryStat.toFixed(1)} {primaryStat}
                </span>
              </div>
              <div className="equiv-pill">
                <span className="equiv-pill-label">1 {secondaryStat}</span>
                <span className="equiv-pill-val">
                  {eq.secondaryStatInScaledPrimaryStat.toFixed(3)} {primaryStat}
                </span>
              </div>
              <div className="equiv-pill">
                <span className="equiv-pill-label">+30% IED Source</span>
                <span className="equiv-pill-val">
                  {formatSignedPct(eq.fdPctPer30PctIedSource, 2)} FD
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
