/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine } from './game/engine';
import {
  getStorageStatus,
  loadSaveData,
  loadSaveDataAsync,
  persistSaveData,
  purchaseVehicle,
  purchaseVehicleUpgrade,
  resetAllProgress,
  saveGameData,
} from './game/storage';
import {
  AiDifficulty,
  GameSettings,
  HudSnapshot,
  MapDef,
  MinimapPoint,
  RaceResult,
  RacingMode,
  SaveData,
  SaveHistoryEntry,
  ScreenState,
  StorageStatus,
  VehicleCustomization,
} from './game/types';
import { createDefaultCustomization, UpgradeKey } from './game/customization';
import { VEHICLE_BY_ID } from './game/vehicles';
import { HomeMenu } from './components/HomeMenu';
import { MapSelect, ModeSelect } from './components/ModeSelect';
import { GarageScreen } from './components/GarageScreen';
import { SettingsModal } from './components/SettingsModal';
import { PauseModal, RaceHud, ResultsModal } from './components/RaceHud';
import { MobileControls } from './components/MobileControls';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [save, setSave] = useState<SaveData>(() => loadSaveData());
  const saveRef = useRef<SaveData>(save);
  saveRef.current = save;
  const [storageStatus, setStorageStatus] = useState<StorageStatus>(() => getStorageStatus());

  const [screen, setScreen] = useState<ScreenState>('home');
  const screenRef = useRef<ScreenState>(screen);
  screenRef.current = screen;

  const [returnScreen, setReturnScreen] = useState<ScreenState>('home');
  const [activeMode, setActiveMode] = useState<RacingMode | null>(null);
  const [activeMap, setActiveMap] = useState<MapDef | null>(null);
  const [isFreeRoam, setIsFreeRoam] = useState(false);
  const [garagePreviewId, setGaragePreviewId] = useState<string>(save.selectedVehicleId);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [minimapPoints, setMinimapPoints] = useState<MinimapPoint[]>([]);
  const [raceResult, setRaceResult] = useState<RaceResult | null>(null);

  const hudRef = useRef<HudSnapshot | null>(null);
  hudRef.current = hud;

  const selectedVehicle = VEHICLE_BY_ID[save.selectedVehicleId] || VEHICLE_BY_ID['alto_800'];

  // Initialize isolated Three.js engine ONCE
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new GameEngine(el, saveRef.current.settings, {
      onHudUpdate(nextHud) {
        setHud(nextHud);
      },
      onMinimapUpdate(pts) {
        setMinimapPoints(pts);
      },
      onPauseRequest() {
        const cur = screenRef.current;
        if (cur === 'racing') {
          engineRef.current?.setPaused(true);
          setScreen('paused');
        } else if (cur === 'paused') {
          engineRef.current?.setPaused(false);
          setScreen('racing');
        }
      },
      onRaceFinish(result) {
        setSave((prev) => {
          const prevBest = prev.bestTimes[result.mapId];
          const isNewBest = prevBest === undefined || result.timeSeconds < prevBest;
          const nextBest = isNewBest ? result.timeSeconds : prevBest;
          const historyEntry: SaveHistoryEntry = {
            id: `${result.mapId}_${Date.now()}`,
            mapId: result.mapId,
            mapName: result.mapName,
            mode: result.mode,
            position: result.position,
            totalRacers: result.totalRacers,
            timeSeconds: result.timeSeconds,
            creditsEarned: result.creditsEarned,
            vehicleId: prev.selectedVehicleId,
            vehicleName: result.playerVehicleName,
            category: result.category,
            completedAt: new Date().toISOString(),
          };
          const stamped: SaveData = persistSaveData({
            ...prev,
            credits: prev.credits + result.creditsEarned,
            racesWon: prev.racesWon + (result.position === 1 ? 1 : 0),
            racesCompleted: prev.racesCompleted + 1,
            raceResults: [historyEntry, ...prev.raceResults].slice(0, 120),
            bestTimes: {
              ...prev.bestTimes,
              [result.mapId]: nextBest,
            },
          });
          setStorageStatus(getStorageStatus());
          setRaceResult({
            ...result,
            bestTimeSeconds: nextBest,
            isNewBest,
          });
          return stamped;
        });
        engineRef.current?.setPaused(true);
        setScreen('results');
      },
    });

    engineRef.current = engine;
    const initId = saveRef.current.selectedVehicleId;
    const initPaint = saveRef.current.paintOverrides[initId];
    const initCustom = saveRef.current.customizations?.[initId];
    engine.enterShowroom(initId, initPaint || undefined, false, initCustom);

    // Hydrate full versioned save (including full race history) from IndexedDB asynchronously
    let cancelled = false;
    void loadSaveDataAsync(saveRef.current).then(({ save: hydrated, status }) => {
      if (cancelled) return;
      setSave(hydrated);
      setStorageStatus(status);
      engine.updateSettings(hydrated.settings);
      if (screenRef.current === 'home' || screenRef.current === 'garage') {
        const hid = hydrated.selectedVehicleId;
        const p = hydrated.paintOverrides[hid];
        engine.setShowroomVehicle(hid, p || undefined, hydrated.customizations?.[hid]);
      }
    });

    return () => {
      cancelled = true;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const updateSave = (updater: (prev: SaveData) => SaveData) => {
    setSave((prev) => {
      const next = persistSaveData(updater(prev));
      setStorageStatus(getStorageStatus());
      return next;
    });
  };

  const handleSettingsChange = (nextSettings: GameSettings) => {
    updateSave((prev) => ({ ...prev, settings: nextSettings }));
    engineRef.current?.updateSettings(nextSettings);
  };

  const handleManualSave = async (): Promise<boolean> => {
    const outcome = await saveGameData(saveRef.current);
    setSave(outcome.save);
    setStorageStatus(outcome.status);
    return outcome.ok;
  };

  const handleResetProgress = async (): Promise<void> => {
    const { save: fresh, status } = await resetAllProgress();
    setSave(fresh);
    setStorageStatus(status);
    engineRef.current?.updateSettings(fresh.settings);
    setGaragePreviewId(fresh.selectedVehicleId);
    engineRef.current?.setShowroomVehicle(fresh.selectedVehicleId, undefined);
  };

  const goHome = () => {
    engineRef.current?.playUiClick();
    // Award Free Roam exploration credits if leaving an active free roam session
    if (isFreeRoam && hudRef.current && hudRef.current.freeRoamCreditsEarned > 0) {
      const earned = hudRef.current.freeRoamCreditsEarned;
      const distKm = hudRef.current.distanceKm;
      updateSave((prev) => ({
        ...prev,
        credits: prev.credits + earned,
        totalDistanceKm: prev.totalDistanceKm + distKm,
      }));
    }
    setIsFreeRoam(false);
    setRaceResult(null);
    setHud(null);
    const curId = saveRef.current.selectedVehicleId;
    const paint = saveRef.current.paintOverrides[curId];
    const custom = saveRef.current.customizations?.[curId];
    engineRef.current?.setShowroomOpenState({ doors: false, hood: false, trunk: false });
    engineRef.current?.setShowroomInsets(0, 0, 0, 0);
    engineRef.current?.enterShowroom(curId, paint || undefined, false, custom);
    setScreen('home');
  };

  const openGarage = () => {
    engineRef.current?.playUiClick();
    const curId = saveRef.current.selectedVehicleId;
    setGaragePreviewId(curId);
    const paint = saveRef.current.paintOverrides[curId];
    const custom = saveRef.current.customizations?.[curId];
    engineRef.current?.enterShowroom(curId, paint || undefined, true, custom);
    setScreen('garage');
  };

  const handleGaragePreview = (id: string) => {
    engineRef.current?.playUiClick();
    setGaragePreviewId(id);
    const paint = saveRef.current.paintOverrides[id];
    const custom = saveRef.current.customizations?.[id];
    engineRef.current?.setShowroomVehicle(id, paint || undefined, custom);
  };

  const handleGarageSelectOwned = (id: string) => {
    if (!saveRef.current.ownedVehicleIds.includes(id)) return;
    engineRef.current?.playUiClick();
    updateSave((prev) => ({ ...prev, selectedVehicleId: id }));
    const paint = saveRef.current.paintOverrides[id];
    const custom = saveRef.current.customizations?.[id];
    engineRef.current?.setShowroomVehicle(id, paint || undefined, custom);
  };

  const handleGaragePurchase = (id: string): { ok: boolean; reason?: string } => {
    const res = purchaseVehicle(saveRef.current, id);
    if (res.ok) {
      engineRef.current?.playPurchaseSfx();
      setSave(res.save);
      const paint = res.save.paintOverrides[id];
      engineRef.current?.setShowroomVehicle(id, paint || undefined, res.save.customizations?.[id]);
    }
    return { ok: res.ok, reason: res.reason };
  };

  const handlePaintChange = (id: string, hex: string) => {
    engineRef.current?.playUiClick();
    updateSave((prev) => {
      const prevCustom = prev.customizations?.[id] || createDefaultCustomization(hex);
      return {
        ...prev,
        paintOverrides: { ...prev.paintOverrides, [id]: hex },
        customizations: { ...prev.customizations, [id]: { ...prevCustom, paintHex: hex } },
      };
    });
    engineRef.current?.setShowroomPaint(hex || undefined);
  };

  const handleCustomizationChange = (id: string, next: VehicleCustomization) => {
    engineRef.current?.playUiClick();
    updateSave((prev) => ({
      ...prev,
      paintOverrides: { ...prev.paintOverrides, [id]: next.paintHex },
      customizations: { ...prev.customizations, [id]: next },
    }));
    engineRef.current?.setShowroomCustomization(next);
  };

  const handleResetCustomization = (id: string) => {
    engineRef.current?.playUiClick();
    const prevCustom = saveRef.current.customizations?.[id];
    const resetVisuals: VehicleCustomization = {
      ...createDefaultCustomization(''),
      engineLevel: prevCustom?.engineLevel ?? 0,
      brakeLevel: prevCustom?.brakeLevel ?? 0,
      suspensionLevel: prevCustom?.suspensionLevel ?? 0,
      gripLevel: prevCustom?.gripLevel ?? 0,
    };
    updateSave((prev) => ({
      ...prev,
      paintOverrides: { ...prev.paintOverrides, [id]: '' },
      customizations: { ...prev.customizations, [id]: resetVisuals },
    }));
    engineRef.current?.setShowroomCustomization(resetVisuals);
  };

  const handlePurchaseUpgrade = (id: string, key: UpgradeKey): { ok: boolean; reason?: string } => {
    const res = purchaseVehicleUpgrade(saveRef.current, id, key);
    if (res.ok) {
      engineRef.current?.playPurchaseSfx();
      setSave(res.save);
      setStorageStatus(getStorageStatus());
    }
    return { ok: res.ok, reason: res.reason };
  };

  const handleAiDifficultyChange = (aiDifficulty: AiDifficulty) => {
    engineRef.current?.playUiClick();
    const nextSettings = { ...saveRef.current.settings, aiDifficulty };
    updateSave((prev) => ({ ...prev, settings: nextSettings }));
    engineRef.current?.updateSettings(nextSettings);
  };

  const handleResetShowroomView = useCallback(() => {
    engineRef.current?.playUiClick();
    engineRef.current?.resetShowroomView();
  }, []);

  const handleShowroomAutoRotate = useCallback((enabled: boolean) => {
    engineRef.current?.playUiClick();
    engineRef.current?.setShowroomAutoRotate(enabled);
  }, []);

  const handleShowroomInsets = useCallback((left: number, right: number, top: number, bottom: number) => {
    engineRef.current?.setShowroomInsets(left, right, top, bottom);
  }, []);

  const handleShowroomOpenState = useCallback((open: { doors?: boolean; hood?: boolean; trunk?: boolean }) => {
    engineRef.current?.setShowroomOpenState(open);
  }, []);

  const tryLockLandscape = () => {
    try {
      const ori = window.screen?.orientation as unknown as { lock?: (mode: string) => Promise<void> } | undefined;
      if (ori && typeof ori.lock === 'function') {
        void ori.lock('landscape').catch(() => {});
      }
    } catch {
      // Orientation lock unsupported — rotate overlay guides mobile users
    }
  };

  const handleLaunchMap = (map: MapDef, freeRoam: boolean) => {
    tryLockLandscape();
    engineRef.current?.playUiClick();
    setActiveMap(map);
    setIsFreeRoam(freeRoam);
    setRaceResult(null);
    const curId = saveRef.current.selectedVehicleId;
    const paint = saveRef.current.paintOverrides[curId];
    const custom = saveRef.current.customizations?.[curId];
    engineRef.current?.startRace(map, curId, paint || undefined, freeRoam, custom);
    setScreen('racing');
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#090C11] text-[#F1F5F9]">
      {/* Isolated WebGL canvas mount container (never torn down on React UI updates) */}
      <div ref={mountRef} className="fixed inset-0 z-0 touch-none" />

      {screen === 'home' && (
        <HomeMenu
          credits={save.credits}
          selectedVehicle={selectedVehicle}
          onStart={() => {
            engineRef.current?.playUiClick();
            setScreen('mode_select');
          }}
          onFreeRoam={() => {
            engineRef.current?.playUiClick();
            setActiveMode(null);
            setScreen('free_roam_select');
          }}
          onGarage={openGarage}
          onSettings={() => {
            engineRef.current?.playUiClick();
            setReturnScreen('home');
            setScreen('settings');
          }}
          onExit={() => {
            engineRef.current?.playUiClick();
            setScreen('exited');
          }}
        />
      )}

      {screen === 'mode_select' && (
        <ModeSelect
          selectedVehicle={selectedVehicle}
          onSelectMode={(mode) => {
            engineRef.current?.playUiClick();
            setActiveMode(mode);
            setScreen('map_select');
          }}
          onBack={() => {
            engineRef.current?.playUiClick();
            setScreen('home');
          }}
        />
      )}

      {screen === 'map_select' && activeMode && (
        <MapSelect
          mode={activeMode}
          selectedVehicle={selectedVehicle}
          bestTimes={save.bestTimes}
          aiDifficulty={save.settings.aiDifficulty ?? 'normal'}
          onAiDifficultyChange={handleAiDifficultyChange}
          onLaunch={handleLaunchMap}
          onBack={() => {
            engineRef.current?.playUiClick();
            setScreen('mode_select');
          }}
        />
      )}

      {screen === 'free_roam_select' && (
        <MapSelect
          mode={null}
          selectedVehicle={selectedVehicle}
          bestTimes={save.bestTimes}
          aiDifficulty={save.settings.aiDifficulty ?? 'normal'}
          onAiDifficultyChange={handleAiDifficultyChange}
          onLaunch={handleLaunchMap}
          onBack={() => {
            engineRef.current?.playUiClick();
            setScreen('home');
          }}
        />
      )}

      {screen === 'garage' && (
        <GarageScreen
          credits={save.credits}
          ownedIds={save.ownedVehicleIds}
          selectedId={save.selectedVehicleId}
          previewId={garagePreviewId}
          paintOverrides={save.paintOverrides}
          customizations={save.customizations || {}}
          onPreview={handleGaragePreview}
          onSelectOwned={handleGarageSelectOwned}
          onPurchase={handleGaragePurchase}
          onPaintChange={handlePaintChange}
          onCustomizationChange={handleCustomizationChange}
          onResetCustomization={handleResetCustomization}
          onPurchaseUpgrade={handlePurchaseUpgrade}
          onResetView={handleResetShowroomView}
          onAutoRotateChange={handleShowroomAutoRotate}
          onSetShowroomOpenState={handleShowroomOpenState}
          onInsetsChange={handleShowroomInsets}
          onBack={goHome}
        />
      )}

      {screen === 'settings' && (
        <SettingsModal
          settings={save.settings}
          saveData={save}
          storageStatus={storageStatus}
          onChange={handleSettingsChange}
          onManualSave={handleManualSave}
          onResetProgress={handleResetProgress}
          onBack={() => {
            engineRef.current?.playUiClick();
            setScreen(returnScreen);
          }}
        />
      )}

      {(screen === 'racing' || screen === 'paused') && hud && (
        <RaceHud
          hud={hud}
          minimapPoints={minimapPoints}
          showFps={save.settings.showFps}
          onPause={() => {
            engineRef.current?.playUiClick();
            engineRef.current?.setPaused(true);
            setScreen('paused');
          }}
        />
      )}

      {screen === 'racing' && (
        <MobileControls
          category={selectedVehicle.category}
          nitro={hud?.nitro ?? 0}
          nitroActive={Boolean(hud?.nitroActive)}
          nitroArmed={Boolean(hud?.nitroArmed)}
          onInputChange={(next) => engineRef.current?.setTouchInput(next)}
          onNitroToggle={() => engineRef.current?.toggleNitro()}
          onCameraSwitch={() => {
            engineRef.current?.playUiClick();
            const nextCam = engineRef.current?.cycleCameraView();
            if (nextCam) {
              updateSave((prev) => ({
                ...prev,
                settings: { ...prev.settings, cameraView: nextCam },
              }));
            }
          }}
          onReset={() => {
            engineRef.current?.playUiClick();
            engineRef.current?.resetPlayerToTrack();
          }}
        />
      )}

      {/* Honest storage-unavailable banner (never fakes saving) */}
      {!storageStatus.available && screen !== 'racing' && screen !== 'settings' && (
        <div className="fixed bottom-2 left-1/2 z-40 -translate-x-1/2 border border-amber-500/60 bg-[#271b08]/92 px-3 py-1.5 text-[11px] font-medium text-amber-200">
          Storage unavailable — progress won&apos;t persist after closing.
        </div>
      )}

      {/* Portrait mode rotate prompt for mobile devices */}
      <div className="rr-rotate-overlay fixed inset-0 z-50 flex-col items-center justify-center bg-[#090C11] p-8 text-center">
        <div className="font-display text-2xl font-bold tracking-[0.14em] text-red-500">
          ROHAN RACING
        </div>
        <div className="mt-4 h-12 w-20 rounded-md border-2 border-white/70" />
        <p className="mt-5 max-w-xs text-sm font-medium text-slate-200">
          Please rotate your phone horizontally to landscape mode to play.
        </p>
      </div>

      {screen === 'paused' && (
        <PauseModal
          isFreeRoam={isFreeRoam}
          onResume={() => {
            engineRef.current?.playUiClick();
            engineRef.current?.setPaused(false);
            setScreen('racing');
          }}
          onRestart={() => {
            engineRef.current?.playUiClick();
            if (isFreeRoam) {
              engineRef.current?.resetPlayerToTrack();
              engineRef.current?.setPaused(false);
              setScreen('racing');
            } else if (activeMap) {
              handleLaunchMap(activeMap, false);
            }
          }}
          onSettings={() => {
            engineRef.current?.playUiClick();
            setReturnScreen('paused');
            setScreen('settings');
          }}
          onExitToMenu={goHome}
        />
      )}

      {screen === 'results' && raceResult && (
        <ResultsModal
          result={raceResult}
          onRaceAgain={() => {
            if (activeMap) handleLaunchMap(activeMap, false);
          }}
          onGarage={() => {
            setRaceResult(null);
            setHud(null);
            openGarage();
          }}
          onHome={goHome}
        />
      )}

      {screen === 'exited' && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#090C11] p-8 text-center">
          <h1 className="font-display text-4xl font-bold tracking-[0.14em] text-white">
            ROHAN RACING
          </h1>
          <p className="mt-3 max-w-md text-sm text-slate-400">
            Session ended. All Racing Credits, owned vehicles, paint finishes, and settings are saved locally in your browser.
          </p>
          <button
            type="button"
            onClick={() => {
              engineRef.current?.playUiClick();
              setScreen('home');
            }}
            className="mt-8 h-12 bg-[#E53935] px-8 font-display text-sm font-bold tracking-[0.14em] text-white hover:bg-[#dc2626] cursor-pointer"
          >
            RETURN TO MENU
          </button>
        </div>
      )}
    </div>
  );
}
