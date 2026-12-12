import { useEffect, useRef, useState } from 'react';
import {
  QUANAH_LIBAE_SKILL_SLOTS,
  classifyEquipmentCapabilities,
  isDropMesoEligibleSlot,
  type EquipSlot,
  type PotentialTier,
} from '@maple-opt/rate-data';
import type {
  CvFrameResult,
  ParsedStatWindow,
  ParsedTooltipItem,
} from '@maple-opt/cv-core';
import type {
  CharacterState,
  EquipmentItem,
  EquipmentRole,
  PotentialLineEntry,
} from '@maple-opt/optimizer';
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
  readonly gearRole?: EquipmentRole;
  readonly stars: number;
  readonly itemLevel: number;
  readonly potentialTier: PotentialTier | 'none';
  readonly potentialLines?: readonly PotentialLineEntry[];
  readonly applied?: boolean;
  readonly confidence: number;
  readonly level: 'green' | 'amber' | 'red';
  readonly expiresAtIso?: string;
  readonly tooltip?: ParsedTooltipItem;
  readonly statWindow?: ParsedStatWindow;
}

const LIBAE_SLOT_SET = new Set<string>(QUANAH_LIBAE_SKILL_SLOTS);
function isLibaeSlot(slot: EquipSlot | 'unknown'): boolean {
  return LIBAE_SLOT_SET.has(slot);
}

const REVIEW_QUEUE_SAFETY_CAP = 200;

function normalizeQueueName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function boundedEditDistance(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 4) return Math.abs(la - lb);
  let prev = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    const curr = [i];
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = curr;
  }
  return prev[lb]!;
}

function serializePotentialLines(pots?: readonly PotentialLineEntry[]): string {
  return (pots ?? []).map((p) => `${p.statKind}:${p.value}`).join('|');
}

function isSameQueuedItem(existing: ReviewItem, next: ReviewItem): boolean {
  if (
    existing.kind !== 'tooltip' ||
    next.kind !== 'tooltip' ||
    existing.slot !== next.slot ||
    next.slot === 'unknown'
  ) {
    return false;
  }
  const normExisting = normalizeQueueName(existing.name);
  const normNext = normalizeQueueName(next.name);
  if (!normExisting || !normNext) return false;
  if (
    normExisting === 'unknownequipment' ||
    normNext === 'unknownequipment'
  ) {
    return normExisting === normNext;
  }
  if (next.slot === 'ring' || next.slot === 'pendant') {
    const existingPots = serializePotentialLines(existing.potentialLines);
    const nextPots = serializePotentialLines(next.potentialLines);
    return (
      normExisting === normNext &&
      existing.stars === next.stars &&
      (existingPots === nextPots || !existingPots || !nextPots)
    );
  }
  return normExisting === normNext || boundedEditDistance(normExisting, normNext) <= 3;
}

const STAT_KIND_LABELS: Readonly<Record<string, string>> = {
  attPct: 'Attack Power',
  mattPct: 'Magic ATT',
  bossDmgPct: 'Boss Damage',
  dmgPct: 'Damage',
  iedPct: 'IED',
  critDmgPct: 'Critical Damage',
  critRatePct: 'Critical Rate',
  allStatPct: 'All Stats',
  strPct: 'STR',
  dexPct: 'DEX',
  intPct: 'INT',
  lukPct: 'LUK',
  hpPct: 'Max HP',
  mpPct: 'Max MP',
  mesoPct: 'Mesos Obtained',
  dropPct: 'Item Drop Rate',
  cdrSec: 'Skill Cooldown',
};

function formatPotentialPrefix(entry: PotentialLineEntry): string {
  const baseName = STAT_KIND_LABELS[entry.statKind] ?? entry.statKind;
  return entry.statKind === 'cdrSec' ? `${baseName} -` : `${baseName} +`;
}

function formatPotentialLabel(entry: PotentialLineEntry, val: number): string {
  const suffix = entry.statKind === 'cdrSec' ? 's' : '%';
  return `${formatPotentialPrefix(entry)}${val}${suffix}`;
}

