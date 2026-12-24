import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_HEROIC_FARM_RATES,
  DEFAULT_QUANAH_FARM_RATES,
  enumerateUpgradeCandidates,
  pruneExpiredEquipment,
  type CharacterState,
  type FarmRates,
  type OptimizerConfig,
  type ServerMode,
} from '@maple-opt/optimizer';
import {
  loadWorkspace,
  loadWorkspaceSync,
  saveWorkspace,
  type AppTab,
  type WorkspaceSnapshot,
  type WorkspaceUiPrefs,
} from './state/storage.ts';
import { TopBar } from './ui/TopBar.tsx';
import { StatWindowView } from './ui/StatWindowView.tsx';
import { GearGridView } from './ui/GearGridView.tsx';
import { OptimizerView } from './ui/OptimizerView.tsx';

function pruneWorkspaceSnapshot(snap: WorkspaceSnapshot): {
  readonly next: WorkspaceSnapshot;
  readonly notices: readonly string[];
} {
  const notices: string[] = [];
  let anyRemoved = false;
  const characters = snap.characters.map((c) => {
    const res = pruneExpiredEquipment(c);
    if (res.removed.length > 0) {
      anyRemoved = true;
      for (const item of res.removed) {
        const exp = item.expiresAtIso
          ? item.expiresAtIso.replace('T', ' ').replace(':00Z', ' UTC')
          : 'UTC';
        notices.push(
          `Auto-removed expired temporary item "${item.name}" from ${c.name} (expired ${exp})`,
        );
      }
      return res.state;
    }
    return c;
  });
  return {
    next: anyRemoved ? { ...snap, characters } : snap,
    notices,
  };
}

