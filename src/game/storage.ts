import { GameSettings, SaveData, SaveHistoryEntry, StorageStatus, VehicleCustomization } from './types';
import { VEHICLE_BY_ID } from './vehicles';
import { createDefaultCustomization, getUpgradeCost, sanitizeCustomization, UpgradeKey } from './customization';

export const SAVE_VERSION = 3;
const LEGACY_V1_KEY = 'rohan_racing_save_v1';
const STORAGE_KEY_V2 = 'rohan_racing_save_v2';
const STORAGE_BACKUP_KEY = 'rohan_racing_save_backup_v3';
const SETTINGS_KEY_V2 = 'rohan_racing_settings_v2';
const IDB_NAME = 'rohan_racing_db';
const IDB_STORE = 'save_store';
const IDB_RECORD_KEY = 'primary_save_v2';
const IDB_BACKUP_KEY = 'backup_save_v3';
const MAX_RACE_HISTORY = 120;

export const DEFAULT_SETTINGS: GameSettings = {
  graphicsQuality: 'high',
  resolutionScale: 1.0,
  shadowQuality: 'medium',
  motionBlur: false,
  adaptiveQuality: true,
  fpsLimit: 0,
  masterVolume: 0.9,
  sfxEnabled: true,
  sfxVolume: 0.7,
  musicEnabled: true,
  musicVolume: 0.35,
  controlScheme: 'both',
  steeringSensitivity: 1.0,
  touchSensitivity: 1.0,
  steeringAssist: true,
  aiDifficulty: 'normal',
  cameraDistance: 1.0,
  cameraFov: 65,
  cameraShake: true,
  cameraView: 'chase_far',
  showFps: false,
};

const STARTER_IDS = ['alto_800', 'splendor_plus'];

function splitOwnedByCategory(ownedIds: string[]): { cars: string[]; bikes: string[] } {
  const cars: string[] = [];
  const bikes: string[] = [];
  for (const id of ownedIds) {
    const v = VEHICLE_BY_ID[id];
    if (!v) continue;
    if (v.category === 'motorcycle') bikes.push(id);
    else cars.push(id);
  }
  return { cars, bikes };
}

export function createInitialSave(): SaveData {
  return {
    version: SAVE_VERSION,
    credits: 50000,
    ownedVehicleIds: [...STARTER_IDS],
    purchasedCarIds: [],
    purchasedMotorcycleIds: [],
    selectedVehicleId: 'alto_800',
    paintOverrides: {},
    customizations: {},
    bestTimes: {},
    racesWon: 0,
    racesCompleted: 0,
    raceResults: [],
    totalDistanceKm: 0,
    lastSavedAt: null,
    settings: { ...DEFAULT_SETTINGS },
  };
}

export const INITIAL_SAVE: SaveData = createInitialSave();

function isValidNumber(n: unknown, min = 0): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= min;
}