function applyReviewItemToCharacter(
  state: CharacterState,
  rev: ReviewItem,
  uniqueSuffix: string,
): CharacterState | null {
  if (rev.kind === 'stat_window' && rev.statWindow) {
    return {
      ...state,
      level: rev.statWindow.level?.value ?? state.level,
      observedStats: {
        ...state.observedStats,
        ...rev.statWindow.observed,
      },
    };
  }

  if (rev.tooltip && rev.slot !== 'unknown') {
    const tt = rev.tooltip;
    const allowLibaeExtras = isLibaeSlot(rev.slot);
    const revRole: EquipmentRole =
      isDropMesoEligibleSlot(rev.slot) && rev.gearRole === 'drop'
        ? 'drop'
        : 'damage';
    const multiSlotCap = rev.slot === 'ring' ? 4 : rev.slot === 'pendant' ? 2 : 1;
    // Partition Damage vs Drop accessories so Drop items never overwrite Bossing gear
    const sameRoleSlotItems = state.equipped.filter(
      (eq) => eq.slot === rev.slot && (eq.gearRole ?? 'damage') === revRole,
    );
    const matchedByName = sameRoleSlotItems.find(
      (eq) => eq.name.toLowerCase() === rev.name.trim().toLowerCase(),
    );
    const existing =
      multiSlotCap > 1
        ? matchedByName ??
          (sameRoleSlotItems.length >= multiSlotCap
            ? sameRoleSlotItems[0]
            : undefined)
        : sameRoleSlotItems[0];

    const resolvedPots =
      rev.potentialLines && rev.potentialLines.length > 0
        ? rev.potentialLines
        : tt.potentialLines.length > 0
          ? tt.potentialLines.map((p) => p.value)
          : existing?.potentialLines ?? [];

    const caps = classifyEquipmentCapabilities(rev.name, rev.slot, {
      isMapaeBadge: /mapae/i.test(rev.name) || existing?.isMapaeBadge,
      isHologram: tt.isTemporary.value || existing?.isHologram,
      starForceBlockedByOcr: tt.canStarForce === false,
      flameBlockedByOcr: tt.canFlame === false,
      potentialBlockedByOcr: tt.canPotential === false,
      serverMode: state.serverMode,
    });

    const nextEquip: EquipmentItem = {
      id: existing?.id ?? `scan-${rev.slot}-${revRole}-${Date.now()}-${uniqueSuffix}`,
      name: rev.name,
      slot: rev.slot,
      gearRole: isDropMesoEligibleSlot(rev.slot) ? revRole : 'damage',
      itemLevel: rev.itemLevel,
      stars: caps.canStarForce ? rev.stars : 0,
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
      potentialLines: resolvedPots,
      ownedSpares: existing?.ownedSpares ?? 0,
      canStarForce: tt.canStarForce === false ? false : existing?.canStarForce,
      canFlame: tt.canFlame === false ? false : existing?.canFlame,
      canPotential: tt.canPotential === false ? false : existing?.canPotential,
      isSpecialSkillRing: caps.isSpecialSkillRing || existing?.isSpecialSkillRing,
      sfPreset: existing?.sfPreset,
      sfCustomModes: existing?.sfCustomModes,
      isLibae: /libae/i.test(rev.name) || existing?.isLibae,
      isHologram: tt.isTemporary.value || existing?.isHologram,
      expiresAtIso: tt.isTemporary.value
        ? (rev.expiresAtIso ?? existing?.expiresAtIso)
        : undefined,
      isMapaeBadge: /mapae/i.test(rev.name) || existing?.isMapaeBadge,
      equipSkills: allowLibaeExtras
        ? tt.equipSkills.length > 0
          ? tt.equipSkills.map((s) => s.value)
          : existing?.equipSkills
        : undefined,
      socketColors: allowLibaeExtras
        ? tt.jewelSockets.length > 0
          ? tt.jewelSockets.map((s) => s.color)
          : existing?.socketColors
        : undefined,
      socketedJewels: allowLibaeExtras ? existing?.socketedJewels : undefined,
      spareCategory: existing?.spareCategory ?? caps.recommendedSpareCategory,
    };

    const replaced = existing
      ? state.equipped.map((eq) => (eq.id === existing.id ? nextEquip : eq))
      : [...state.equipped, nextEquip];

    return { ...state, equipped: replaced };
  }

  return null;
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
  const [confirmClearGear, setConfirmClearGear] = useState(false);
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

  const slotCounts = new Map<EquipSlot, number>();
  for (const eq of charState.equipped) {
    slotCounts.set(eq.slot, (slotCounts.get(eq.slot) ?? 0) + 1);
  }
  const presentSlots = CHECKLIST_SLOTS.filter(
    (slot) => (slotCounts.get(slot) ?? 0) > 0,
  ).length;
  const statCalibrated =
    capturedSlots.has('stat_window') ||
    Boolean(charState.observedStats?.combatPower);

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
              applied: false,
              confidence: sw.overallConfidence,
              level,
              statWindow: sw,
            };
            setReviewQueue((prev) =>
              [entry, ...prev.filter((item) => item.kind !== 'stat_window')].slice(
                0,
                REVIEW_QUEUE_SAFETY_CAP,
              ),
            );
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
            const itemCaps =
              tt.slot.value !== 'unknown'
                ? classifyEquipmentCapabilities(tt.name.value, tt.slot.value, {
                    serverMode: charState.serverMode,
                  })
                : undefined;
            const hasDropOrMesoLine = tt.potentialLines.some(
              (p) => p.value.statKind === 'dropPct' || p.value.statKind === 'mesoPct',
            );
            const autoGearRole: EquipmentRole =
              tt.slot.value !== 'unknown' &&
              isDropMesoEligibleSlot(tt.slot.value) &&
              (hasDropOrMesoLine || Boolean(itemCaps?.isGreedPendant))
                ? 'drop'
                : 'damage';
            const entry: ReviewItem = {
              id: `rev-eq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              capturedAt: new Date().toLocaleTimeString(),
              kind: 'tooltip',
              name: tt.name.value,
              slot: tt.slot.value,
              gearRole: autoGearRole,
              stars: tt.stars.value,
              itemLevel: tt.itemLevel.value,
              potentialTier: tt.potentialTier.value,
              potentialLines: tt.potentialLines.map((p) => ({ ...p.value })),
              applied: false,
              confidence: tt.overallConfidence,
              level,
              expiresAtIso: tt.expiresAtIso,
              tooltip: tt,
            };
            setReviewQueue((prev) => {
              const match = prev.find((item) => isSameQueuedItem(item, entry));
              if (match) {
                const sameValues =
                  match.name === entry.name &&
                  match.stars === entry.stars &&
                  match.potentialTier === entry.potentialTier &&
                  serializePotentialLines(match.potentialLines) ===
                    serializePotentialLines(entry.potentialLines);
                const updated: ReviewItem = {
                  ...entry,
                  applied: sameValues ? match.applied : false,
                };
                return [updated, ...prev.filter((item) => item.id !== match.id)].slice(
                  0,
                  REVIEW_QUEUE_SAFETY_CAP,
                );
              }
              return [entry, ...prev].slice(0, REVIEW_QUEUE_SAFETY_CAP);
            });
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
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              ...patch,
              applied: 'applied' in patch ? patch.applied : false,
            }
          : item,
      ),
    );
  };

  const updatePotentialLineValue = (
    id: string,
    lineIdx: number,
    nextVal: number,
  ) => {
    setReviewQueue((prev) =>
      prev.map((item) => {
        if (item.id !== id || !item.potentialLines) return item;
        const nextPots = item.potentialLines.map((p, idx) =>
          idx === lineIdx
            ? { ...p, value: nextVal, label: formatPotentialLabel(p, nextVal) }
            : p,
        );
        return { ...item, potentialLines: nextPots, applied: false };
      }),
    );
  };

  const handleUpsertToCharacter = (rev: ReviewItem) => {
    const nextState = applyReviewItemToCharacter(charState, rev, 'single');
    if (!nextState) return;
    onUpdateChar(nextState);
    setReviewQueue((prev) =>
      prev.map((item) => (item.id === rev.id ? { ...item, applied: true } : item)),
    );
    setStatusMsg(
      rev.kind === 'stat_window'
        ? `Applied Stat Window calibration to ${nextState.name}.`
        : `Upserted "${rev.name}" (${rev.slot}, ${rev.stars}★) to ${nextState.name}.`,
    );
  };

  const pendingQueueItems = reviewQueue.filter(
    (rev) => !rev.applied && (rev.kind === 'stat_window' || rev.slot !== 'unknown'),
  );

  const handleUpsertAll = () => {
    if (pendingQueueItems.length === 0) return;
    let nextState = charState;
    const appliedIds = new Set<string>();
    const oldestFirst = [...pendingQueueItems].reverse();
    for (let i = 0; i < oldestFirst.length; i++) {
      const rev = oldestFirst[i]!;
      const updated = applyReviewItemToCharacter(nextState, rev, String(i));
      if (updated) {
        nextState = updated;
        appliedIds.add(rev.id);
      }
    }
    if (appliedIds.size === 0) return;
    onUpdateChar(nextState);
    setReviewQueue((prev) =>
      prev.map((item) => (appliedIds.has(item.id) ? { ...item, applied: true } : item)),
    );
    setStatusMsg(`Upserted ${appliedIds.size} queued item(s) to ${nextState.name}.`);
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
                Green ≥ 95% · Amber 75–95% · Red &lt; 75% (unlimited sweep queue · inline editable)
              </p>
            </div>
            {reviewQueue.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {pendingQueueItems.length > 0 && (
                  <button
                    id="btn-upsert-all-queue"
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleUpsertAll}
                  >
                    Upsert All ({pendingQueueItems.length})
                  </button>
                )}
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
                      gap: '8px',
                      marginBottom: '8px',
                    }}
                  >
                    <span style={{ fontWeight: 600, fontSize: '13px' }}>{rev.name}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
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
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ padding: '1px 6px', lineHeight: 1.2 }}
                        title="Remove from review queue"
                        aria-label={`Remove ${rev.name} from review queue`}
                        onClick={() =>
                          setReviewQueue((prev) => prev.filter((item) => item.id !== rev.id))
                        }
                      >
                        ×
                      </button>
                    </div>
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
                      {rev.slot !== 'unknown' && isDropMesoEligibleSlot(rev.slot) && (
                        <div className="field">
                          <label>Role</label>
                          <select
                            className="select"
                            aria-label={`${rev.name} gear role`}
                            value={rev.gearRole ?? 'damage'}
                            onChange={(e) =>
                              updateReviewField(rev.id, {
                                gearRole: e.target.value as EquipmentRole,
                              })
                            }
                          >
                            <option value="damage">Bossing</option>
                            <option value="drop">Drop / Farm</option>
                          </select>
                        </div>
                      )}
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
                      {rev.potentialLines && rev.potentialLines.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '6px' }}>
                          {rev.potentialLines.map((p, pi) => {
                            const note = rev.tooltip?.potentialLines[pi]?.notes;
                            const suffix = p.statKind === 'cdrSec' ? 's' : '%';
                            return (
                              <div
                                key={`${rev.id}-pot-${pi}`}
                                className="mono"
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  flexWrap: 'wrap',
                                  fontSize: '11px',
                                }}
                              >
                                <span>{formatPotentialPrefix(p)}</span>
                                <input
                                  type="number"
                                  className="input input-num"
                                  style={{ width: '54px', padding: '2px 5px', fontSize: '11px' }}
                                  value={p.value}
                                  aria-label={`${rev.name} potential line ${pi + 1}`}
                                  onChange={(e) =>
                                    updatePotentialLineValue(
                                      rev.id,
                                      pi,
                                      Number(e.target.value) || 0,
                                    )
                                  }
                                />
                                <span>{suffix}</span>
                                {note && (
                                  <span style={{ color: 'var(--accent-gold)', fontSize: '10.5px' }}>
                                    ({note})
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        rev.potentialTier !== 'none' && (
                          <div style={{ color: 'var(--ink-muted)', marginBottom: '4px' }}>
                            Potentials: (no lines parsed)
                          </div>
                        )
                      )}
                      {isLibaeSlot(rev.slot) && rev.tooltip.equipSkills.length > 0 && (
                        <div>
                          Skills: {rev.tooltip.equipSkills.map((s) => s.value).join(', ')}
                        </div>
                      )}
                      {isLibaeSlot(rev.slot) && rev.tooltip.jewelSockets.length > 0 && (
                        <div className="socket-row" style={{ marginTop: '4px' }}>
                          Sockets:{' '}
                          {rev.tooltip.jewelSockets.map((s, si) => (
                            <span key={si} className={`dot dot-${s.color}`} title={s.color} />
                          ))}
                        </div>
                      )}
                      {rev.tooltip.isTemporary.value && (
                        <div style={{ color: 'var(--accent-terracotta)' }}>
                          Temporary Hologram (
                          {rev.expiresAtIso
                            ? `Expires: ${rev.expiresAtIso.replace('T', ' ').replace(':00Z', ' UTC')}`
                            : rev.tooltip.expiryText ?? 'expiry unparsed'}
                          )
                        </div>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
                        {rev.capturedAt}
                      </span>
                      {rev.applied && (
                        <span className="badge badge-emerald">Upserted ✓</span>
                      )}
                    </div>
                    <button
                      id={`btn-upsert-${idx}`}
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={rev.kind === 'tooltip' && rev.slot === 'unknown'}
                      onClick={() => handleUpsertToCharacter(rev)}
                    >
                      {rev.applied ? 'Re-Upsert' : 'Upsert to Character'}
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
              {presentSlots} / {CHECKLIST_SLOTS.length} equipment slots on character sheet · Stat Window{' '}
              {statCalibrated ? 'calibrated' : 'pending'}
            </p>
          </div>
          {charState.equipped.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {confirmClearGear ? (
                <>
                  <button
                    id="btn-capture-confirm-clear-gear"
                    type="button"
                    className="btn btn-sm"
                    style={{ color: 'var(--accent-terracotta)', borderColor: 'var(--accent-terracotta)' }}
                    onClick={() => {
                      onUpdateChar({ ...charState, equipped: [] });
                      setConfirmClearGear(false);
                      setStatusMsg(`Cleared all equipped gear from ${charState.name}.`);
                    }}
                  >
                    Confirm Clear All
                  </button>
                  <button
                    id="btn-capture-cancel-clear-gear"
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setConfirmClearGear(false)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  id="btn-capture-clear-gear"
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmClearGear(true)}
                >
                  Clear All Gear
                </button>
              )}
            </div>
          )}
        </div>
        <div className="checklist-grid">
          <div className="checklist-cell">
            <strong>Stat Window</strong>
            <span
              className={`badge ${
                statCalibrated ? 'badge-emerald' : ''
              }`}
            >
              {statCalibrated ? 'Calibrated' : 'Pending'}
            </span>
          </div>
          {CHECKLIST_SLOTS.map((slot) => {
            const count = slotCounts.get(slot) ?? 0;
            const onSheet = count > 0;
            return (
              <div key={slot} className="checklist-cell">
                <strong style={{ textTransform: 'capitalize' }}>{slot}</strong>
                <span className={`badge ${onSheet ? 'badge-emerald' : ''}`}>
                  {onSheet ? (count > 1 ? `On Sheet ×${count}` : 'On Sheet') : 'Missing'}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
