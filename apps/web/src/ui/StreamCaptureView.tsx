import { useEffect, useRef, useState } from 'react';
import type { EquipSlot, PotentialTier } from '@maple-opt/rate-data';
import type {
  CvFrameResult,
  ParsedStatWindow,
  ParsedTooltipItem,
} from '@maple-opt/cv-core';
import type { CharacterState, EquipmentItem } from '@maple-opt/optimizer';
import { playCaptureChime } from '../capture/audio.ts';
import {
  CaptureController,
  type CaptureTelemetry,
  type OcrEngineStatus,
} from '../capture/captureController.ts';

export interface StreamCaptureViewProps {
  readonly charState: CharacterState;
  readonly onUpdateChar: (next: CharacterState) => void;
}

interface ReviewItem {
  readonly id: string;
  readonly capturedAt: string;
  readonly kind: 'tooltip' | 'stat_window';
  readonly name: string;
  readonly slot: EquipSlot | 'unknown';
  readonly stars: number;
  readonly itemLevel: number;
  readonly potentialTier: PotentialTier | 'none';
  readonly confidence: number;
  readonly level: 'green' | 'amber' | 'red';
  readonly tooltip?: ParsedTooltipItem;
  readonly statWindow?: ParsedStatWindow;
}

const CHECKLIST_SLOTS: readonly EquipSlot[] = [
  'weapon',
  'secondary',
  'emblem',
  'hat',
  'top',
  'bottom',
  'cape',
  'gloves',
  'shoes',
  'shoulder',
  'badge',
  'face',
  'eye',
  'earring',
  'ring',
  'pendant',
  'belt',
  'heart',
];

