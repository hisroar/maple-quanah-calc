import type { OptimizationMode } from '@maple-opt/rate-data';
import type { CharacterState, ServerMode } from '@maple-opt/optimizer';

export interface TopBarProps {
  readonly characters: readonly CharacterState[];
  readonly activeChar: CharacterState;
  readonly optimizationMode: OptimizationMode;
  readonly onSelectCharacter: (charId: string) => void;
  readonly onSwitchServerMode: (mode: ServerMode) => void;
  readonly onChangeOptimizationMode: (mode: OptimizationMode) => void;
}

export function TopBar({
  characters,
  activeChar,
  optimizationMode,
  onSelectCharacter,
  onSwitchServerMode,
  onChangeOptimizationMode,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand-group">
          <h1 className="brand-title">MapleStory Progression Optimizer</h1>
          <span className="brand-subtitle">
            {activeChar.serverMode === 'quanah'
              ? 'Event World: Quanah (v.272)'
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
              Quanah · Erel Light
            </button>
            <button
              id="mode-heroic"
              type="button"
              className={`seg-btn ${activeChar.serverMode === 'heroic' ? 'active' : ''}`}
              onClick={() => onSwitchServerMode('heroic')}
            >
              GMS Heroic · Angelic Buster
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
                {c.name} ({c.serverMode === 'quanah' ? 'Quanah' : 'Heroic'})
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
              >
                Mode A: In-Quanah
              </button>
              <button
                id="opt-mode-post_leap"
                type="button"
                className={`seg-btn ${optimizationMode === 'post_leap' ? 'active' : ''}`}
                onClick={() => onChangeOptimizationMode('post_leap')}
              >
                Mode B: Post-Leap
              </button>
              <button
                id="opt-mode-hybrid"
                type="button"
                className={`seg-btn ${optimizationMode === 'hybrid' ? 'active' : ''}`}
                onClick={() => onChangeOptimizationMode('hybrid')}
              >
                Mode C: Hybrid
              </button>
            </div>
          )}

          <span className="badge badge-emerald" title="100% browser-local passive parsing; zero game process or network hooks">
            Passive Local Mode · Zero Ban Risk
          </span>
        </div>
      </div>
    </header>
  );
}
