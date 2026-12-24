import type { OptimizationMode } from '@maple-opt/rate-data';
import {
  ANGELIC_BUSTER_HEROIC_PRESET,
  DEFAULT_HEROIC_FARM_RATES,
  DEFAULT_QUANAH_FARM_RATES,
  EREL_QUANAH_PRESET,
  type CharacterState,
  type FarmRates,
  type UpgradeSortMetric,
} from '@maple-opt/optimizer';

export type AppTab = 'stats' | 'gear' | 'optimizer';

export interface WorkspaceUiPrefs {
  readonly activeTab: AppTab;
  readonly optimizationMode: OptimizationMode;
  readonly enemyPdrPct: number;
  readonly isBoss: boolean;
  readonly sortByQuanah: UpgradeSortMetric;
  readonly sortByHeroic: UpgradeSortMetric;
  readonly heroicShiningSf: boolean;
  readonly heroicThirtyOff: boolean;
  readonly heroicBoomReduction: boolean;
  readonly heroicFiveTenFifteen: boolean;
  readonly heroicSafeguard15To17: boolean;
  readonly heroicCubePreference: 'auto' | 'bright' | 'glowing';
  readonly heroicFlameType: 'eternal' | 'powerful';
  readonly dmt: boolean;
}

export interface WorkspaceSnapshot {
  readonly version: number;
  readonly savedAtIso: string;
  readonly characters: readonly CharacterState[];
  readonly activeCharacterId: string;
  readonly quanahFarmRates: FarmRates;
  readonly heroicFarmRates: FarmRates;
  readonly uiPrefs: WorkspaceUiPrefs;
}

export const DEFAULT_UI_PREFS: WorkspaceUiPrefs = {
  activeTab: 'stats',
  optimizationMode: 'in_quanah',
  enemyPdrPct: 300,
  isBoss: true,
  sortByQuanah: 'fdPer1kQc',
  sortByHeroic: 'fdPer1BMeso',
  heroicShiningSf: false,
  heroicThirtyOff: false,
  heroicBoomReduction: false,
  heroicFiveTenFifteen: false,
  heroicSafeguard15To17: true,
  heroicCubePreference: 'auto',
  heroicFlameType: 'eternal',
  dmt: false,
};

const DB_NAME = 'maple-opt-db';
const STORE_NAME = 'workspace';
const KEY_NAME = 'main-state-v2';
const LS_KEY = 'maple-opt-workspace-v2';
const LEGACY_LS_KEY = 'maple-opt-workspace-v1';

function sanitizeCharacter(raw: CharacterState): CharacterState {
  const defaultPreset =
    raw.serverMode === 'quanah' ? EREL_QUANAH_PRESET : ANGELIC_BUSTER_HEROIC_PRESET;

  // Strip any legacy fields (jewels, equipSkills, bagKeepers, etc.) safely
  const equipped = Array.isArray(raw.equipped)
    ? raw.equipped.map((item) => ({
        id: item.id,
        name: item.name,
        slot: item.slot,
        itemLevel: item.itemLevel,
        stars: item.stars,
        maxStars: item.maxStars,
        baseStat: item.baseStat ?? {},
        sfStat: item.sfStat ?? {},
        flameStat: item.flameStat ?? {},
        flameAllStatPct: item.flameAllStatPct,
        flameBossDmgPct: item.flameBossDmgPct,
        flameDmgPct: item.flameDmgPct,
        baseAttack: item.baseAttack ?? 0,
        sfAttack: item.sfAttack ?? 0,
        flameAttack: item.flameAttack ?? 0,
        baseWeaponAttack: item.baseWeaponAttack,
        isFlameAdvantaged: Boolean(item.isFlameAdvantaged),
        potentialTier: item.potentialTier ?? 'none',
        potentialLines: Array.isArray(item.potentialLines) ? item.potentialLines : [],
        ownedSpares: item.ownedSpares ?? 0,
        gearRole: item.gearRole,
        canStarForce: item.canStarForce,
        canPotential: item.canPotential,
        canFlame: item.canFlame,
        lockPotential: item.lockPotential,
        isSpecialSkillRing: item.isSpecialSkillRing,
        sfPreset: item.sfPreset,
        sfCustomModes: item.sfCustomModes,
        isLibae: item.isLibae,
        isHologram: item.isHologram,
        isMapaeBadge: item.isMapaeBadge,
        expiresAtIso: item.expiresAtIso,
        spareCategory: item.spareCategory,
      }))
    : [];

  const rawConfigs = raw.itemConfigs;
  let itemConfigs: Record<string, import('@maple-opt/optimizer').SharedItemConfig> | undefined;
  if (rawConfigs && typeof rawConfigs === 'object') {
    const cleaned: Record<string, import('@maple-opt/optimizer').SharedItemConfig> = {};
    for (const [k, v] of Object.entries(rawConfigs)) {
      if (!v || typeof v !== 'object') continue;
      const spares =
        v.spares === 'infinite'
          ? 'infinite'
          : typeof v.spares === 'number' && Number.isFinite(v.spares)
            ? Math.max(0, Math.floor(v.spares))
            : undefined;
      cleaned[k] = {
        ...(spares !== undefined ? { spares } : {}),
        ...(v.sfPreset !== undefined ? { sfPreset: v.sfPreset } : {}),
        ...(v.sfCustomModes !== undefined ? { sfCustomModes: v.sfCustomModes } : {}),
      };
    }
    if (Object.keys(cleaned).length > 0) {
      itemConfigs = cleaned;
    }
  }

  return {
    id: raw.id || `char-${Date.now()}`,
    name: raw.name || defaultPreset.name,
    serverMode: raw.serverMode === 'heroic' ? 'heroic' : 'quanah',
    classId: raw.classId || defaultPreset.classId,
    level: Number.isFinite(raw.level) ? raw.level : defaultPreset.level,
    equipped,
    ...(itemConfigs ? { itemConfigs } : {}),
    statWindow: raw.statWindow ?? defaultPreset.statWindow,
    quanahWorldBuffEnabled: raw.quanahWorldBuffEnabled,
    mapaeModules: raw.mapaeModules,
    observedStats: raw.observedStats,
  };
}