export function App() {
  // Synchronous hydration from localStorage so reload never flashes default data
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() =>
    loadWorkspaceSync(),
  );
  const [expiryNotices, setExpiryNotices] = useState<readonly string[]>([]);
  const workspaceRef = useRef<WorkspaceSnapshot>(workspace);
  workspaceRef.current = workspace;

  const persistWorkspace = (next: WorkspaceSnapshot) => {
    const stamped: WorkspaceSnapshot = {
      ...next,
      savedAtIso: new Date().toISOString(),
    };
    setWorkspace(stamped);
    void saveWorkspace(stamped);
  };

  // Also hydrate from IndexedDB if newer
  useEffect(() => {
    void loadWorkspace().then((loaded) => {
      const { next, notices } = pruneWorkspaceSnapshot(loaded);
      setWorkspace(next);
      if (notices.length > 0) {
        setExpiryNotices((prev) => [...new Set([...prev, ...notices])]);
        void saveWorkspace(next);
      }
    });
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const { next, notices } = pruneWorkspaceSnapshot(workspaceRef.current);
      if (notices.length > 0) {
        persistWorkspace(next);
        setExpiryNotices((prev) => [...new Set([...prev, ...notices])]);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeChar = useMemo(
    () =>
      workspace.characters.find((c) => c.id === workspace.activeCharacterId) ??
      workspace.characters[0]!,
    [workspace],
  );

  const ui = workspace.uiPrefs;

  const updateUiPrefs = (patch: Partial<WorkspaceUiPrefs>) => {
    persistWorkspace({
      ...workspace,
      uiPrefs: {
        ...ui,
        ...patch,
      },
    });
  };

  const effectiveFarmRates =
    activeChar.serverMode === 'quanah'
      ? workspace.quanahFarmRates
      : workspace.heroicFarmRates;

  const optimizerConfig: OptimizerConfig = useMemo(
    () => ({
      serverMode: activeChar.serverMode,
      optimizationMode: ui.optimizationMode,
      combatContext: {
        isBoss: ui.isBoss,
        enemyPdrPct: ui.enemyPdrPct,
      },
      // Post-v.273: Quanah has NO Sunny Sunday / SSF events
      sfEvents:
        activeChar.serverMode === 'heroic'
          ? {
              shiningStarForce: ui.heroicShiningSf,
              thirtyPctOffCost: ui.heroicThirtyOff,
              sunnySunday30PctLessBoom: ui.heroicBoomReduction,
              fiveTenFifteen: ui.heroicFiveTenFifteen,
            }
          : {},
      sfSafeguard15To17: ui.heroicSafeguard15To17,
      heroicCubePreference: ui.heroicCubePreference,
      heroicFlameType: ui.heroicFlameType,
      dmt: activeChar.serverMode === 'heroic' ? ui.dmt : false,
      farmRates: effectiveFarmRates,
      sortBy:
        activeChar.serverMode === 'quanah' ? ui.sortByQuanah : ui.sortByHeroic,
    }),
    [activeChar.serverMode, ui, effectiveFarmRates],
  );

  const report = useMemo(
    () => enumerateUpgradeCandidates(activeChar, optimizerConfig),
    [activeChar, optimizerConfig],
  );

  const handleUpdateChar = (nextChar: CharacterState) => {
    persistWorkspace({
      ...workspace,
      characters: workspace.characters.map((c) =>
        c.id === nextChar.id ? nextChar : c,
      ),
    });
  };

  const handleAddCharacter = (newChar: CharacterState) => {
    persistWorkspace({
      ...workspace,
      characters: [...workspace.characters, newChar],
      activeCharacterId: newChar.id,
    });
  };

  const handleSwitchServerMode = (mode: ServerMode) => {
    const target = workspace.characters.find((c) => c.serverMode === mode);
    persistWorkspace({
      ...workspace,
      activeCharacterId: target ? target.id : workspace.activeCharacterId,
      uiPrefs: {
        ...ui,
        enemyPdrPct: mode === 'heroic' ? 380 : 300,
        isBoss: true,
      },
    });
  };

  const handleUpdateConfigPatch = (patch: Partial<OptimizerConfig>) => {
    const nextPrefs: { -readonly [K in keyof WorkspaceUiPrefs]?: WorkspaceUiPrefs[K] } = {};
    if (patch.combatContext) {
      if (patch.combatContext.isBoss !== undefined) {
        nextPrefs.isBoss = patch.combatContext.isBoss;
      }
      if (patch.combatContext.enemyPdrPct !== undefined) {
        nextPrefs.enemyPdrPct = patch.combatContext.enemyPdrPct;
      }
    }
    if (patch.sortBy) {
      if (activeChar.serverMode === 'quanah') {
        nextPrefs.sortByQuanah = patch.sortBy;
      } else {
        nextPrefs.sortByHeroic = patch.sortBy;
      }
    }
    if (patch.sfEvents) {
      nextPrefs.heroicShiningSf = Boolean(patch.sfEvents.shiningStarForce);
      nextPrefs.heroicThirtyOff = Boolean(patch.sfEvents.thirtyPctOffCost);
      nextPrefs.heroicBoomReduction = Boolean(
        patch.sfEvents.sunnySunday30PctLessBoom,
      );
      nextPrefs.heroicFiveTenFifteen = Boolean(patch.sfEvents.fiveTenFifteen);
    }
    if (patch.heroicCubePreference !== undefined) {
      nextPrefs.heroicCubePreference = patch.heroicCubePreference;
    }
    if (patch.heroicFlameType !== undefined) {
      nextPrefs.heroicFlameType = patch.heroicFlameType;
    }
    if (patch.dmt !== undefined) {
      nextPrefs.dmt = patch.dmt;
    }
    updateUiPrefs(nextPrefs);
  };

  const handleUpdateFarmRates = (rates: FarmRates) => {
    if (activeChar.serverMode === 'quanah') {
      persistWorkspace({
        ...workspace,
        quanahFarmRates: rates ?? DEFAULT_QUANAH_FARM_RATES,
      });
    } else {
      persistWorkspace({
        ...workspace,
        heroicFarmRates: rates ?? DEFAULT_HEROIC_FARM_RATES,
      });
    }
  };

  const setActiveTab = (tab: AppTab) => updateUiPrefs({ activeTab: tab });
  const cpDiag = report.reconciled.combatPowerEvaluation?.diagnostics;

  return (
    <div className="app-shell">
      <TopBar
        characters={workspace.characters}
        activeChar={activeChar}
        optimizationMode={ui.optimizationMode}
        lastSavedIso={workspace.savedAtIso}
        onSelectCharacter={(id) =>
          persistWorkspace({ ...workspace, activeCharacterId: id })
        }
        onSwitchServerMode={handleSwitchServerMode}
        onChangeOptimizationMode={(mode) =>
          updateUiPrefs({ optimizationMode: mode })
        }
      />

      <nav className="nav-bar" aria-label="Primary Sections">
        <div className="nav-tabs">
          <button
            id="tab-stats"
            type="button"
            className={`nav-tab ${ui.activeTab === 'stats' ? 'active' : ''}`}
            onClick={() => setActiveTab('stats')}
          >
            1. Stat Window &amp; CP{' '}
            {cpDiag?.isExactMatch ? '✓' : ''}
          </button>
          <button
            id="tab-gear"
            type="button"
            className={`nav-tab ${ui.activeTab === 'gear' ? 'active' : ''}`}
            onClick={() => setActiveTab('gear')}
          >
            2. Equipment Grid ({activeChar.equipped.length})
          </button>
          <button
            id="tab-optimizer"
            type="button"
            className={`nav-tab ${ui.activeTab === 'optimizer' ? 'active' : ''}`}
            onClick={() => setActiveTab('optimizer')}
          >
            3. Upgrade Advisor
            {report.bestTrack ? ` · ★ ${report.bestTrack.label}` : ''}
          </button>
        </div>
      </nav>

      <main className="main-container">
        {expiryNotices.length > 0 && (
          <div className="notice-banner" role="status">
            <span>{expiryNotices.join(' · ')}</span>
            <button
              id="btn-dismiss-expiry-notices"
              type="button"
              className="btn btn-sm"
              onClick={() => setExpiryNotices([])}
            >
              Dismiss
            </button>
          </div>
        )}

        {ui.activeTab === 'stats' && (
          <StatWindowView
            charState={activeChar}
            reconciled={report.reconciled}
            onUpdateChar={handleUpdateChar}
            onAddCharacter={handleAddCharacter}
          />
        )}

        {ui.activeTab === 'gear' && (
          <GearGridView
            charState={activeChar}
            reconciled={report.reconciled}
            sfEvents={optimizerConfig.sfEvents}
            farmRates={effectiveFarmRates}
            onUpdateChar={handleUpdateChar}
          />
        )}

        {ui.activeTab === 'optimizer' && (
          <OptimizerView
            charState={activeChar}
            config={optimizerConfig}
            report={report}
            onUpdateChar={handleUpdateChar}
            onUpdateConfig={handleUpdateConfigPatch}
            onUpdateFarmRates={handleUpdateFarmRates}
          />
        )}
      </main>
    </div>
  );
}
