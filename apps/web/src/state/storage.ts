import { QUANAH_LIBAE_SKILL_SLOTS } from '@maple-opt/rate-data';
import {
  ANGELIC_BUSTER_HEROIC_PRESET,
  DEFAULT_HEROIC_FARM_RATES,
  DEFAULT_QUANAH_FARM_RATES,
  EREL_QUANAH_PRESET,
  type CharacterState,
  type FarmRates,
} from '@maple-opt/optimizer';

export interface WorkspaceSnapshot {
  readonly version: number;
  readonly characters: readonly CharacterState[];
  readonly activeCharacterId: string;
  readonly quanahFarmRates: FarmRates;
  readonly heroicFarmRates: FarmRates;
}

const LIBAE_SLOT_SET = new Set<string>(QUANAH_LIBAE_SKILL_SLOTS);

export function sanitizeCharacterEquipment(
  charState: CharacterState,
): CharacterState {
  let changed = false;
  const cleaned = charState.equipped.map((item) => {
    if (LIBAE_SLOT_SET.has(item.slot)) return item;
    if (
      item.socketColors !== undefined ||
      item.socketedJewels !== undefined ||
      item.equipSkills !== undefined
    ) {
      changed = true;
      return {
        ...item,
        socketColors: undefined,
        socketedJewels: undefined,
        equipSkills: undefined,
      };
    }
    return item;
  });
  return changed ? { ...charState, equipped: cleaned } : charState;
}

function sanitizeWorkspace(snap: WorkspaceSnapshot): WorkspaceSnapshot {
  return {
    ...snap,
    characters: snap.characters.map(sanitizeCharacterEquipment),
  };
}

const DB_NAME = 'maple-opt-db';
const STORE_NAME = 'workspace';
const KEY_NAME = 'main-state';
const LS_FALLBACK_KEY = 'maple-opt-workspace-v1';

export function createDefaultWorkspace(): WorkspaceSnapshot {
  return {
    version: 1,
    characters: [EREL_QUANAH_PRESET, ANGELIC_BUSTER_HEROIC_PRESET],
    activeCharacterId: EREL_QUANAH_PRESET.id,
    quanahFarmRates: DEFAULT_QUANAH_FARM_RATES,
    heroicFarmRates: DEFAULT_HEROIC_FARM_RATES,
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

export async function loadWorkspace(): Promise<WorkspaceSnapshot> {
  const db = await openDb();
  if (db) {
    try {
      const val = await new Promise<WorkspaceSnapshot | undefined>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(KEY_NAME);
        getReq.onsuccess = () => resolve(getReq.result as WorkspaceSnapshot | undefined);
        getReq.onerror = () => resolve(undefined);
      });
      if (val && Array.isArray(val.characters) && val.characters.length > 0) {
        return sanitizeWorkspace(val);
      }
    } catch {
      // fall through to localStorage
    }
  }

  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceSnapshot;
      if (parsed && Array.isArray(parsed.characters) && parsed.characters.length > 0) {
        return sanitizeWorkspace(parsed);
      }
    }
  } catch {
    // ignore storage access issues
  }

  return createDefaultWorkspace();
}

export async function saveWorkspace(snapshot: WorkspaceSnapshot): Promise<void> {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore
  }

  const db = await openDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(snapshot, KEY_NAME);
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

export function importCharacterJson(rawJson: string): CharacterState {
  const parsed = JSON.parse(rawJson) as Partial<CharacterState>;
  if (
    !parsed ||
    typeof parsed.name !== 'string' ||
    typeof parsed.classId !== 'string' ||
    !Array.isArray(parsed.equipped) ||
    (parsed.serverMode !== 'quanah' && parsed.serverMode !== 'heroic')
  ) {
    throw new Error('Invalid character JSON format.');
  }
  return sanitizeCharacterEquipment({
    ...EREL_QUANAH_PRESET,
    ...parsed,
    id: parsed.id ?? `imported-${Date.now()}`,
  } as CharacterState);
}