function sanitizeSettings(raw: unknown): GameSettings {
  const src = raw && typeof raw === 'object' ? (raw as Partial<GameSettings>) : {};
  const validQuality = ['low', 'medium', 'high', 'ultra'].includes(String(src.graphicsQuality))
    ? src.graphicsQuality!
    : DEFAULT_SETTINGS.graphicsQuality;
  const validShadow = ['off', 'low', 'medium', 'high'].includes(String(src.shadowQuality))
    ? src.shadowQuality!
    : DEFAULT_SETTINGS.shadowQuality;
  const validControl = ['wasd', 'arrows', 'both'].includes(String(src.controlScheme))
    ? src.controlScheme!
    : DEFAULT_SETTINGS.controlScheme;
  const validCamera = ['chase_far', 'chase_close', 'cockpit', 'hood'].includes(String(src.cameraView))
    ? src.cameraView!
    : DEFAULT_SETTINGS.cameraView;
  const validDiff = ['easy', 'normal', 'hard', 'expert', 'professional'].includes(String(src.aiDifficulty))
    ? src.aiDifficulty!
    : DEFAULT_SETTINGS.aiDifficulty;
  const validFps: GameSettings['fpsLimit'] =
    src.fpsLimit === 30 || src.fpsLimit === 60 || src.fpsLimit === 90 || src.fpsLimit === 120 || src.fpsLimit === 0
      ? src.fpsLimit
      : DEFAULT_SETTINGS.fpsLimit;

  return {
    graphicsQuality: validQuality,
    resolutionScale:
      src.resolutionScale === 0.5 || src.resolutionScale === 0.75 || src.resolutionScale === 1.0
        ? src.resolutionScale
        : DEFAULT_SETTINGS.resolutionScale,
    shadowQuality: validShadow,
    motionBlur: typeof src.motionBlur === 'boolean' ? src.motionBlur : DEFAULT_SETTINGS.motionBlur,
    adaptiveQuality: typeof src.adaptiveQuality === 'boolean' ? src.adaptiveQuality : DEFAULT_SETTINGS.adaptiveQuality,
    fpsLimit: validFps,
    masterVolume: isValidNumber(src.masterVolume, 0) ? Math.min(1, src.masterVolume) : DEFAULT_SETTINGS.masterVolume,
    sfxEnabled: typeof src.sfxEnabled === 'boolean' ? src.sfxEnabled : DEFAULT_SETTINGS.sfxEnabled,
    sfxVolume: isValidNumber(src.sfxVolume, 0) ? Math.min(1, src.sfxVolume) : DEFAULT_SETTINGS.sfxVolume,
    musicEnabled: typeof src.musicEnabled === 'boolean' ? src.musicEnabled : DEFAULT_SETTINGS.musicEnabled,
    musicVolume: isValidNumber(src.musicVolume, 0) ? Math.min(1, src.musicVolume) : DEFAULT_SETTINGS.musicVolume,
    controlScheme: validControl,
    steeringSensitivity: isValidNumber(src.steeringSensitivity, 0.5)
      ? Math.min(1.5, src.steeringSensitivity)
      : DEFAULT_SETTINGS.steeringSensitivity,
    touchSensitivity: isValidNumber(src.touchSensitivity, 0.6)
      ? Math.min(1.4, src.touchSensitivity)
      : DEFAULT_SETTINGS.touchSensitivity,
    steeringAssist: typeof src.steeringAssist === 'boolean' ? src.steeringAssist : DEFAULT_SETTINGS.steeringAssist,
    aiDifficulty: validDiff,
    cameraDistance: isValidNumber(src.cameraDistance, 0.8)
      ? Math.min(1.3, src.cameraDistance)
      : DEFAULT_SETTINGS.cameraDistance,
    cameraFov: isValidNumber(src.cameraFov, 55) ? Math.min(80, Math.round(src.cameraFov)) : DEFAULT_SETTINGS.cameraFov,
    cameraShake: typeof src.cameraShake === 'boolean' ? src.cameraShake : DEFAULT_SETTINGS.cameraShake,
    cameraView: validCamera,
    showFps: typeof src.showFps === 'boolean' ? src.showFps : DEFAULT_SETTINGS.showFps,
  };
}

