import { useEffect, useMemo, useRef, useState } from 'react';
import type { OptimizationMode, QuanahBuildId } from '@maple-opt/rate-data';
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
  createDefaultWorkspace,
  loadWorkspace,
  saveWorkspace,
  type WorkspaceSnapshot,
} from './state/storage.ts';
import { TopBar } from './ui/TopBar.tsx';
import { OptimizerView } from './ui/OptimizerView.tsx';
import { GearInspectorView } from './ui/GearInspectorView.tsx';
import { StreamCaptureView } from './ui/StreamCaptureView.tsx';
import { QuanahToolsView } from './ui/QuanahToolsView.tsx';
import { CalculatorsLabView } from './ui/CalculatorsLabView.tsx';

type AppTab = 'optimizer' | 'gear' | 'capture' | 'quanah' | 'calculators';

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
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() =>
    createDefaultWorkspace(),
  );
  const [activeTab, setActiveTab] = useState<AppTab>('optimizer');
  const [expiryNotices, setExpiryNotices] = useState<readonly string[]>([]);
  const [optimizationMode, setOptimizationMode] =
    useState<OptimizationMode>('in_quanah');
  const [targetBuild18, setTargetBuild18] = useState<QuanahBuildId>('eu_18_18');
  const [configPatch, setConfigPatch] = useState<Partial<OptimizerConfig>>({
    combatContext: { isBoss: true, enemyPdrPct: 300 },
    heroicCubePreference: 'auto',
    heroicFlameType: 'eternal',
    sfSafeguard15To17: true,
    sortBy: 'fdPerHour',
  });
  const workspaceRef = useRef<WorkspaceSnapshot>(workspace);
  workspaceRef.current = workspace;

  const persistWorkspace = (next: WorkspaceSnapshot) => {
    setWorkspace(next);
    void saveWorkspace(next);
  };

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
        setWorkspace(next);
        void saveWorkspace(next);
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

  // Redirect away from Quanah Tools if currently viewing a Heroic character
  useEffect(() => {
    if (activeChar.serverMode === 'heroic' && activeTab === 'quanah') {
      setActiveTab('optimizer');
    }
  }, [activeChar.serverMode, activeTab]);

  const effectiveFarmRates =
    activeChar.serverMode === 'quanah'
      ? workspace.quanahFarmRates
      : workspace.heroicFarmRates;

  const optimizerConfig: OptimizerConfig = useMemo(
    () => ({
      serverMode: activeChar.serverMode,
      optimizationMode,
      combatContext:
        configPatch.combatContext ?? {
          isBoss: true,
          enemyPdrPct: activeChar.serverMode === 'heroic' ? 380 : 300,
        },
      sfEvents: configPatch.sfEvents,
      sfSafeguard15To17: configPatch.sfSafeguard15To17 ?? true,
      heroicCubePreference: configPatch.heroicCubePreference ?? 'auto',
      heroicFlameType: configPatch.heroicFlameType ?? 'eternal',
      dmt: configPatch.dmt ?? false,
      farmRates: effectiveFarmRates,
      targetBuild18of18: targetBuild18,
      sortBy: configPatch.sortBy ?? 'fdPerHour',
    }),
    [activeChar.serverMode, optimizationMode, configPatch, effectiveFarmRates, targetBuild18],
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
    const exists = workspace.characters.some((c) => c.id === newChar.id);
    persistWorkspace({
      ...workspace,
      characters: exists
        ? workspace.characters.map((c) => (c.id === newChar.id ? newChar : c))
        : [...workspace.characters, newChar],
      activeCharacterId: newChar.id,
    });
  };

  const handleSwitchServerMode = (mode: ServerMode) => {
    const target = workspace.characters.find((c) => c.serverMode === mode);
    if (target) {
      persistWorkspace({ ...workspace, activeCharacterId: target.id });
    }
    setConfigPatch((prev) => ({
      ...prev,
      combatContext: {
        isBoss: true,
        enemyPdrPct: mode === 'heroic' ? 380 : 300,
      },
    }));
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

  return (
    <div className="app-shell">
      <TopBar
        characters={workspace.characters}
        activeChar={activeChar}
        optimizationMode={optimizationMode}
        onSelectCharacter={(id) =>
          persistWorkspace({ ...workspace, activeCharacterId: id })
        }
        onSwitchServerMode={handleSwitchServerMode}
        onChangeOptimizationMode={setOptimizationMode}
      />

      <nav className="nav-bar" aria-label="Primary Sections">
        <div className="nav-tabs">
          <button
            id="tab-optimizer"
            type="button"
            className={`nav-tab ${activeTab === 'optimizer' ? 'active' : ''}`}
            onClick={() => setActiveTab('optimizer')}
          >
            Upgrade Optimizer
          </button>
          <button
            id="tab-gear"
            type="button"
            className={`nav-tab ${activeTab === 'gear' ? 'active' : ''}`}
            onClick={() => setActiveTab('gear')}
          >
            Gear &amp; Stats ({activeChar.equipped.length})
          </button>
          <button
            id="tab-capture"
            type="button"
            className={`nav-tab ${activeTab === 'capture' ? 'active' : ''}`}
            onClick={() => setActiveTab('capture')}
          >
            Stream Capture (CV)
          </button>
          {activeChar.serverMode === 'quanah' && (
            <button
              id="tab-quanah"
              type="button"
              className={`nav-tab ${activeTab === 'quanah' ? 'active' : ''}`}
              onClick={() => setActiveTab('quanah')}
            >
              18/18 &amp; Jewels
            </button>
          )}
          <button
            id="tab-calculators"
            type="button"
            className={`nav-tab ${activeTab === 'calculators' ? 'active' : ''}`}
            onClick={() => setActiveTab('calculators')}
          >
            Probability Lab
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
        {activeTab === 'optimizer' && (
          <OptimizerView
            charState={activeChar}
            config={optimizerConfig}
            report={report}
            onUpdateChar={handleUpdateChar}
            onUpdateConfig={(next) => setConfigPatch(next)}
            onUpdateFarmRates={handleUpdateFarmRates}
          />
        )}

        {activeTab === 'gear' && (
          <GearInspectorView
            charState={activeChar}
            reconciled={report.reconciled}
            onUpdateChar={handleUpdateChar}
            onAddCharacter={handleAddCharacter}
          />
        )}

        {activeTab === 'capture' && (
          <StreamCaptureView
            charState={activeChar}
            onUpdateChar={handleUpdateChar}
          />
        )}

        {activeTab === 'quanah' && activeChar.serverMode === 'quanah' && (
          <QuanahToolsView
            charState={activeChar}
            targetBuild={targetBuild18}
            onChangeTargetBuild={setTargetBuild18}
            onUpdateChar={handleUpdateChar}
          />
        )}

        {activeTab === 'calculators' && (
          <CalculatorsLabView serverMode={activeChar.serverMode} />
        )}
      </main>
    </div>
  );
}
