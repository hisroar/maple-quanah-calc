import { useState } from 'react';
import {
  BOW_TIER_PRESETS,
  CLASS_REGISTRY,
  getClassProfile,
  inferBowBaseAttack,
} from '@maple-opt/rate-data';
import {
  getDefaultCpFinalDamagePct,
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
  const [showCpExclusions, setShowCpExclusions] = useState(false);
  const [newName, setNewName] = useState('New Character');
  const [newClassId, setNewClassId] = useState('erel_light');
  const [newServer, setNewServer] = useState<'quanah' | 'heroic'>(charState.serverMode);

  const profile = getClassProfile(charState.classId);
  const primaryStat = profile.primaryStats[0] ?? 'STR';
  const secondaryStat = profile.secondaryStats[0] ?? 'DEX';
  const attLabel = profile.attackType === 'MATT' ? 'MATT' : 'ATT';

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
    allStatPct: 0,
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

  const getWindowStat = (stat: string): number => {
    switch (stat) {
      case 'STR':
        return effectiveSw.str;
      case 'DEX':
        return effectiveSw.dex;
      case 'INT':
        return effectiveSw.int;
      case 'LUK':
        return effectiveSw.luk;
      case 'HP':
        return effectiveSw.hp;
      default:
        return effectiveSw.str;
    }
  };

  const statPatchFor = (stat: string, value: number): Partial<StatWindowInput> => {
    switch (stat) {
      case 'STR':
        return { str: value };
      case 'DEX':
        return { dex: value };
      case 'INT':
        return { int: value };
      case 'LUK':
        return { luk: value };
      case 'HP':
        return { hp: value };
      default:
        return { str: value };
    }
  };

  // MapleScouter-style direct % Value (merges legacy mainStatPct + allStatPct transparently — no All Stat % input needed)
  const totalMainPct =
    primaryStat === 'HP'
      ? effectiveSw.mainStatPct
      : effectiveSw.mainStatPct + effectiveSw.allStatPct;
  const totalSecPct =
    secondaryStat === 'HP'
      ? effectiveSw.secondaryStatPct
      : effectiveSw.secondaryStatPct + effectiveSw.allStatPct;

  const displayedMainTotal = getWindowStat(primaryStat);
  const displayedSecTotal = getWindowStat(secondaryStat);

  const resolvedBaseMain =
    effectiveSw.baseMainStat ??
    Math.round(
      Math.max(0, displayedMainTotal - effectiveSw.unaffectedMainStat) /
        Math.max(1e-6, 1 + totalMainPct / 100),
    );
  const resolvedBaseSec =
    effectiveSw.baseSecondaryStat ??
    Math.round(
      Math.max(0, displayedSecTotal - effectiveSw.unaffectedSecondaryStat) /
        Math.max(1e-6, 1 + totalSecPct / 100),
    );
  const resolvedBaseAtt =
    effectiveSw.baseAttack ??
    Math.round(effectiveSw.attack / Math.max(1e-6, 1 + effectiveSw.attackPct / 100));

  const patchMainRow = (next: { base?: number; pct?: number; unaf?: number }) => {
    const base = Math.max(0, next.base ?? resolvedBaseMain);
    const pct = Math.max(0, next.pct ?? totalMainPct);
    const unaf = Math.max(0, next.unaf ?? effectiveSw.unaffectedMainStat);
    const computedTotal = Math.floor(base * (1 + pct / 100)) + unaf;
    patchSw({
      ...statPatchFor(primaryStat, computedTotal),
      baseMainStat: base,
      mainStatPct: pct,
      secondaryStatPct: totalSecPct,
      allStatPct: 0,
      unaffectedMainStat: unaf,
      ...(primaryStat === 'HP' ? { unaffectedHp: unaf } : {}),
    });
  };

  const patchSecRow = (next: { base?: number; pct?: number; unaf?: number }) => {
    const base = Math.max(0, next.base ?? resolvedBaseSec);
    const pct = Math.max(0, next.pct ?? totalSecPct);
    const unaf = Math.max(0, next.unaf ?? effectiveSw.unaffectedSecondaryStat);
    const computedTotal = Math.floor(base * (1 + pct / 100)) + unaf;
    patchSw({
      ...statPatchFor(secondaryStat, computedTotal),
      baseSecondaryStat: base,
      mainStatPct: totalMainPct,
      secondaryStatPct: pct,
      allStatPct: 0,
      unaffectedSecondaryStat: unaf,
    });
  };

  const patchAttRow = (next: { base?: number; pct?: number }) => {
    const base = Math.max(0, next.base ?? resolvedBaseAtt);
    const pct = Math.max(0, next.pct ?? effectiveSw.attackPct);
    const computedAtt = Math.floor(base * (1 + pct / 100));
    patchSw({
      baseAttack: base,
      attackPct: pct,
      attack: computedAtt,
    });
  };

  const buffs: CombatBuffsConfig = effectiveSw.combatBuffs ?? {
    enabled: false,
    guildSkills: true,
    bossRushPotion: true,
    guildBlessing: true,
    mvpSuperpower: true,
    monsterParkPotion: true,
    echoOfHero: true,
  };

  const patchBuffs = (patch: Partial<CombatBuffsConfig>) => {
    patchSw({
      combatBuffs: {
        ...buffs,
        ...patch,
      },
    });
  };

  const allStandardDopingOn =
    Boolean(buffs.enabled) &&
    Boolean(buffs.guildSkills) &&
    Boolean(buffs.bossRushPotion) &&
    Boolean(buffs.guildBlessing) &&
    Boolean(buffs.mvpSuperpower) &&
    Boolean(buffs.monsterParkPotion) &&
    Boolean(buffs.echoOfHero);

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

  const baseHeroicCpFdPct = getDefaultCpFinalDamagePct(
    charState.serverMode,
    effectiveSw.level,
    false,
  );
  const genesisCpFdPct = getDefaultCpFinalDamagePct(
    charState.serverMode,
    effectiveSw.level,
    true,
  );
  const currentCpFdPct = effectiveSw.cpFinalDamagePct ?? baseHeroicCpFdPct;
  const isGenesisCpFd =
    Boolean(effectiveSw.genesisLiberated) ||
    Math.abs(currentCpFdPct - genesisCpFdPct) < 0.05;

  const handleToggleGenesisCpFd = () => {
    const nextGen = !isGenesisCpFd;
    patchSw({
      genesisLiberated: nextGen,
      cpFinalDamagePct: nextGen ? genesisCpFdPct : baseHeroicCpFdPct,
    });
  };

  const handleApplyErelQuanahSelfBuffed = () => {
    const equippedIsGen =
      equippedWeapon?.name.toLowerCase().includes('genesis') ?? isGenesisCpFd;
    patchSw({
      excludedSkillBaseMainStat: 398,
      excludedSkillMainStatPct: 0,
      excludedSkillBaseSecondaryStat: 101,
      excludedSkillFlatAttack: 230,
      excludedSkillAttackPct: 40,
      excludedSkillDamagePct: 81,
      excludedSkillBossDamagePct: 20,
      excludedSkillCritDamagePct: 68,
      excludedSkillMainStat: undefined,
      excludedSkillSecondaryStat: undefined,
      genesisLiberated: equippedIsGen,
      cpFinalDamagePct: equippedIsGen ? genesisCpFdPct : baseHeroicCpFdPct,
      weaponConversion: undefined,
    });
  };

  const handleCalibrateBowDelta = () => {
    const obs = effectiveSw.observedCombatPower;
    if (!cpEval || !obs || obs <= 0 || cpEval.combatPowerRaw <= 0) return;
    const denom =
      0.01 *
      cpEval.weaponConstantRatio *
      cpEval.specialClassCpConstant *
      cpEval.cpStatFactor *
      cpEval.cpDamageMultiplier *
      cpEval.cpFinalDamageMultiplier *
      cpEval.cpCritMultiplier;
    if (denom <= 0) return;
    const targetEffAtt = obs / denom;
    const attMult = Math.max(1e-6, 1 + cpEval.cpAttackPct / 100);
    const targetRawPlusBow = targetEffAtt / attMult;
    const targetDelta = Math.round(targetRawPlusBow - cpEval.cpRawFlatAttack);
    patchWeaponConv({ manualAttDeltaOverride: targetDelta });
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
                Computed Max Damage Range (Verify vs In-Game)
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <span className="mono" style={{ fontSize: 16, fontWeight: 600 }}>
                  {cpEval ? cpEval.maxDamageRange.toLocaleString() : '—'}
                </span>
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
            <span
              className="ms-formula-term"
              title={`4×${cpEval.cpMainStat.toLocaleString()} + ${cpEval.cpSecondaryStat.toLocaleString()}`}
            >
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
            <span
              className="ms-formula-term"
              title={`1 + (${cpEval.cpDamagePct}% + ${cpEval.cpBossDamagePct}%)`}
            >
              <span>Dmg+Boss</span>
              {cpEval.cpDamageMultiplier.toFixed(4)}
            </span>
            <span>×</span>
            <span className="ms-formula-term" title="CP-eligible Final Damage multiplier">
              <span>FD</span>
              {cpEval.cpFinalDamageMultiplier.toFixed(4)}
            </span>
            <span>×</span>
            <span
              className="ms-formula-term"
              title={`1.35 + ${cpEval.cpCritDamagePct.toFixed(2)}%`}
            >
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
            <span className="panel-subtitle">Single-term delta to hit 0:</span>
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

      {/* Main 2-Column MapleScouter-Style Layout */}
      <div className="grid-2">
        {/* Left: Direct Input (MapleScouter 3x3 Hover Table + Stat Window Grid) */}
        <section className="ms-stat-window-card">
          <div className="panel-header" style={{ marginBottom: 10 }}>
            <div>
              <h2 className="panel-title">Direct Input · Stat Window</h2>
              <div className="panel-subtitle">
                Copy directly from your Stat Window &amp; hover tooltips with DCO, DSE &amp; class buffs ON (no All Stat % needed).
              </div>
            </div>
          </div>

          <div className="field-row" style={{ marginBottom: 12 }}>
            <div className="field" style={{ flex: 1, minWidth: 140 }}>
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
                style={{ width: 76 }}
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

          {/* MapleScouter-Style Required Input Conditions */}
          <div className="scouter-callout">
            <div>
              <strong>Common Conditions:</strong> No potions / Guild Skills (use Bossing Doping on right) · Bossing Hyper Stats, Links &amp; Oz Ring equipped ·{' '}
              <strong>Turn ON Decent Combat Orders (DCO), Decent Sharp Eyes (DSE)</strong> &amp; sustained class buffs/toggles.
            </div>
            <div style={{ marginTop: 3 }}>
              {profile.id === 'erel_light' ? (
                <>
                  <strong>Erel Light Condition:</strong> Turn on <strong>DCO → DSE → Erel sustained self-buffs</strong> before reading your Stat Window (leave temporary burst buffs like +36% Boss off). Your in-game Combat Power stays unchanged.
                </>
              ) : (
                <>
                  <strong>Class Condition ({profile.name}):</strong> Turn on <strong>DCO → DSE → sustained class toggles/self-buffs</strong> (leave temporary burst skills &amp; consumables off).
                </>
              )}
            </div>
          </div>

          {/* MapleScouter-Style 3x3 Stat Table (Hover Applied Values -> Auto Totals) */}
          <div className="scouter-table-wrap">
            <table className="scouter-table">
              <thead>
                <tr>
                  <th>Stat (Hover)</th>
                  <th>Base Value</th>
                  <th>% Value</th>
                  <th>% Not Applied</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{primaryStat} (Main)</td>
                  <td>
                    <input
                      id="sw-base-main"
                      type="number"
                      className="input mono"
                      aria-label={`Base ${primaryStat}`}
                      value={resolvedBaseMain}
                      onChange={(e) => patchMainRow({ base: numVal(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      id="sw-main-pct"
                      type="number"
                      className="input mono"
                      aria-label={`${primaryStat} % Value`}
                      value={totalMainPct}
                      onChange={(e) => patchMainRow({ pct: numVal(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      id="sw-unaf-main"
                      type="number"
                      className="input mono"
                      aria-label={`${primaryStat} % Not Applied`}
                      value={effectiveSw.unaffectedMainStat}
                      onChange={(e) => patchMainRow({ unaf: numVal(e.target.value) })}
                    />
                  </td>
                  <td className="scouter-total">{displayedMainTotal.toLocaleString()}</td>
                </tr>
                <tr>
                  <td>{secondaryStat} (Sub)</td>
                  <td>
                    <input
                      id="sw-base-sec"
                      type="number"
                      className="input mono"
                      aria-label={`Base ${secondaryStat}`}
                      value={resolvedBaseSec}
                      onChange={(e) => patchSecRow({ base: numVal(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      id="sw-sec-pct"
                      type="number"
                      className="input mono"
                      aria-label={`${secondaryStat} % Value`}
                      value={totalSecPct}
                      onChange={(e) => patchSecRow({ pct: numVal(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      id="sw-unaf-sec"
                      type="number"
                      className="input mono"
                      aria-label={`${secondaryStat} % Not Applied`}
                      value={effectiveSw.unaffectedSecondaryStat}
                      onChange={(e) => patchSecRow({ unaf: numVal(e.target.value) })}
                    />
                  </td>
                  <td className="scouter-total">{displayedSecTotal.toLocaleString()}</td>
                </tr>
                <tr>
                  <td>{attLabel}</td>
                  <td>
                    <input
                      id="sw-base-att"
                      type="number"
                      className="input mono"
                      aria-label={`Base ${attLabel}`}
                      value={resolvedBaseAtt}
                      onChange={(e) => patchAttRow({ base: numVal(e.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      id="sw-att-pct"
                      type="number"
                      className="input mono"
                      aria-label={`${attLabel} % Value`}
                      value={effectiveSw.attackPct}
                      onChange={(e) => patchAttRow({ pct: numVal(e.target.value) })}
                    />
                  </td>
                  <td className="scouter-na">—</td>
                  <td className="scouter-total">{effectiveSw.attack.toLocaleString()}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 2-Column Combat Stats Grid (Direct from Stat Window) */}
          <div className="ms-stat-grid">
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
              <label htmlFor="sw-normal">NORMAL DMG (%)</label>
              <input
                id="sw-normal"
                type="number"
                step="0.01"
                className="input mono"
                value={effectiveSw.normalDamagePct ?? 0}
                onChange={(e) => patchSw({ normalDamagePct: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row">
              <label htmlFor="sw-cdr">CDR HAT (sec)</label>
              <input
                id="sw-cdr"
                type="number"
                className="input mono"
                value={effectiveSw.cdrHatSec ?? 0}
                onChange={(e) => patchSw({ cdrHatSec: numVal(e.target.value) })}
              />
            </div>
            <div className="ms-stat-row" style={{ gridColumn: '1 / -1' }}>
              <label>MAX DAMAGE RANGE (computed · verify vs in-game)</label>
              <span
                className="mono"
                style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent-gold)' }}
              >
                {cpEval ? cpEval.maxDamageRange.toLocaleString() : '—'}
              </span>
            </div>
          </div>
        </section>

        {/* Right: Buffs (Doping) + Live Equivalences + Collapsible CP Skill Exclusions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* 1. MapleScouter-Style Bossing Doping (Consumables & Guild Skills) */}
          <section className="ms-stat-window-card">
            <div className="panel-header" style={{ marginBottom: 10 }}>
              <div>
                <h2 className="panel-title">Bossing Doping (Guild Skills &amp; Consumables)</h2>
                <div className="panel-subtitle">
                  Layered onto Bossing FD% &amp; Upgrade Advisor only (CP stays unaffected). Self-buffs (DCO/DSE/class) belong in the Stat Window on the left.
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    patchBuffs(
                      allStandardDopingOn
                        ? {
                            enabled: false,
                            guildSkills: false,
                            bossRushPotion: false,
                            guildBlessing: false,
                            mvpSuperpower: false,
                            monsterParkPotion: false,
                            echoOfHero: false,
                          }
                        : {
                            enabled: true,
                            guildSkills: true,
                            bossRushPotion: true,
                            guildBlessing: true,
                            mvpSuperpower: true,
                            monsterParkPotion: true,
                            echoOfHero: true,
                          },
                    )
                  }
                >
                  {allStandardDopingOn ? 'Clear All' : 'Select All'}
                </button>
                <label className="checkbox-label" style={{ fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(buffs.enabled)}
                    onChange={(e) => patchBuffs({ enabled: e.target.checked })}
                  />
                  Active
                </label>
              </div>
            </div>

            <div className="buff-toggle-grid" style={{ opacity: buffs.enabled ? 1 : 0.55 }}>
              <button
                type="button"
                className={`buff-toggle-card ${buffs.enabled && buffs.guildSkills ? 'active' : ''}`}
                onClick={() => patchBuffs({ enabled: true, guildSkills: !buffs.guildSkills })}
              >
                <span className="buff-toggle-title">
                  Guild Skills 15/15/15
                  <span>{buffs.enabled && buffs.guildSkills ? 'ON' : 'OFF'}</span>
                </span>
                <span className="buff-toggle-sub">+30% Boss · +30% Dmg · +30% CD</span>
              </button>

              <button
                type="button"
                className={`buff-toggle-card ${buffs.enabled && buffs.bossRushPotion ? 'active' : ''}`}
                onClick={() =>
                  patchBuffs({ enabled: true, bossRushPotion: !buffs.bossRushPotion })
                }
              >
                <span className="buff-toggle-title">
                  Sparkling Red Star
                  <span>{buffs.enabled && buffs.bossRushPotion ? 'ON' : 'OFF'}</span>
                </span>
                <span className="buff-toggle-sub">+20% Boss Damage</span>
              </button>

              <button
                type="button"
                className={`buff-toggle-card ${buffs.enabled && buffs.guildBlessing ? 'active' : ''}`}
                onClick={() =>
                  patchBuffs({ enabled: true, guildBlessing: !buffs.guildBlessing })
                }
              >
                <span className="buff-toggle-title">
                  Guild Blessing
                  <span>{buffs.enabled && buffs.guildBlessing ? 'ON' : 'OFF'}</span>
                </span>
                <span className="buff-toggle-sub">+30 Base {attLabel}</span>
              </button>

              <button
                type="button"
                className={`buff-toggle-card ${buffs.enabled && buffs.mvpSuperpower ? 'active' : ''}`}
                onClick={() =>
                  patchBuffs({ enabled: true, mvpSuperpower: !buffs.mvpSuperpower })
                }
              >
                <span className="buff-toggle-title">
                  MVP Superpower
                  <span>{buffs.enabled && buffs.mvpSuperpower ? 'ON' : 'OFF'}</span>
                </span>
                <span className="buff-toggle-sub">+30 Base {attLabel}</span>
              </button>

              <button
                type="button"
                className={`buff-toggle-card ${buffs.enabled && buffs.monsterParkPotion ? 'active' : ''}`}
                onClick={() =>
                  patchBuffs({ enabled: true, monsterParkPotion: !buffs.monsterParkPotion })
                }
              >
                <span className="buff-toggle-title">
                  Monster Park Pot
                  <span>{buffs.enabled && buffs.monsterParkPotion ? 'ON' : 'OFF'}</span>
                </span>
                <span className="buff-toggle-sub">+30 Base {attLabel}</span>
              </button>

              <button
                type="button"
                className={`buff-toggle-card ${buffs.enabled && buffs.echoOfHero ? 'active' : ''}`}
                onClick={() => patchBuffs({ enabled: true, echoOfHero: !buffs.echoOfHero })}
              >
                <span className="buff-toggle-title">
                  Echo of Hero
                  <span>{buffs.enabled && buffs.echoOfHero ? 'ON' : 'OFF'}</span>
                </span>
                <span className="buff-toggle-sub">+4% {attLabel}</span>
              </button>
            </div>

            <div className="ms-stat-grid" style={{ opacity: buffs.enabled ? 1 : 0.55 }}>
              <div className="ms-stat-row">
                <label htmlFor="buff-flat-att">Extra +Base {attLabel}</label>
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
                <label htmlFor="buff-boss-pct">Extra +Boss %</label>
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
                <label htmlFor="buff-dmg-pct">Extra +Damage %</label>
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
                <label htmlFor="buff-cd-pct">Extra +Crit Dmg %</label>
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
                <span className="badge mono">
                  Boss: {effectiveSw.bossDamagePct.toFixed(1)}% →{' '}
                  {reconciled.snapshot.bossDamagePct.toFixed(1)}%
                </span>
                <span className="badge mono">
                  Dmg: {effectiveSw.damagePct.toFixed(1)}% →{' '}
                  {reconciled.snapshot.damagePct.toFixed(1)}%
                </span>
                <span className="badge mono">
                  CD: {effectiveSw.critDamagePct.toFixed(1)}% →{' '}
                  {reconciled.snapshot.critDamagePct.toFixed(1)}%
                </span>
                <span className="badge mono">
                  {attLabel}: {effectiveSw.attack.toLocaleString()} →{' '}
                  {Math.round(reconciled.evaluation.statBreakdown.effectiveAttack).toLocaleString()}
                </span>
              </div>
            )}
          </section>

          {/* 2. Live Stat Equivalences */}
          <section className="ms-stat-window-card">
            <div className="panel-header" style={{ marginBottom: 10 }}>
              <div>
                <h2 className="panel-title">
                  Live Stat Equivalences (Bossing{buffs.enabled ? ' · Buffed' : ''})
                </h2>
                <div className="panel-subtitle">
                  Exact marginal value in Flat {primaryStat} (scaled by %Stat) at your current stats.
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
                <span className="equiv-pill-label">1 {attLabel}</span>
                <span className="equiv-pill-val">
                  {eq.attackInScaledPrimaryStat.toFixed(2)} {primaryStat}
                </span>
              </div>
              <div className="equiv-pill">
                <span className="equiv-pill-label">1% {attLabel}</span>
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

          {/* 3. Collapsible Combat Power Exclusions & Bow Conversion (Optional fine-tuning) */}
          <section className="ms-stat-window-card">
            <div className="panel-header" style={{ marginBottom: showCpExclusions ? 10 : 0 }}>
              <div>
                <h2 className="panel-title">Combat Power Exclusions (Optional · For Exact CP)</h2>
                <div className="panel-subtitle">
                  Does not affect Upgrade Advisor FD%. Only used to subtract excluded Skill passives when verifying in-game CP.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowCpExclusions((v) => !v)}
              >
                {showCpExclusions ? 'Hide' : 'Configure'}
              </button>
            </div>

            {!showCpExclusions && (
              <div
                style={{
                  marginTop: 8,
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 6,
                  fontSize: 11,
                }}
              >
                <span className="badge mono">
                  Skills: -{effectiveSw.excludedSkillBaseMainStat ?? 0} {primaryStat}
                  {(effectiveSw.excludedSkillMainStatPct ?? 0) > 0
                    ? ` · -${effectiveSw.excludedSkillMainStatPct}% ${primaryStat}`
                    : ''}
                  {' · '}-{effectiveSw.excludedSkillFlatAttack ?? 0} {attLabel}
                </span>
                <span className="badge mono">
                  -{effectiveSw.excludedSkillAttackPct ?? 0}% {attLabel} · -
                  {effectiveSw.excludedSkillDamagePct ?? 0}% Dmg · -
                  {effectiveSw.excludedSkillBossDamagePct ?? 0}% Boss · -
                  {effectiveSw.excludedSkillCritDamagePct ?? 0}% CD
                </span>
                <span className={`badge mono ${isGenesisCpFd ? 'badge-emerald' : ''}`}>
                  CP FD: {currentCpFdPct.toFixed(1)}%{isGenesisCpFd ? ' (Genesis)' : ''}
                </span>
                {cpEval?.bowConversion && (
                  <span className="badge badge-gold mono">
                    Bow Δ: {formatSignedInt(cpEval.bowConversion.attDelta)} {attLabel}
                  </span>
                )}
              </div>
            )}

            {showCpExclusions && (
              <>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginBottom: 12,
                    alignItems: 'center',
                  }}
                >
                  <button
                    type="button"
                    className={`btn btn-sm ${isGenesisCpFd ? 'btn-primary' : ''}`}
                    onClick={handleToggleGenesisCpFd}
                    title={`Toggle Genesis Weapon Tanadian Ruin (+10% FD): ${baseHeroicCpFdPct}% vs ${genesisCpFdPct}%`}
                  >
                    {isGenesisCpFd
                      ? `✓ Genesis Liberated (${genesisCpFdPct}% CP FD)`
                      : `Genesis Liberated (+10% FD → ${genesisCpFdPct}%)`}
                  </button>
                  {charState.serverMode === 'quanah' && charState.classId === 'erel_light' && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleApplyErelQuanahSelfBuffed}
                      title="Fill verified self-buffed Erel Quanah + maxed 8/8 Hologram + EU build Skills exclusions"
                    >
                      Apply Erel Quanah Self-Buffed
                    </button>
                  )}
                  {effectiveSw.observedCombatPower && effectiveSw.observedCombatPower > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleCalibrateBowDelta}
                      title="Solve exact Manual Bow Δ ATT so Computed CP anchors to your Observed In-Game CP"
                    >
                      Calibrate Bow Δ to Observed CP
                    </button>
                  )}
                  {effectiveSw.weaponConversion?.manualAttDeltaOverride !== undefined && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => patchWeaponConv({ manualAttDeltaOverride: undefined })}
                    >
                      Reset Auto Bow Δ
                    </button>
                  )}
                </div>

                <div className="ms-stat-grid">
                  <div className="ms-stat-row">
                    <label htmlFor="cp-ex-main">Skill Base {primaryStat}</label>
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
                    <label htmlFor="cp-ex-main-pct">Skill {primaryStat}%</label>
                    <input
                      id="cp-ex-main-pct"
                      type="number"
                      className="input mono"
                      value={effectiveSw.excludedSkillMainStatPct ?? 0}
                      onChange={(e) =>
                        patchSw({
                          excludedSkillMainStatPct: numVal(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="ms-stat-row">
                    <label htmlFor="cp-ex-sec">Skill Base {secondaryStat}</label>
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
                    <label htmlFor="cp-ex-att">Skill Flat {attLabel}</label>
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
                    <label htmlFor="cp-ex-attpct">Skill {attLabel}%</label>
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
                    <label htmlFor="cp-ex-dmg">Skill Damage%</label>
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
                    <label htmlFor="cp-ex-boss">Skill Boss%</label>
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
                    <label htmlFor="cp-ex-cd">Skill CritDmg%</label>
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
                    <label htmlFor="cp-fd">
                      CP FD% ({baseHeroicCpFdPct} / {genesisCpFdPct} Gen)
                    </label>
                    <input
                      id="cp-fd"
                      type="number"
                      step="0.01"
                      className="input mono"
                      value={currentCpFdPct}
                      onChange={(e) => {
                        const nextFd = numVal(e.target.value);
                        patchSw({
                          cpFinalDamagePct: nextFd,
                          genesisLiberated: Math.abs(nextFd - genesisCpFdPct) < 0.05,
                        });
                      }}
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
                      {cpEval.bowConversion.bowTotalAtt} (
                      {formatSignedInt(cpEval.bowConversion.attDelta)} {attLabel})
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
                    <label htmlFor="bow-custom-delta">Manual Bow Δ ATT</label>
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
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