function sanitizeWorkspace(snap: Partial<WorkspaceSnapshot>): WorkspaceSnapshot {
  const chars =
    Array.isArray(snap.characters) && snap.characters.length > 0
      ? snap.characters.map(sanitizeCharacter)
      : [EREL_QUANAH_PRESET, ANGELIC_BUSTER_HEROIC_PRESET];

  const activeId = chars.some((c) => c.id === snap.activeCharacterId)
    ? snap.activeCharacterId!
    : chars[0]!.id;

  return {
    version: 2,
    savedAtIso: snap.savedAtIso ?? new Date().toISOString(),
    characters: chars,
    activeCharacterId: activeId,
    quanahFarmRates: {
      ...DEFAULT_QUANAH_FARM_RATES,
      ...(snap.quanahFarmRates ?? {}),
      spareHoursByCategory: {
        ...DEFAULT_QUANAH_FARM_RATES.spareHoursByCategory,
        ...(snap.quanahFarmRates?.spareHoursByCategory ?? {}),
      },
    },
    heroicFarmRates: {
      ...DEFAULT_HEROIC_FARM_RATES,
      ...(snap.heroicFarmRates ?? {}),
      spareHoursByCategory: {
        ...DEFAULT_HEROIC_FARM_RATES.spareHoursByCategory,
        ...(snap.heroicFarmRates?.spareHoursByCategory ?? {}),
      },
    },
    uiPrefs: {
      ...DEFAULT_UI_PREFS,
      ...(snap.uiPrefs ?? {}),
    },
  };
}

export function createDefaultWorkspace(): WorkspaceSnapshot {
  return {
    version: 2,
    savedAtIso: new Date().toISOString(),
    characters: [EREL_QUANAH_PRESET, ANGELIC_BUSTER_HEROIC_PRESET],
    activeCharacterId: EREL_QUANAH_PRESET.id,
    quanahFarmRates: DEFAULT_QUANAH_FARM_RATES,
    heroicFarmRates: DEFAULT_HEROIC_FARM_RATES,
    uiPrefs: DEFAULT_UI_PREFS,
  };
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Loads synchronously from localStorage first for instant zero-flicker hydration.
 */
export function loadWorkspaceSync(): WorkspaceSnapshot {
  try {
    const raw = localStorage.getItem(LS_KEY) ?? localStorage.getItem(LEGACY_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>;
      if (parsed && Array.isArray(parsed.characters) && parsed.characters.length > 0) {
        return sanitizeWorkspace(parsed);
      }
    }
  } catch {
    // ignore storage access errors
  }
  return createDefaultWorkspace();
}

export async function loadWorkspace(): Promise<WorkspaceSnapshot> {
  const db = await openDb();
  if (db) {
    try {
      const val = await new Promise<Partial<WorkspaceSnapshot> | undefined>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(KEY_NAME);
        getReq.onsuccess = () => resolve(getReq.result as Partial<WorkspaceSnapshot> | undefined);
        getReq.onerror = () => resolve(undefined);
      });
      if (val && Array.isArray(val.characters) && val.characters.length > 0) {
        return sanitizeWorkspace(val);
      }
    } catch {
      // fall through to localStorage
    }
  }
  return loadWorkspaceSync();
}

export async function saveWorkspace(snapshot: WorkspaceSnapshot): Promise<void> {
  const stamped: WorkspaceSnapshot = {
    ...snapshot,
    version: 2,
    savedAtIso: new Date().toISOString(),
  };

  try {
    localStorage.setItem(LS_KEY, JSON.stringify(stamped));
  } catch {
    // ignore quota errors
  }

  const db = await openDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(stamped, KEY_NAME);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export function exportCharacterJson(charState: CharacterState): string {
  return JSON.stringify(charState, null, 2);
}

export function importCharacterJson(
  rawJson: string,
  baseChar?: CharacterState,
): CharacterState {
  const parsed = JSON.parse(rawJson) as unknown;
  const fallback = baseChar ?? EREL_QUANAH_PRESET;

  // Support bare array of EquipmentItem[]
  if (Array.isArray(parsed)) {
    return sanitizeCharacter({
      ...fallback,
      equipped: parsed as CharacterState['equipped'],
    });
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON format.');
  }

  const obj = parsed as Partial<CharacterState>;
  // Support partial gear-only object { equipped: [...] }
  if (Array.isArray(obj.equipped) && typeof obj.name !== 'string') {
    return sanitizeCharacter({
      ...fallback,
      ...obj,
      id: fallback.id,
    } as CharacterState);
  }

  if (
    typeof obj.name !== 'string' ||
    typeof obj.classId !== 'string' ||
    !Array.isArray(obj.equipped) ||
    (obj.serverMode !== 'quanah' && obj.serverMode !== 'heroic')
  ) {
    throw new Error(
      'Invalid JSON: expected a CharacterState object or an equipped items array.',
    );
  }
  return sanitizeCharacter({
    ...fallback,
    ...obj,
    id: obj.id ?? `imported-${Date.now()}`,
  } as CharacterState);
}
