import { useMemo, useState } from 'react';
import {
  QUANAH_BUILD_PRESETS,
  QUANAH_EQUIP_SKILLS,
  getClassProfile,
  getUsableJewelColors,
  type JewelColor,
  type LibaeArmorSlot,
  type QuanahBuildId,
  type QuanahEquipSkillId,
} from '@maple-opt/rate-data';
import {
  evaluateActiveEquipSkills,
  getSocketedJewelDustValue,
  planJewelUpgrade,
  scoreSocketCompatibility,
  solve18of18,
  type ArmorPieceCandidate,
  type JewelLevel,
  type LibaeEquipSlotSkills,
  type PrismaticSkillBonus,
} from '@maple-opt/quanah-rules';
import type { CharacterState } from '@maple-opt/optimizer';

export interface QuanahToolsViewProps {
  readonly charState: CharacterState;
  readonly targetBuild: QuanahBuildId;
  readonly onChangeTargetBuild: (id: QuanahBuildId) => void;
  readonly onUpdateChar: (next: CharacterState) => void;
}

const LIBAE_SLOTS: readonly LibaeArmorSlot[] = [
  'hat',
  'top',
  'bottom',
  'shoes',
  'gloves',
  'cape',
];

export function QuanahToolsView({
  charState,
  targetBuild,
  onChangeTargetBuild,
  onUpdateChar,
}: QuanahToolsViewProps) {
  const profile = getClassProfile(charState.classId);
  const usableColors = getUsableJewelColors(profile);

  // Bag keeper form state
  const [bagSlot, setBagSlot] = useState<LibaeArmorSlot>('shoes');
  const [bagSk1, setBagSk1] = useState<QuanahEquipSkillId>('hologram_registry');
  const [bagSk2, setBagSk2] = useState<QuanahEquipSkillId>('hologram_att_matt');
  const [bagSk3, setBagSk3] = useState<QuanahEquipSkillId>('hologram_crit_dmg');

  // Jewel calculator state
  const [jColor, setJColor] = useState<JewelColor>('prismatic');
  const [jFromLv, setJFromLv] = useState<0 | JewelLevel>(1);
  const [jToLv, setJToLv] = useState<JewelLevel>(5);
  const [jOwned, setJOwned] = useState<number>(2);
  const [jLooseColored, setJLooseColored] = useState<number>(0);
  const [jLoosePrism, setJLoosePrism] = useState<number>(0);

  const solved18 = useMemo(() => {
    const bySlot = {} as Record<LibaeArmorSlot, ArmorPieceCandidate[]>;
    for (const slot of LIBAE_SLOTS) {
      const eq = charState.equipped.find((e) => e.slot === slot);
      const list: ArmorPieceCandidate[] = [];
      if (eq) {
        const compat = scoreSocketCompatibility(
          (eq.socketColors ?? []).filter((c): c is JewelColor => c !== 'locked'),
          profile,
        );
        list.push({
          id: eq.id,
          slot,
          skills: eq.equipSkills ?? [],
          usableSocketCount: compat.usableCount,
          isEquipped: true,
          label: eq.name,
        });
      }
      for (const bag of charState.bagKeepers) {
        if (bag.slot === slot) {
          const compat = scoreSocketCompatibility(
            bag.socketColors.filter((c): c is JewelColor => c !== 'locked'),
            profile,
          );
          list.push({
            id: bag.id,
            slot,
            skills: bag.equipSkills,
            usableSocketCount: compat.usableCount,
            isEquipped: false,
            label: bag.name,
          });
        }
      }
      if (list.length === 0) {
        list.push({
          id: `empty-${slot}`,
          slot,
          skills: [],
          usableSocketCount: 0,
        });
      }
      bySlot[slot] = list;
    }

    return solve18of18(bySlot, targetBuild, { classId: charState.classId });
  }, [charState.equipped, charState.bagKeepers, charState.classId, targetBuild, profile]);

  const activeSkillsEval = useMemo(() => {
    const slotList: LibaeEquipSlotSkills[] = LIBAE_SLOTS.map((slot) => {
      const eq = charState.equipped.find((e) => e.slot === slot);
      return { slot, skills: eq?.equipSkills ?? [] };
    });
    const prismatics: PrismaticSkillBonus[] = [];
    for (const eq of charState.equipped) {
      for (const j of eq.socketedJewels ?? []) {
        if (j && j.statKind === 'SKILL_LV' && j.targetSkillId) {
          prismatics.push({ skillId: j.targetSkillId, bonusLevel: j.level });
        }
      }
    }
    return evaluateActiveEquipSkills(slotList, prismatics);
  }, [charState.equipped]);

  const jewelPlan = useMemo(
    () =>
      planJewelUpgrade({
        color: jColor,
        currentLevel: jFromLv,
        targetLevel: jToLv,
        ownedDuplicateCopies: jOwned,
        currentDust: charState.dustHeld,
        looseColoredToDismantle: jLooseColored,
        loosePrismaticToDismantle: jLoosePrism,
      }),
    [jColor, jFromLv, jToLv, jOwned, charState.dustHeld, jLooseColored, jLoosePrism],
  );

  const handleAddKeeper = () => {
    const newKeeper = {
      id: `bag-${bagSlot}-${Date.now()}`,
      name: `Bag ${bagSlot} Keeper (${bagSk1.replace('hologram_', '')})`,
      slot: bagSlot,
      equipSkills: [bagSk1, bagSk2, bagSk3] as const,
      socketColors: ['red', 'green', 'gray'] as const,
      stars: 0,
    };
    onUpdateChar({
      ...charState,
      bagKeepers: [...charState.bagKeepers, newKeeper],
    });
  };

  const handleRemoveKeeper = (id: string) => {
    onUpdateChar({
      ...charState,
      bagKeepers: charState.bagKeepers.filter((b) => b.id !== id),
    });
  };

  const skillOptions = Object.values(QUANAH_EQUIP_SKILLS);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* 18/18 Equipment Skill & Orb Solver */}
      <section className="surface-panel" aria-label="18/18 Equipment Skill & Orb Solver">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">18/18 Equipment Skill &amp; Dimensional Orb Solver</h2>
            <p className="panel-subtitle">
              Exact branch-and-bound matching across equipped armor + {charState.bagKeepers.length} bag keeper(s)
            </p>
          </div>
          <div className="field">
            <label htmlFor="select-build-18">Target 18/18 Build</label>
            <select
              id="select-build-18"
              className="select"
              value={targetBuild}
              onChange={(e) => onChangeTargetBuild(e.target.value as QuanahBuildId)}
            >
              {Object.values(QUANAH_BUILD_PRESETS).map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="kpi-strip" style={{ marginBottom: '14px' }}>
          <div className="kpi-card">
            <span className="kpi-label">Best Match Score</span>
            <span className="kpi-value" style={{ color: 'var(--accent-gold)' }}>
              {solved18.matchedCount} / {solved18.targetTotal}
            </span>
            <span className="kpi-meta">
              Missing:{' '}
              {Object.entries(solved18.missingLines)
                .map(([k, v]) => `${QUANAH_EQUIP_SKILLS[k as QuanahEquipSkillId].name} ×${v}`)
                .join(', ') || 'Complete 18/18'}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Dimensional Orb Cost</span>
            <span className="kpi-value">
              {solved18.orbTransferPlan.totalOrbs} Orb(s) ·{' '}
              {solved18.orbTransferPlan.totalBytesCost.toLocaleString()} Bytes
            </span>
            <span className="kpi-meta">
              1,200 Bytes/Orb · Transfers skills onto 3-socket base
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">One Drop Finishes It</span>
            <span
              className="kpi-value"
              style={{
                color: solved18.oneDropFinishesIt.possible
                  ? 'var(--accent-emerald)'
                  : 'var(--ink-secondary)',
              }}
            >
              {solved18.oneDropFinishesIt.possible
                ? solved18.oneDropFinishesIt.slots
                    .map((s) => s.slot.toUpperCase())
                    .join(', ')
                : solved18.matchedCount === 18
                  ? 'Already 18/18'
                  : 'Needs ≥2 drops'}
            </span>
            <span className="kpi-meta">
              {solved18.oneDropFinishesIt.slots[0]?.requiredSkills
                .map((sk) => QUANAH_EQUIP_SKILLS[sk].name)
                .join(' + ') ?? 'Add bag pieces to check'}
            </span>
          </div>
        </div>

        {/* Best 6-Piece Selection + Prismatic 3/3 Gate Breakdown stacked for zero clipping */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <h3 style={{ fontSize: '13px', marginBottom: '8px' }}>
              Optimal 6-Slot Assignment
            </h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Slot</th>
                    <th>Selected Piece</th>
                    <th>3 Equip Skills</th>
                    <th className="num">Usable Sockets</th>
                  </tr>
                </thead>
                <tbody>
                  {LIBAE_SLOTS.map((slot) => {
                    const p = solved18.bestSet[slot];
                    return (
                      <tr key={slot}>
                        <td style={{ textTransform: 'capitalize' }}>{slot}</td>
                        <td>
                          {p.label ?? p.id}{' '}
                          {p.isEquipped ? (
                            <span className="badge badge-emerald">Equipped</span>
                          ) : (
                            <span className="badge badge-gold">Bag Keeper</span>
                          )}
                        </td>
                        <td style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
                          {p.skills.map((s) => QUANAH_EQUIP_SKILLS[s].name).join(' · ')}
                        </td>
                        <td className="num">{p.usableSocketCount ?? 0}/3</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Prismatic 3/3 Gate Breakdown + Bag Keeper Input */}
          <div>
            <h3 style={{ fontSize: '13px', marginBottom: '8px' }}>
              Active Equipped Skills &amp; Strict 3/3 Prismatic Gate
            </h3>
            <div className="table-wrap" style={{ marginBottom: '12px' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Skill</th>
                    <th className="num">Armor Lines</th>
                    <th className="num">Prismatic</th>
                    <th className="num">Active Lv</th>
                    <th className="num">FD%</th>
                    <th>Gate Status</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.values(activeSkillsEval.bySkill).map((sk) => (
                    <tr key={sk.id}>
                      <td>{sk.name}</td>
                      <td className="num">{sk.rawCount}/3</td>
                      <td className="num">
                        +{sk.prismaticBonusApplied}
                        {sk.prismaticBonusWasted > 0
                          ? ` (${sk.prismaticBonusWasted} blocked)`
                          : ''}
                      </td>
                      <td className="num">Lv.{sk.activeLevel}</td>
                      <td className="num" style={{ color: 'var(--accent-emerald)' }}>
                        +{sk.fdPct}%
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            sk.gateMet ? 'badge-emerald' : 'badge-terracotta'
                          }`}
                        >
                          {sk.gateMet ? '3/3 Unlocked' : 'Need 3/3 Armor'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="surface-elevated">
              <div style={{ fontWeight: 600, fontSize: '12px', marginBottom: '8px' }}>
                Add Bag 3L Keeper Piece
              </div>
              <div className="field-row">
                <select
                  aria-label="Bag Keeper Slot"
                  className="select"
                  value={bagSlot}
                  onChange={(e) => setBagSlot(e.target.value as LibaeArmorSlot)}
                >
                  {LIBAE_SLOTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Skill 1"
                  className="select"
                  value={bagSk1}
                  onChange={(e) => setBagSk1(e.target.value as QuanahEquipSkillId)}
                >
                  {skillOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Skill 2"
                  className="select"
                  value={bagSk2}
                  onChange={(e) => setBagSk2(e.target.value as QuanahEquipSkillId)}
                >
                  {skillOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Skill 3"
                  className="select"
                  value={bagSk3}
                  onChange={(e) => setBagSk3(e.target.value as QuanahEquipSkillId)}
                >
                  {skillOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-sm" onClick={handleAddKeeper}>
                  Add Keeper
                </button>
              </div>
              {charState.bagKeepers.length > 0 && (
                <div style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {charState.bagKeepers.map((bk) => (
                    <span key={bk.id} className="badge">
                      {bk.slot}: {bk.equipSkills.join(' / ')}
                      <button
                        type="button"
                        onClick={() => handleRemoveKeeper(bk.id)}
                        style={{
                          marginLeft: '6px',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: 'var(--accent-terracotta)',
                        }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Jewel Copy, Dust & Dismantle Planner */}
      <section className="surface-panel" aria-label="Jewel and Dust Economy Planner">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Jewel Copies &amp; Dust Planner</h2>
            <p className="panel-subtitle">
              {profile.name} usable colors:{' '}
              {usableColors.map((c) => c.toUpperCase()).join(', ')} · Current Dust:{' '}
              <span className="mono">{charState.dustHeld.toLocaleString()} / 30,000</span>
            </p>
          </div>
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
            Jewel Flat Stats Scaled by %Stat
          </label>
        </div>

        <div className="field-row" style={{ marginBottom: '12px' }}>
          <div className="field">
            <label htmlFor="jewel-color">Jewel Color</label>
            <select
              id="jewel-color"
              className="select"
              value={jColor}
              onChange={(e) => setJColor(e.target.value as JewelColor)}
            >
              <option value="prismatic">Prismatic (3,000 Dust/copy)</option>
              <option value="red">Red (500 Dust/copy)</option>
              <option value="green">Green (500 Dust/copy)</option>
              <option value="gray">Gray (500 Dust/copy)</option>
              <option value="blue">Blue (500 Dust/copy)</option>
              <option value="purple">Purple (500 Dust/copy)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="jewel-from">Current Lv</label>
            <select
              id="jewel-from"
              className="select"
              value={jFromLv}
              onChange={(e) => setJFromLv(Number(e.target.value) as 0 | JewelLevel)}
            >
              {[0, 1, 2, 3, 4].map((lv) => (
                <option key={lv} value={lv}>
                  {lv === 0 ? 'Empty (Lv.0)' : `Lv.${lv}`}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="jewel-to">Target Lv</label>
            <select
              id="jewel-to"
              className="select"
              value={jToLv}
              onChange={(e) => setJToLv(Number(e.target.value) as JewelLevel)}
            >
              {[1, 2, 3, 4, 5].map((lv) => (
                <option key={lv} value={lv}>
                  Lv.{lv}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="jewel-owned">Owned Dupes</label>
            <input
              id="jewel-owned"
              type="number"
              min={0}
              className="input input-num"
              value={jOwned}
              onChange={(e) => setJOwned(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
          <div className="field">
            <label htmlFor="jewel-dust">Dust Held</label>
            <input
              id="jewel-dust"
              type="number"
              min={0}
              max={30000}
              className="input input-num"
              value={charState.dustHeld}
              onChange={(e) =>
                onUpdateChar({
                  ...charState,
                  dustHeld: Math.max(0, Math.min(30000, Number(e.target.value) || 0)),
                })
              }
            />
          </div>
          <div className="field">
            <label htmlFor="jewel-loose-col">Dismantle Loose Colored</label>
            <input
              id="jewel-loose-col"
              type="number"
              min={0}
              className="input input-num"
              value={jLooseColored}
              onChange={(e) => setJLooseColored(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
          <div className="field">
            <label htmlFor="jewel-loose-pri">Dismantle Loose Prism</label>
            <input
              id="jewel-loose-pri"
              type="number"
              min={0}
              className="input input-num"
              value={jLoosePrism}
              onChange={(e) => setJLoosePrism(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
        </div>

        <div className="surface-elevated" style={{ display: 'flex', flexWrap: 'wrap', gap: '18px', fontSize: '12.5px' }}>
          <span>
            Copies Required: <strong className="mono">{jewelPlan.totalCopiesRequired}</strong>
          </span>
          <span>
            After Owned Dupes: <strong className="mono">{jewelPlan.additionalCopiesAfterOwned}</strong>
          </span>
          <span>
            Funded via Dust: <strong className="mono">{jewelPlan.copiesFundableFromDust}</strong>
          </span>
          <span>
            Shortfall Copies:{' '}
            <strong className="mono" style={{ color: 'var(--accent-gold)' }}>
              {jewelPlan.shortfallCopies} ({jewelPlan.shortfallDustForRemainingCopies.toLocaleString()} Dust needed)
            </strong>
          </span>
          {jewelPlan.dustCapExceeded && (
            <span className="badge badge-terracotta">
              30,000 Dust Cap Overflow ({jewelPlan.wastedDust.toLocaleString()} wasted — spend first!)
            </span>
          )}
        </div>

        <div style={{ marginTop: '12px', fontSize: '12px', color: 'var(--ink-secondary)' }} className="mono">
          Socketed Dismantle Dust Yield (Lv.1–5): Colored{' '}
          {([1, 2, 3, 4, 5] as const).map((lv) => getSocketedJewelDustValue('red', lv)).join(' / ')} ·
          Prismatic{' '}
          {([1, 2, 3, 4, 5] as const).map((lv) => getSocketedJewelDustValue('prismatic', lv)).join(' / ')}
        </div>
      </section>
    </div>
  );
}