function sanitizeHistory(raw: unknown): SaveHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: SaveHistoryEntry[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<SaveHistoryEntry>;
    if (
      typeof e.mapId !== 'string' ||
      typeof e.mapName !== 'string' ||
      !isValidNumber(e.position, 1) ||
      !isValidNumber(e.timeSeconds, 0)
    ) {
      continue;
    }
    const id = typeof e.id === 'string' && e.id.length > 0 ? e.id : `${e.mapId}_${valid.length}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const vehicleId = typeof e.vehicleId === 'string' && VEHICLE_BY_ID[e.vehicleId] ? e.vehicleId : 'alto_800';
    const resolvedVehicleName = VEHICLE_BY_ID[vehicleId]?.name || 'Vehicle';
    valid.push({
      id,
      mapId: e.mapId,
      mapName: e.mapName,
      mode: e.mode === 'dirt' || e.mode === 'snow' || e.mode === 'highway' ? e.mode : 'highway',
      position: Math.floor(e.position),
      totalRacers: isValidNumber(e.totalRacers, 1) ? Math.floor(e.totalRacers) : 6,
      timeSeconds: e.timeSeconds,
      creditsEarned: isValidNumber(e.creditsEarned, 0) ? Math.floor(e.creditsEarned) : 0,
      vehicleId,
      vehicleName: resolvedVehicleName,
      category: VEHICLE_BY_ID[vehicleId]?.category ?? (e.category === 'motorcycle' ? 'motorcycle' : 'car'),
      completedAt: typeof e.completedAt === 'string' ? e.completedAt : new Date().toISOString(),
    });
    if (valid.length >= MAX_RACE_HISTORY) break;
  }
  return valid;
}

function fnv1aHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

interface SaveEnvelope {
  __rrEnvelope: 1;
  checksum: string;
  payload: SaveData;
}

function wrapSaveEnvelope(data: SaveData): string {
  const payloadStr = JSON.stringify(data);
  return JSON.stringify({
    __rrEnvelope: 1,
    checksum: fnv1aHash(payloadStr),
    payload: data,
  });
}

function parseSaveEnvelope(rawJson: string): { ok: true; data: unknown } | { ok: false } {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as Partial<SaveEnvelope>).__rrEnvelope === 1 &&
      typeof (parsed as Partial<SaveEnvelope>).checksum === 'string' &&
      (parsed as Partial<SaveEnvelope>).payload
    ) {
      const env = parsed as SaveEnvelope;
      const computed = fnv1aHash(JSON.stringify(env.payload));
      if (computed !== env.checksum) return { ok: false };
      return { ok: true, data: env.payload };
    }
    // Backward-compatible direct v1/v2/v3 JSON snapshot
    return { ok: true, data: parsed };
  } catch {
    return { ok: false };
  }
}

function saveProgressScore(s: SaveData): number {
  return (
    s.racesCompleted * 100 +
    s.ownedVehicleIds.length * 15 +
    s.raceResults.length * 2 +
    Object.keys(s.customizations).length * 5 +
    Object.keys(s.bestTimes).length * 4
  );
}

function pickBestSave(candidates: SaveData[]): SaveData {
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    const c = candidates[i];
    const bt = best.lastSavedAt ? Date.parse(best.lastSavedAt) : 0;
    const ct = c.lastSavedAt ? Date.parse(c.lastSavedAt) : 0;
    if (ct > bt || (ct === bt && saveProgressScore(c) > saveProgressScore(best))) {
      best = c;
    }
  }
  return best;
}

/**
 * Validates and migrates any v1 or v2 save object safely. Never throws on corrupted data.
 */
export function normalizeSaveData(raw: unknown, settingsOverride?: unknown): SaveData {
  if (!raw || typeof raw !== 'object') {
    const fresh = createInitialSave();
    if (settingsOverride) fresh.settings = sanitizeSettings(settingsOverride);
    return fresh;
  }
  const parsed = raw as Partial<SaveData>;

  const rawOwned = Array.isArray(parsed.ownedVehicleIds) ? parsed.ownedVehicleIds : [];
  const rawCars = Array.isArray(parsed.purchasedCarIds) ? parsed.purchasedCarIds : [];
  const rawBikes = Array.isArray(parsed.purchasedMotorcycleIds) ? parsed.purchasedMotorcycleIds : [];

  const mergedOwned = Array.from(
    new Set([
      ...STARTER_IDS,
      ...rawOwned.filter((id): id is string => typeof id === 'string' && Boolean(VEHICLE_BY_ID[id])),
      ...rawCars.filter((id): id is string => typeof id === 'string' && Boolean(VEHICLE_BY_ID[id])),
      ...rawBikes.filter((id): id is string => typeof id === 'string' && Boolean(VEHICLE_BY_ID[id])),
    ])
  );

  const nonStarterIds = mergedOwned.filter((id) => !STARTER_IDS.includes(id));
  const { cars: purchasedCarIds, bikes: purchasedMotorcycleIds } = splitOwnedByCategory(nonStarterIds);

  const selectedVehicleId =
    typeof parsed.selectedVehicleId === 'string' && mergedOwned.includes(parsed.selectedVehicleId)
      ? parsed.selectedVehicleId
      : 'alto_800';

  const paintOverrides: Record<string, string> = {};
  if (parsed.paintOverrides && typeof parsed.paintOverrides === 'object') {
    for (const [k, v] of Object.entries(parsed.paintOverrides)) {
      if (VEHICLE_BY_ID[k] && typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) {
        paintOverrides[k] = v;
      }
    }
  }

  const customizations: Record<string, VehicleCustomization> = {};
  if (parsed.customizations && typeof parsed.customizations === 'object') {
    for (const [k, v] of Object.entries(parsed.customizations)) {
      if (VEHICLE_BY_ID[k]) {
        customizations[k] = sanitizeCustomization(v, paintOverrides[k] || '');
      }
    }
  }
  // Ensure any legacy paintOverride migrates cleanly into customizations
  for (const [k, hex] of Object.entries(paintOverrides)) {
    if (!customizations[k]) {
      customizations[k] = createDefaultCustomization(hex);
    }
  }

  const bestTimes: Record<string, number> = {};
  if (parsed.bestTimes && typeof parsed.bestTimes === 'object') {
    for (const [k, v] of Object.entries(parsed.bestTimes)) {
      if (typeof k === 'string' && isValidNumber(v, 0.1) && v < 86400) {
        bestTimes[k] = v;
      }
    }
  }

  const raceResults = sanitizeHistory(parsed.raceResults);
  const racesWon = isValidNumber(parsed.racesWon, 0) ? Math.floor(parsed.racesWon) : 0;
  const racesCompleted = Math.max(
    racesWon,
    raceResults.length,
    isValidNumber(parsed.racesCompleted, 0) ? Math.floor(parsed.racesCompleted) : 0
  );

  return {
    version: SAVE_VERSION,
    credits: isValidNumber(parsed.credits, 0) ? Math.floor(parsed.credits) : INITIAL_SAVE.credits,
    ownedVehicleIds: mergedOwned,
    purchasedCarIds,
    purchasedMotorcycleIds,
    selectedVehicleId,
    paintOverrides,
    customizations,
    bestTimes,
    racesWon,
    racesCompleted,
    raceResults,
    totalDistanceKm: isValidNumber(parsed.totalDistanceKm, 0) ? parsed.totalDistanceKm : 0,
    lastSavedAt: typeof parsed.lastSavedAt === 'string' ? parsed.lastSavedAt : null,
    settings: sanitizeSettings(settingsOverride ?? parsed.settings),
  };
}

let cachedLocalStorageOk: boolean | null = null;

function canUseLocalStorage(): boolean {
  if (cachedLocalStorageOk !== null) return cachedLocalStorageOk;
  try {
    const testKey = '__rr_storage_probe__';
    window.localStorage.setItem(testKey, '1');
    window.localStorage.removeItem(testKey);
    cachedLocalStorageOk = true;
    return true;
  } catch {
    cachedLocalStorageOk = false;
    return false;
  }
}

let idbPromise: Promise<IDBDatabase | null> | null = null;

function openSaveDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (idbPromise) return idbPromise;

  idbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

let idbWriteQueue: Promise<boolean> = Promise.resolve(true);

async function readKeyFromIndexedDb(key: string): Promise<unknown | null> {
  const db = await openSaveDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeToIndexedDb(data: SaveData): Promise<boolean> {
  const task = async () => {
    const db = await openSaveDb();
    if (!db) return false;
    return new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        // Save previous valid primary into backup inside the same atomic transaction
        const getPrev = store.get(IDB_RECORD_KEY);
        getPrev.onsuccess = () => {
          if (getPrev.result && typeof getPrev.result === 'object') {
            store.put(getPrev.result, IDB_BACKUP_KEY);
          }
          store.put(data, IDB_RECORD_KEY);
        };
        getPrev.onerror = () => {
          store.put(data, IDB_RECORD_KEY);
        };
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  };
  idbWriteQueue = idbWriteQueue.then(task, task);
  return idbWriteQueue;
}

async function clearIndexedDb(): Promise<boolean> {
  const db = await openSaveDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(IDB_RECORD_KEY);
      store.delete(IDB_BACKUP_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

let currentStatus: StorageStatus = {
  engine: 'unavailable',
  available: false,
  lastSavedAt: null,
  lastError: null,
};

export function getStorageStatus(): StorageStatus {
  return { ...currentStatus };
}

/**
 * Synchronous startup load from localStorage (with v1 migration & safe corruption recovery).
 * Call loadSaveDataAsync() right after mount to hydrate full IndexedDB record (including full race history).
 */
export function loadSaveData(): SaveData {
  if (!canUseLocalStorage()) {
    currentStatus = {
      engine: 'unavailable',
      available: false,
      lastSavedAt: null,
      lastError: 'Browser storage is disabled or blocked. Progress cannot persist across reloads.',
    };
    return createInitialSave();
  }

  let settingsOverride: unknown;
  try {
    const rawSettings = window.localStorage.getItem(SETTINGS_KEY_V2);
    if (rawSettings) settingsOverride = JSON.parse(rawSettings);
  } catch {
    settingsOverride = undefined;
  }

  const readLocalCandidate = (key: string): SaveData | null => {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      const unwrapped = parseSaveEnvelope(raw);
      if (!unwrapped.ok) return null;
      return normalizeSaveData(unwrapped.data, settingsOverride);
    } catch {
      return null;
    }
  };

  try {
    const primary = readLocalCandidate(STORAGE_KEY_V2);
    const backup = readLocalCandidate(STORAGE_BACKUP_KEY);
    if (primary || backup) {
      const chosen = primary && backup ? pickBestSave([primary, backup]) : (primary || backup)!;
      currentStatus = {
        engine: 'localstorage',
        available: true,
        lastSavedAt: chosen.lastSavedAt,
        lastError: primary ? null : 'Recovered progress safely from backup snapshot.',
      };
      return chosen;
    }

    // Safe one-time migration from legacy v1 save
    const rawV1 = window.localStorage.getItem(LEGACY_V1_KEY);
    if (rawV1) {
      const unwrappedV1 = parseSaveEnvelope(rawV1);
      if (unwrappedV1.ok) {
        const migrated = normalizeSaveData(unwrappedV1.data, settingsOverride);
        migrated.lastSavedAt = new Date().toISOString();
        persistSaveDataSync(migrated);
        return migrated;
      }
    }

    const fresh = createInitialSave();
    if (settingsOverride) fresh.settings = sanitizeSettings(settingsOverride);
    currentStatus = {
      engine: 'localstorage',
      available: true,
      lastSavedAt: null,
      lastError: null,
    };
    return fresh;
  } catch {
    currentStatus = {
      engine: 'localstorage',
      available: true,
      lastSavedAt: null,
      lastError: 'Previous save data was unreadable and safely initialized.',
    };
    return createInitialSave();
  }
}

/**
 * 4-way recovery hydration from IndexedDB (primary + backup) and localStorage (primary + backup).
 * Picks whichever valid snapshot is newest (or has higher progress on identical timestamps).
 */
export async function loadSaveDataAsync(syncFallback: SaveData): Promise<{ save: SaveData; status: StorageStatus }> {
  const [idbPrimaryRaw, idbBackupRaw] = await Promise.all([
    readKeyFromIndexedDb(IDB_RECORD_KEY),
    readKeyFromIndexedDb(IDB_BACKUP_KEY),
  ]);
  const lsAvailable = canUseLocalStorage();

  const candidates: SaveData[] = [syncFallback];
  if (idbPrimaryRaw) candidates.push(normalizeSaveData(idbPrimaryRaw));
  if (idbBackupRaw) candidates.push(normalizeSaveData(idbBackupRaw));

  if (idbPrimaryRaw || idbBackupRaw) {
    const chosen = pickBestSave(candidates);
    // Repair localStorage primary silently if IndexedDB held newer/recovered progress
    if (chosen !== syncFallback) {
      persistSaveDataSync(chosen);
    }
    currentStatus = {
      engine: 'indexeddb',
      available: true,
      lastSavedAt: chosen.lastSavedAt,
      lastError: null,
    };
    return { save: chosen, status: getStorageStatus() };
  }

  // Test if IndexedDB is writable and seed it from our current local save
  const seeded = await writeToIndexedDb(syncFallback);
  if (seeded) {
    currentStatus = {
      engine: 'indexeddb',
      available: true,
      lastSavedAt: syncFallback.lastSavedAt,
      lastError: null,
    };
  } else if (lsAvailable) {
    currentStatus = {
      engine: 'localstorage',
      available: true,
      lastSavedAt: syncFallback.lastSavedAt,
      lastError: null,
    };
  } else {
    currentStatus = {
      engine: 'unavailable',
      available: false,
      lastSavedAt: null,
      lastError: 'Neither IndexedDB nor localStorage is available. Progress will be lost on reload.',
    };
  }

  return { save: syncFallback, status: getStorageStatus() };
}

function persistSaveDataSync(data: SaveData): boolean {
  if (!canUseLocalStorage()) return false;
  try {
    // Rotate previous valid primary into backup key BEFORE overwriting
    const prevRaw = window.localStorage.getItem(STORAGE_KEY_V2);
    if (prevRaw && parseSaveEnvelope(prevRaw).ok) {
      window.localStorage.setItem(STORAGE_BACKUP_KEY, prevRaw);
    }
    // Store lightweight integrity-verified envelope in localStorage (cap race history at 20 entries to avoid quota overflow)
    const compact: SaveData = {
      ...data,
      raceResults: data.raceResults.slice(0, 20),
    };
    window.localStorage.setItem(STORAGE_KEY_V2, wrapSaveEnvelope(compact));
    window.localStorage.setItem(SETTINGS_KEY_V2, JSON.stringify(data.settings));
    return true;
  } catch {
    return false;
  }
}

export interface SaveOutcome {
  ok: boolean;
  save: SaveData;
  status: StorageStatus;
}

/**
 * Dual-persistence save: writes compact snapshot + settings to localStorage synchronously AND
 * writes full record (with complete race history) to IndexedDB asynchronously.
 * Never claims success if both storage layers fail.
 */
export async function saveGameData(data: SaveData): Promise<SaveOutcome> {
  const stamped: SaveData = normalizeSaveData({
    ...data,
    version: SAVE_VERSION,
    lastSavedAt: new Date().toISOString(),
  });
  stamped.lastSavedAt = new Date().toISOString();

  const lsOk = persistSaveDataSync(stamped);
  const idbOk = await writeToIndexedDb(stamped);

  if (idbOk) {
    currentStatus = {
      engine: 'indexeddb',
      available: true,
      lastSavedAt: stamped.lastSavedAt,
      lastError: null,
    };
    return { ok: true, save: stamped, status: getStorageStatus() };
  }
  if (lsOk) {
    currentStatus = {
      engine: 'localstorage',
      available: true,
      lastSavedAt: stamped.lastSavedAt,
      lastError: null,
    };
    return { ok: true, save: stamped, status: getStorageStatus() };
  }

  currentStatus = {
    engine: 'unavailable',
    available: false,
    lastSavedAt: data.lastSavedAt,
    lastError: 'Unable to save progress — browser storage is blocked or full.',
  };
  return { ok: false, save: data, status: getStorageStatus() };
}

/**
 * Fire-and-forget wrapper matching existing call sites while still persisting to both stores.
 */
export function persistSaveData(data: SaveData): SaveData {
  const stamped: SaveData = {
    ...data,
    version: SAVE_VERSION,
    lastSavedAt: new Date().toISOString(),
  };
  const lsOk = persistSaveDataSync(stamped);
  if (lsOk && currentStatus.engine === 'unavailable') {
    currentStatus = {
      engine: 'localstorage',
      available: true,
      lastSavedAt: stamped.lastSavedAt,
      lastError: null,
    };
  }
  void writeToIndexedDb(stamped).then((idbOk) => {
    if (idbOk) {
      currentStatus = {
        engine: 'indexeddb',
        available: true,
        lastSavedAt: stamped.lastSavedAt,
        lastError: null,
      };
    } else if (!lsOk) {
      currentStatus = {
        engine: 'unavailable',
        available: false,
        lastSavedAt: data.lastSavedAt,
        lastError: 'Unable to save progress — browser storage is blocked or full.',
      };
    }
  });
  return stamped;
}

export async function resetAllProgress(): Promise<{ save: SaveData; status: StorageStatus }> {
  const fresh = createInitialSave();
  fresh.lastSavedAt = new Date().toISOString();

  let lsOk = false;
  if (canUseLocalStorage()) {
    try {
      window.localStorage.removeItem(LEGACY_V1_KEY);
      window.localStorage.removeItem(STORAGE_KEY_V2);
      window.localStorage.removeItem(STORAGE_BACKUP_KEY);
      window.localStorage.removeItem(SETTINGS_KEY_V2);
      lsOk = persistSaveDataSync(fresh);
    } catch {
      lsOk = false;
    }
  }
  await clearIndexedDb();
  const idbOk = await writeToIndexedDb(fresh);

  currentStatus = idbOk
    ? { engine: 'indexeddb', available: true, lastSavedAt: fresh.lastSavedAt, lastError: null }
    : lsOk
      ? { engine: 'localstorage', available: true, lastSavedAt: fresh.lastSavedAt, lastError: null }
      : {
          engine: 'unavailable',
          available: false,
          lastSavedAt: null,
          lastError: 'Progress reset in memory, but browser storage is unavailable.',
        };
  return { save: fresh, status: getStorageStatus() };
}

export interface PurchaseResult {
  ok: boolean;
  reason?: string;
  save: SaveData;
}

/**
 * Atomic, rule-enforced vehicle purchase helper:
 * - Prevents duplicate purchases
 * - Blocks purchases when wallet balance is insufficient
 * - Deducts RC only after successful validation
 * - Records purchased car vs motorcycle list explicitly
 * - Persists immediately to localStorage + IndexedDB
 */
export function purchaseVehicle(current: SaveData, vehicleId: string): PurchaseResult {
  const vehicle = VEHICLE_BY_ID[vehicleId];
  if (!vehicle) {
    return { ok: false, reason: 'Vehicle not found.', save: current };
  }
  if (current.ownedVehicleIds.includes(vehicleId)) {
    return { ok: false, reason: 'Vehicle is already owned.', save: current };
  }
  if (current.credits < vehicle.price) {
    return {
      ok: false,
      reason: `Insufficient RC. Need ${(vehicle.price - current.credits).toLocaleString('en-US')} more RC.`,
      save: current,
    };
  }
  const nextOwned = [...current.ownedVehicleIds, vehicleId];
  const nonStarterIds = nextOwned.filter((id) => !STARTER_IDS.includes(id));
  const { cars, bikes } = splitOwnedByCategory(nonStarterIds);

  const next: SaveData = {
    ...current,
    version: SAVE_VERSION,
    credits: current.credits - vehicle.price,
    ownedVehicleIds: nextOwned,
    purchasedCarIds: cars,
    purchasedMotorcycleIds: bikes,
    selectedVehicleId: vehicleId,
    lastSavedAt: new Date().toISOString(),
  };
  persistSaveData(next);
  return { ok: true, save: next };
}

/**
 * Atomic performance upgrade purchase helper: deducts RC and saves upgraded level permanently.
 */
export function purchaseVehicleUpgrade(
  current: SaveData,
  vehicleId: string,
  key: UpgradeKey
): PurchaseResult {
  const vehicle = VEHICLE_BY_ID[vehicleId];
  if (!vehicle) return { ok: false, reason: 'Vehicle not found.', save: current };
  if (!current.ownedVehicleIds.includes(vehicleId)) {
    return { ok: false, reason: 'Purchase this vehicle first.', save: current };
  }
  const existing = current.customizations[vehicleId] || createDefaultCustomization(current.paintOverrides[vehicleId] || '');
  const curLvl = existing[key] || 0;
  if (curLvl >= 3) {
    return { ok: false, reason: 'Upgrade already maxed.', save: current };
  }
  const cost = getUpgradeCost(vehicle, curLvl + 1);
  if (current.credits < cost) {
    return {
      ok: false,
      reason: `Need ${(cost - current.credits).toLocaleString('en-US')} more RC.`,
      save: current,
    };
  }
  const nextCustom: VehicleCustomization = { ...existing, [key]: curLvl + 1 };
  const next: SaveData = {
    ...current,
    version: SAVE_VERSION,
    credits: current.credits - cost,
    customizations: {
      ...current.customizations,
      [vehicleId]: nextCustom,
    },
    lastSavedAt: new Date().toISOString(),
  };
  persistSaveData(next);
  return { ok: true, save: next };
}
