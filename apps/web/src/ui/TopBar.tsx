import type { OptimizationMode } from '@maple-opt/rate-data';
import type { CharacterState, ServerMode } from '@maple-opt/optimizer';

export interface TopBarProps {
  readonly characters: readonly CharacterState[];
  readonly activeChar: CharacterState;
  readonly optimizationMode: OptimizationMode;
  readonly lastSavedIso: string;
  readonly onSelectCharacter: (charId: string) => void;
  readonly onSwitchServerMode: (mode: ServerMode) => void;
  readonly onChangeOptimizationMode: (mode: OptimizationMode) => void;
}

function formatSavedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Autosaved';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function TopBar({
  characters,
  activeChar,
  optimizationMode,
  lastSavedIso,
  onSelectCharacter,
  onSwitchServerMode,
  onChangeOptimizationMode,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand-group">
          <h1 className="brand-title">MapleStory Gear Progression</h1>
          <span className="brand-subtitle">
            {activeChar.serverMode === 'quanah'
              ? 'Quanah (v.273 · No SSF)'
              : 'GMS Heroic (Reboot)'}
          </span>
        </div>

        <div className="topbar-controls">
          <div className="segmented" role="group" aria-label="Server World Mode">
            <button
              id="mode-quanah"
              type="button"
              className={`seg-btn ${activeChar.serverMode === 'quanah' ? 'active' : ''}`}
              onClick={() => onSwitchServerMode('quanah')}
            >
              Quanah (QC)
            </button>
            <button
              id="mode-heroic"
              type="button"
              className={`seg-btn ${activeChar.serverMode === 'heroic' ? 'active' : ''}`}
              onClick={() => onSwitchServerMode('heroic')}
            >
              Heroic (Meso)
            </button>
          </div>

          <select
            id="select-character"
            className="select"
            aria-label="Active Character"
            value={activeChar.id}
            onChange={(e) => onSelectCharacter(e.target.value)}
          >
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {activeChar.serverMode === 'quanah' && (
            <div className="segmented" role="group" aria-label="Optimization Objective Lens">
              <button
                id="opt-mode-in_quanah"
                type="button"
                className={`seg-btn ${optimizationMode === 'in_quanah' ? 'active' : ''}`}
                onClick={() => onChangeOptimizationMode('in_quanah')}
                title="Optimize for maximum combat power inside Quanah"
              >
                In-Quanah
              </button>
              <button
                id="opt-mode-post_leap"
                type="button"
                className={`seg-btn ${optimizationMode === 'post_leap' ? 'active' : ''}`}
                onClick={() => onChangeOptimizationMode('post_leap')}
                title="Only value permanent items that transfer on World Leap"
              >
                Post-Leap
              </button>
              <button
                id="opt-mode-hybrid"
                type="button"
                className={`seg-btn ${optimizationMode === 'hybrid' ? 'active' : ''}`}
                onClick={() => onChangeOptimizationMode('hybrid')}
                title="50/50 blend of In-Quanah and Post-Leap value"
              >
                Hybrid
              </button>
            </div>
          )}

          <span
            className="badge badge-emerald mono"
            title="All changes autosave immediately to localStorage + IndexedDB"
          >
            ✓ Saved {formatSavedTime(lastSavedIso)}
          </span>
        </div>
      </div>
    </header>
  );
}