export function StreamCaptureView({
  charState,
  onUpdateChar,
}: StreamCaptureViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<CaptureController | null>(null);
  const lastEquipKeyRef = useRef<string>('');
  const lastStatKeyRef = useRef<string>('');

  const [streaming, setStreaming] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [incrementalOnly, setIncrementalOnly] = useState(true);
  const [devices, setDevices] = useState<readonly MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [statusMsg, setStatusMsg] = useState(
    'Ready — choose Screen Share, Offline File, HDMI Device, or run a 1080p Sample Frame.',
  );
  const [telemetryMeta, setTelemetryMeta] = useState<{
    fps: number;
    diff: number;
    elapsedMs: number;
    stable: boolean;
    regions: number;
    ocrStatus: OcrEngineStatus;
    ocrError?: string;
  }>({
    fps: 0,
    diff: 0,
    elapsedMs: 0,
    stable: false,
    regions: 0,
    ocrStatus: 'idle',
  });
  const [lastRawLines, setLastRawLines] = useState<readonly string[]>([]);
  const [reviewQueue, setReviewQueue] = useState<ReviewItem[]>([]);
  const [capturedSlots, setCapturedSlots] = useState<Set<string>>(() => new Set());

  const drawOverlayAndPreview = (t: CaptureTelemetry) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = t.width > 0 ? t.width : 1920;
    const h = t.height > 0 ? t.height : 1080;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    if (t.previewImageData) {
      ctx.putImageData(t.previewImageData, 0, 0);
    } else {
      const video = controllerRef.current?.getActiveVideoElement();
      if (video && video.videoWidth > 0) {
        ctx.drawImage(video, 0, 0, w, h);
      }
    }

    const lineW = Math.max(2, Math.round(w / 480));
    ctx.font = `600 ${Math.max(11, Math.round(w / 95))}px sans-serif`;

    for (const reg of t.result.detectedRegions) {
      const isStat = reg.kind === 'stat_window';
      const stroke = isStat ? '#38bdf8' : '#38a889';
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineW;
      ctx.strokeRect(
        reg.rect.x,
        reg.rect.y,
        reg.rect.width,
        reg.rect.height,
      );

      if (reg.auxRects?.charInfoRect) {
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(
          reg.auxRects.charInfoRect.x,
          reg.auxRects.charInfoRect.y,
          reg.auxRects.charInfoRect.width,
          reg.auxRects.charInfoRect.height,
        );
        ctx.restore();
      }
      if (reg.auxRects?.iconBoxRect) {
        ctx.save();
        ctx.strokeStyle = '#d99b38';
        ctx.lineWidth = Math.max(1, lineW - 1);
        ctx.strokeRect(
          reg.auxRects.iconBoxRect.x,
          reg.auxRects.iconBoxRect.y,
          reg.auxRects.iconBoxRect.width,
          reg.auxRects.iconBoxRect.height,
        );
        ctx.restore();
      }

      const label = isStat ? 'STAT' : 'EQUIP';
      const ly = Math.max(14, reg.rect.y - 4);
      ctx.fillStyle = stroke;
      ctx.fillText(label, reg.rect.x + 2, ly);
    }
  };

  useEffect(() => {
    const ctrl = new CaptureController(
      (t) => {
        setTelemetryMeta({
          fps: t.fps,
          diff: t.diff,
          elapsedMs: t.result.elapsedMs,
          stable: t.stable,
          regions: t.result.detectedRegions.length,
          ocrStatus: t.ocrStatus,
          ocrError: t.ocrError,
        });
        drawOverlayAndPreview(t);

        if (t.ocrError) {
          setStatusMsg(`OCR error: ${t.ocrError}`);
        }

        const res: CvFrameResult = t.result;
        if (!t.stable) return;

        const statusNotes: string[] = [];
        const rawBatch: string[] = [];

        if (res.statWindow) {
          const sw = res.statWindow;
          rawBatch.push(...sw.rawLines);
          const statKey = `${sw.className?.value ?? ''}:${sw.level?.value ?? ''}:${sw.observed.combatPower ?? ''}:${sw.observed.str ?? ''}:${sw.observed.bossDamagePct ?? ''}`;
          if (statKey !== lastStatKeyRef.current) {
            lastStatKeyRef.current = statKey;
            const level =
              sw.overallConfidence >= 0.95
                ? 'green'
                : sw.overallConfidence >= 0.75
                  ? 'amber'
                  : 'red';
            if (level === 'green') {
              playCaptureChime(audioEnabled);
            }
            const entry: ReviewItem = {
              id: `rev-stat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              capturedAt: new Date().toLocaleTimeString(),
              kind: 'stat_window',
              name: `Stat Window (${sw.className?.value ?? charState.classId})`,
              slot: 'unknown',
              stars: 0,
              itemLevel: sw.level?.value ?? charState.level,
              potentialTier: 'none',
              confidence: sw.overallConfidence,
              level,
              statWindow: sw,
            };
            setReviewQueue((prev) => [entry, ...prev].slice(0, 12));
            setCapturedSlots((prev) => new Set([...prev, 'stat_window']));
          }
          statusNotes.push(
            `Stat Window (CP ${sw.observed.combatPower?.toLocaleString() ?? '—'})`,
          );
        }

        if (res.tooltip) {
          const tt = res.tooltip;
          rawBatch.push(...tt.rawLines);
          const equipKey = `${tt.name.value}:${tt.slot.value}:${tt.stars.value}:${tt.potentialLines.map((p) => p.value.label).join('|')}:${tt.jewelSockets.map((j) => j.color).join(',')}`;
          if (equipKey !== lastEquipKeyRef.current) {
            lastEquipKeyRef.current = equipKey;
            const level =
              tt.overallConfidence >= 0.95
                ? 'green'
                : tt.overallConfidence >= 0.75
                  ? 'amber'
                  : 'red';
            if (level === 'green') {
              playCaptureChime(audioEnabled);
            }
            const entry: ReviewItem = {
              id: `rev-eq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              capturedAt: new Date().toLocaleTimeString(),
              kind: 'tooltip',
              name: tt.name.value,
              slot: tt.slot.value,
              stars: tt.stars.value,
              itemLevel: tt.itemLevel.value,
              potentialTier: tt.potentialTier.value,
              confidence: tt.overallConfidence,
              level,
              tooltip: tt,
            };
            setReviewQueue((prev) => [entry, ...prev].slice(0, 12));
            if (tt.slot.value !== 'unknown') {
              setCapturedSlots((prev) => new Set([...prev, tt.slot.value]));
            }
          }
          statusNotes.push(
            `"${tt.name.value}" (${tt.stars.value}★, ${Math.round(tt.overallConfidence * 100)}%)`,
          );
        }

        if (rawBatch.length > 0) {
          setLastRawLines(rawBatch.slice(0, 32));
        }
        if (statusNotes.length > 0) {
          setStatusMsg(`Parsed ${statusNotes.join(' + ')}`);
        }
      },
      () => {
        setStreaming(false);
        setStatusMsg('Screen share stopped.');
      },
    );
    controllerRef.current = ctrl;

    void ctrl.listVideoDevices().then((list) => {
      setDevices(list);
      if (list[0]) setSelectedDeviceId(list[0].deviceId);
    });

    return () => {
      ctrl.dispose();
    };
  }, []);

  const handleStartShare = async () => {
    try {
      lastEquipKeyRef.current = '';
      lastStatKeyRef.current = '';
      await controllerRef.current?.startDisplayCapture();
      setStreaming(true);
      setStatusMsg(
        'Live window share active (passive read-only). Open Stat (S) or hover equipped gear to scan.',
      );
    } catch (err) {
      setStatusMsg(`Display capture cancelled or unavailable: ${(err as Error).message}`);
    }
  };

  const handleStopShare = () => {
    controllerRef.current?.stop();
    setStreaming(false);
    setStatusMsg('Capture stopped.');
  };

  const handleSnapshotNow = () => {
    lastEquipKeyRef.current = '';
    lastStatKeyRef.current = '';
    setStatusMsg('Running immediate local OCR snapshot on current frame...');
    controllerRef.current?.captureSnapshotNow();
  };

  const handleDeviceStart = async () => {
    try {
      lastEquipKeyRef.current = '';
      lastStatKeyRef.current = '';
      await controllerRef.current?.startDeviceCapture(selectedDeviceId || undefined);
      setStreaming(true);
      setStatusMsg('Capture device stream active.');
    } catch (err) {
      setStatusMsg(`Device capture error: ${(err as Error).message}`);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file || !controllerRef.current) return;
    try {
      lastEquipKeyRef.current = '';
      lastStatKeyRef.current = '';
      if (file.type.startsWith('video/') || /\.(mp4|webm|mkv)$/i.test(file.name)) {
        setStatusMsg(`Sampling local video clip "${file.name}" inside browser...`);
        await controllerRef.current.analyzeVideoFile(file, 8);
      } else {
        setStatusMsg(`Analyzing screenshot "${file.name}" with local WASM OCR...`);
        await controllerRef.current.analyzeImageFile(file);
      }
    } catch (err) {
      setStatusMsg(`File parse error: ${(err as Error).message}`);
    }
  };

  const handleSample = (kind: 'hat' | 'hologram' | 'stat_window') => {
    setStatusMsg(`Running local 1920×1080 Web Worker sample (${kind})...`);
    controllerRef.current?.runSampleCapture(kind);
  };

  const updateReviewField = (id: string, patch: Partial<ReviewItem>) => {
    setReviewQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const handleUpsertToCharacter = (rev: ReviewItem) => {
    if (rev.kind === 'stat_window' && rev.statWindow) {
      onUpdateChar({
        ...charState,
        level: rev.statWindow.level?.value ?? charState.level,
        observedStats: {
          ...charState.observedStats,
          ...rev.statWindow.observed,
        },
      });
      setStatusMsg(`Applied Stat Window calibration to ${charState.name}.`);
      return;
    }

    if (rev.tooltip && rev.slot !== 'unknown') {
      const tt = rev.tooltip;
      const existing = charState.equipped.find((eq) => eq.slot === rev.slot);
      const nextEquip: EquipmentItem = {
        id: existing?.id ?? `scan-${rev.slot}-${Date.now()}`,
        name: rev.name,
        slot: rev.slot,
        itemLevel: rev.itemLevel,
        stars: rev.stars,
        baseStat: Object.keys(tt.baseStat).length > 0 ? tt.baseStat : existing?.baseStat ?? {},
        sfStat: Object.keys(tt.sfStat).length > 0 ? tt.sfStat : existing?.sfStat ?? {},
        flameStat: Object.keys(tt.flameStat).length > 0 ? tt.flameStat : existing?.flameStat ?? {},
        flameAllStatPct: tt.flameAllStatPct ?? existing?.flameAllStatPct,
        baseAttack: tt.baseAttack > 0 ? tt.baseAttack : existing?.baseAttack ?? 0,
        sfAttack: tt.sfAttack > 0 ? tt.sfAttack : existing?.sfAttack ?? 0,
        flameAttack: tt.flameAttack > 0 ? tt.flameAttack : existing?.flameAttack ?? 0,
        baseWeaponAttack: existing?.baseWeaponAttack,
        isFlameAdvantaged: existing?.isFlameAdvantaged ?? true,
        potentialTier: rev.potentialTier,
        potentialLines:
          tt.potentialLines.length > 0
            ? tt.potentialLines.map((p) => p.value)
            : existing?.potentialLines ?? [],
        ownedSpares: existing?.ownedSpares ?? 0,
        isLibae: /libae/i.test(rev.name) || existing?.isLibae,
        isHologram: tt.isTemporary.value || existing?.isHologram,
        isMapaeBadge: /mapae/i.test(rev.name) || existing?.isMapaeBadge,
        equipSkills:
          tt.equipSkills.length > 0
            ? tt.equipSkills.map((s) => s.value)
            : existing?.equipSkills,
        socketColors:
          tt.jewelSockets.length > 0
            ? tt.jewelSockets.map((s) => s.color)
            : existing?.socketColors,
        socketedJewels: existing?.socketedJewels,
        spareCategory: existing?.spareCategory,
      };

      const replaced = existing
        ? charState.equipped.map((eq) => (eq.id === existing.id ? nextEquip : eq))
        : [...charState.equipped, nextEquip];

      onUpdateChar({ ...charState, equipped: replaced });
      setStatusMsg(`Upserted "${rev.name}" (${rev.slot}, ${rev.stars}★) to ${charState.name}.`);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Passive Capture Controls */}
      <section className="surface-panel" aria-label="Passive Stream and Offline Capture">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Passive Visual Ingestion (Zero Game Access)</h2>
            <p className="panel-subtitle">
              All frames stay strictly in local browser memory inside a dedicated Web Worker (`@maple-opt/cv-core`).
            </p>
          </div>
          <div className="field-row">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={audioEnabled}
                onChange={(e) => setAudioEnabled(e.target.checked)}
              />
              Audio Chime
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={incrementalOnly}
                onChange={(e) => setIncrementalOnly(e.target.checked)}
              />
              Incremental Slot Updates
            </label>
          </div>
        </div>

        <div className="field-row" style={{ marginBottom: '12px' }}>
          <button
            id="btn-start-share"
            type="button"
            className="btn btn-primary"
            onClick={() => void handleStartShare()}
            disabled={streaming}
          >
            Tier 1: Share Game Window
          </button>
          {streaming && (
            <>
              <button
                id="btn-snapshot-now"
                type="button"
                className="btn"
                onClick={handleSnapshotNow}
              >
                Capture Frame Now
              </button>
              <button id="btn-stop-share" type="button" className="btn" onClick={handleStopShare}>
                Stop Capture
              </button>
            </>
          )}

          <label className="btn" htmlFor="input-offline-file">
            Tier 2: Import Screenshot / Clip
            <input
              id="input-offline-file"
              type="file"
              accept="image/*,video/*"
              style={{ display: 'none' }}
              onChange={(e) => void handleFileUpload(e.target.files?.[0])}
            />
          </label>

          {devices.length > 0 && (
            <div className="field-row" style={{ gap: '6px' }}>
              <select
                id="select-video-device"
                className="select"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
              >
                {devices.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `HDMI Capture Device #${i + 1}`}
                  </option>
                ))}
              </select>
              <button
                id="btn-start-device"
                type="button"
                className="btn"
                onClick={() => void handleDeviceStart()}
              >
                Tier 3: Attach HDMI
              </button>
            </div>
          )}
        </div>

        <div className="field-row" style={{ alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
            Built-in 1080p Pipeline Tester:
          </span>
          <button
            id="btn-sample-hat"
            type="button"
            className="btn btn-sm"
            onClick={() => handleSample('hat')}
          >
            Run 1080p Hat Sample
          </button>
          <button
            id="btn-sample-hologram"
            type="button"
            className="btn btn-sm"
            onClick={() => handleSample('hologram')}
          >
            Run 1080p Hologram Sample
          </button>
          <button
            id="btn-sample-stat"
            type="button"
            className="btn btn-sm"
            onClick={() => handleSample('stat_window')}
          >
            Run 1080p Stat Window Sample
          </button>
          <span style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--accent-gold)' }}>
            {statusMsg}
          </span>
        </div>
      </section>

      <div className="grid-sidebar">
        {/* Live Canvas & ROI Overlay */}
        <section className="surface-panel" aria-label="Capture Preview and ROI Overlay">
          <div className="panel-header">
            <h2 className="panel-title">Local Frame Preview &amp; ROI Overlay</h2>
            <span className="mono" style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
              {telemetryMeta.fps} FPS · Δ {telemetryMeta.diff.toFixed(1)} ·{' '}
              {telemetryMeta.elapsedMs.toFixed(1)} ms · {telemetryMeta.regions} ROI(s) · OCR{' '}
              {telemetryMeta.ocrStatus}
            </span>
          </div>
          <canvas ref={canvasRef} className="preview-canvas" />
          <details style={{ marginTop: '8px', fontSize: '11.5px', color: 'var(--ink-muted)' }}>
            <summary style={{ cursor: 'pointer' }}>
              OCR Diagnostics (WASM: {telemetryMeta.ocrStatus} · Green = Equip, Cyan = Stat)
            </summary>
            {lastRawLines.length === 0 ? (
              <div style={{ marginTop: '6px' }}>No OCR lines extracted yet.</div>
            ) : (
              <pre
                className="mono"
                style={{
                  marginTop: '6px',
                  whiteSpace: 'pre-wrap',
                  maxHeight: '140px',
                  overflowY: 'auto',
                  fontSize: '11px',
                  color: 'var(--ink-secondary)',
                }}
              >
                {lastRawLines.join('\n')}
              </pre>
            )}
          </details>
        </section>

        {/* Confidence Review Queue */}
        <section className="surface-panel" aria-label="CV Confidence Review Queue">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Confidence Review Queue</h2>
              <p className="panel-subtitle">
                Green ≥ 95% · Amber 75–95% · Red &lt; 75% (editable before Upsert)
              </p>
            </div>
            {reviewQueue.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="badge mono">{reviewQueue.length}</span>
                <button
                  id="btn-clear-review-queue"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setReviewQueue([]);
                    lastEquipKeyRef.current = '';
                    lastStatKeyRef.current = '';
                  }}
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          {reviewQueue.length === 0 ? (
            <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
              No stable frames parsed yet. Click one of the 1080p sample buttons above or share your MapleStory window.
            </p>
          ) : (
            <div className="review-queue-list">
              {reviewQueue.map((rev, idx) => (
                <div key={rev.id} className="surface-elevated">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '8px',
                    }}
                  >
                    <span style={{ fontWeight: 600, fontSize: '13px' }}>{rev.name}</span>
                    <span
                      className={`badge ${
                        rev.level === 'green'
                          ? 'badge-emerald'
                          : rev.level === 'amber'
                            ? 'badge-gold'
                            : 'badge-terracotta'
                      }`}
                    >
                      {rev.level.toUpperCase()} {Math.round(rev.confidence * 100)}%
                    </span>
                  </div>

                  {rev.kind === 'tooltip' ? (
                    <div className="field-row" style={{ marginBottom: '8px' }}>
                      <div className="field">
                        <label>Slot</label>
                        <select
                          className="select"
                          value={rev.slot}
                          onChange={(e) =>
                            updateReviewField(rev.id, {
                              slot: e.target.value as EquipSlot | 'unknown',
                            })
                          }
                        >
                          <option value="unknown">unknown</option>
                          {CHECKLIST_SLOTS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label>Stars</label>
                        <input
                          type="number"
                          className="input input-num"
                          style={{ width: '68px' }}
                          value={rev.stars}
                          onChange={(e) =>
                            updateReviewField(rev.id, {
                              stars: Number(e.target.value) || 0,
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Pot</label>
                        <span className="badge">{rev.potentialTier}</span>
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', marginBottom: '8px' }} className="mono">
                      CP {rev.statWindow?.observed.combatPower?.toLocaleString() ?? '—'} ·{' '}
                      Boss {rev.statWindow?.observed.bossDamagePct ?? '—'}% ·{' '}
                      IED {rev.statWindow?.observed.iedPct ?? '—'}%
                    </div>
                  )}

                  {rev.tooltip && (
                    <div style={{ fontSize: '11.5px', color: 'var(--ink-secondary)', marginBottom: '8px' }}>
                      {rev.tooltip.equipSkills.length > 0 && (
                        <div>
                          Skills: {rev.tooltip.equipSkills.map((s) => s.value).join(', ')}
                        </div>
                      )}
                      {rev.tooltip.jewelSockets.length > 0 && (
                        <div className="socket-row" style={{ marginTop: '4px' }}>
                          Sockets:{' '}
                          {rev.tooltip.jewelSockets.map((s, si) => (
                            <span key={si} className={`dot dot-${s.color}`} title={s.color} />
                          ))}
                        </div>
                      )}
                      {rev.tooltip.isTemporary.value && (
                        <div style={{ color: 'var(--accent-terracotta)' }}>
                          Temporary expiry flagged ({rev.tooltip.expiryText})
                        </div>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
                      {rev.capturedAt}
                    </span>
                    <button
                      id={`btn-upsert-${idx}`}
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={rev.kind === 'tooltip' && rev.slot === 'unknown'}
                      onClick={() => handleUpsertToCharacter(rev)}
                    >
                      Upsert to Character
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 18-Slot + Stat Window Guided Capture Checklist */}
      <section className="surface-panel" aria-label="Guided Scan Checklist">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Guided Capture Checklist</h2>
            <p className="panel-subtitle">
              Captured {capturedSlots.size} / {CHECKLIST_SLOTS.length + 1} views this session
            </p>
          </div>
        </div>
        <div className="checklist-grid">
          <div className="checklist-cell">
            <strong>Stat Window</strong>
            <span
              className={`badge ${
                capturedSlots.has('stat_window') ? 'badge-emerald' : ''
              }`}
            >
              {capturedSlots.has('stat_window') ? 'Scanned' : 'Pending'}
            </span>
          </div>
          {CHECKLIST_SLOTS.map((slot) => {
            const done = capturedSlots.has(slot);
            return (
              <div key={slot} className="checklist-cell">
                <strong style={{ textTransform: 'capitalize' }}>{slot}</strong>
                <span className={`badge ${done ? 'badge-emerald' : ''}`}>
                  {done ? 'Captured' : 'Pending'}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
