import { useState } from 'react';
import { AlertTriangle, ArrowLeft, RotateCcw, Save } from 'lucide-react';
import {
  AiDifficulty,
  CameraViewMode,
  ControlScheme,
  FpsLimit,
  GameSettings,
  GraphicsQuality,
  SaveData,
  ShadowQuality,
  StorageStatus,
} from '../game/types';
import { formatCredits } from '../game/vehicles';

interface SettingsModalProps {
  settings: GameSettings;
  saveData: SaveData;
  storageStatus: StorageStatus;
  onChange: (next: GameSettings) => void;
  onManualSave: () => Promise<boolean>;
  onResetProgress: () => Promise<void>;
  onBack: () => void;
}

export function SettingsModal({
  settings,
  saveData,
  storageStatus,
  onChange,
  onManualSave,
  onResetProgress,
  onBack,
}: SettingsModalProps) {
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleManualSave = async () => {
    setBusy(true);
    const ok = await onManualSave();
    setBusy(false);
    setSaveMessage(
      ok
        ? { ok: true, text: 'Game saved successfully.' }
        : { ok: false, text: 'Save failed — browser storage is unavailable.' }
    );
  };

  const handleConfirmReset = async () => {
    setBusy(true);
    await onResetProgress();
    setBusy(false);
    setConfirmReset(false);
    setSaveMessage({ ok: true, text: 'Progress reset to defaults.' });
  };

  const formatTimestamp = (iso: string | null) => {
    if (!iso) return 'Not saved yet';
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return 'Unknown';
    }
  };
  const update = <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-[#090C11]/95 p-3 sm:p-5 md:p-8 rr-safe-pad">
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between border-b border-white/12 pb-2.5 sm:pb-3.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 items-center gap-1.5 border border-white/15 bg-[#111620] px-3 text-xs sm:text-sm font-medium text-white hover:bg-[#1c2432] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
          <h1 className="font-display text-lg sm:text-2xl font-bold tracking-[0.1em] text-white">
            SETTINGS
          </h1>
        </div>
      </div>

      <div className="rr-scroll mx-auto mt-3 sm:mt-5 grid w-full max-w-4xl flex-1 grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 overflow-y-auto pb-6">
        {/* Graphics & Rendering */}
        <section className="space-y-3.5 sm:space-y-4 border border-white/12 bg-[#10151F] p-4 sm:p-5">
          <h2 className="font-display text-xs sm:text-sm font-bold tracking-[0.14em] text-red-400">
            GRAPHICS &amp; RENDERING
          </h2>

          <SettingSelect<GraphicsQuality>
            label="Graphics Quality"
            value={settings.graphicsQuality}
            options={[
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
              { value: 'ultra', label: 'Ultra' },
            ]}
            onChange={(v) => update('graphicsQuality', v)}
          />

          <SettingSelect<number>
            label="Resolution Scale"
            value={settings.resolutionScale}
            options={[
              { value: 0.5, label: '50%' },
              { value: 0.75, label: '75%' },
              { value: 1.0, label: '100%' },
            ]}
            onChange={(v) => update('resolutionScale', v)}
          />

          <SettingSelect<ShadowQuality>
            label="Shadow Quality"
            value={settings.shadowQuality}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
            ]}
            onChange={(v) => update('shadowQuality', v)}
          />

          <SettingToggle
            label="Motion Blur (Optional · Off by default)"
            checked={settings.motionBlur}
            onChange={(v) => update('motionBlur', v)}
          />

          <SettingSelect<FpsLimit>
            label="FPS Limit"
            value={settings.fpsLimit ?? 0}
            options={[
              { value: 30, label: '30 FPS' },
              { value: 60, label: '60 FPS' },
              { value: 90, label: '90 FPS' },
              { value: 120, label: '120 FPS' },
              { value: 0, label: 'Unlimited' },
            ]}
            onChange={(v) => update('fpsLimit', v)}
          />

          <SettingToggle
            label="Adaptive Resolution"
            checked={settings.adaptiveQuality ?? true}
            onChange={(v) => update('adaptiveQuality', v)}
          />

          <SettingToggle
            label="FPS Display"
            checked={settings.showFps}
            onChange={(v) => update('showFps', v)}
          />
        </section>

        {/* Audio & Music */}
        <section className="space-y-3.5 sm:space-y-4 border border-white/12 bg-[#10151F] p-4 sm:p-5">
          <h2 className="font-display text-xs sm:text-sm font-bold tracking-[0.14em] text-red-400">
            SOUND &amp; MUSIC
          </h2>

          <SettingSlider
            label="Master Volume"
            value={settings.masterVolume ?? 1}
            min={0}
            max={1}
            step={0.05}
            display={`${Math.round((settings.masterVolume ?? 1) * 100)}%`}
            onChange={(v) => update('masterVolume', v)}
          />

          <SettingToggle
            label="Sound Effects"
            checked={settings.sfxEnabled}
            onChange={(v) => update('sfxEnabled', v)}
          />
          <SettingSlider
            label="SFX Volume"
            value={settings.sfxVolume}
            min={0}
            max={1}
            step={0.05}
            display={`${Math.round(settings.sfxVolume * 100)}%`}
            onChange={(v) => update('sfxVolume', v)}
          />

          <SettingToggle
            label="Background Music"
            checked={settings.musicEnabled}
            onChange={(v) => update('musicEnabled', v)}
          />
          <SettingSlider
            label="Music Volume"
            value={settings.musicVolume}
            min={0}
            max={1}
            step={0.05}
            display={`${Math.round(settings.musicVolume * 100)}%`}
            onChange={(v) => update('musicVolume', v)}
          />
        </section>

        {/* Controls */}
        <section className="space-y-3.5 sm:space-y-4 border border-white/12 bg-[#10151F] p-4 sm:p-5">
          <h2 className="font-display text-xs sm:text-sm font-bold tracking-[0.14em] text-red-400">
            CONTROLS
          </h2>

          <SettingSelect<ControlScheme>
            label="Key Binding"
            value={settings.controlScheme}
            options={[
              { value: 'both', label: 'WASD + Arrows' },
              { value: 'wasd', label: 'WASD Only' },
              { value: 'arrows', label: 'Arrows Only' },
            ]}
            onChange={(v) => update('controlScheme', v)}
          />

          <SettingSlider
            label="Steering Sensitivity"
            value={settings.steeringSensitivity}
            min={0.5}
            max={1.5}
            step={0.05}
            display={`${settings.steeringSensitivity.toFixed(2)}x`}
            onChange={(v) => update('steeringSensitivity', v)}
          />

          <SettingSlider
            label="Touch Sensitivity"
            value={settings.touchSensitivity ?? 1}
            min={0.6}
            max={1.4}
            step={0.05}
            display={`${(settings.touchSensitivity ?? 1).toFixed(2)}x`}
            onChange={(v) => update('touchSensitivity', v)}
          />

          <SettingSelect<AiDifficulty>
            label="AI Difficulty"
            value={settings.aiDifficulty ?? 'normal'}
            options={[
              { value: 'easy', label: 'Easy' },
              { value: 'normal', label: 'Normal' },
              { value: 'hard', label: 'Hard' },
              { value: 'expert', label: 'Expert' },
              { value: 'professional', label: 'Pro' },
            ]}
            onChange={(v) => update('aiDifficulty', v)}
          />

          <SettingToggle
            label="Speed-Sensitive Steering Assist"
            checked={settings.steeringAssist}
            onChange={(v) => update('steeringAssist', v)}
          />
        </section>

        {/* Camera */}
        <section className="space-y-3.5 sm:space-y-4 border border-white/12 bg-[#10151F] p-4 sm:p-5">
          <h2 className="font-display text-xs sm:text-sm font-bold tracking-[0.14em] text-red-400">
            CAMERA
          </h2>

          <SettingSelect<CameraViewMode>
            label="Default View"
            value={settings.cameraView}
            options={[
              { value: 'chase_far', label: 'Far Chase' },
              { value: 'chase_close', label: 'Close Chase' },
              { value: 'cockpit', label: 'Cockpit' },
              { value: 'hood', label: 'Hood' },
            ]}
            onChange={(v) => update('cameraView', v)}
          />

          <SettingSlider
            label="Chase Distance"
            value={settings.cameraDistance}
            min={0.8}
            max={1.3}
            step={0.05}
            display={`${Math.round(settings.cameraDistance * 100)}%`}
            onChange={(v) => update('cameraDistance', v)}
          />

          <SettingSlider
            label="Base Field of View"
            value={settings.cameraFov}
            min={55}
            max={80}
            step={1}
            display={`${settings.cameraFov}°`}
            onChange={(v) => update('cameraFov', v)}
          />

          <SettingToggle
            label="Impact Camera Shake"
            checked={settings.cameraShake}
            onChange={(v) => update('cameraShake', v)}
          />
        </section>

        {/* Save Data & Progress */}
        <section className="space-y-3 border border-white/12 bg-[#10151F] p-4 sm:p-5 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xs sm:text-sm font-bold tracking-[0.14em] text-red-400">
              SAVE DATA &amp; PROGRESS
            </h2>
            <span
              className={`border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                storageStatus.available
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                  : 'border-amber-500/50 bg-amber-950/40 text-amber-300'
              }`}
            >
              {storageStatus.engine === 'indexeddb'
                ? `IndexedDB · v${saveData.version}`
                : storageStatus.engine === 'localstorage'
                  ? `localStorage · v${saveData.version}`
                  : 'Storage Unavailable'}
            </span>
          </div>

          {!storageStatus.available && (
            <div className="flex items-start gap-2 border border-amber-500/50 bg-amber-950/35 px-3 py-2 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>
                {storageStatus.lastError ||
                  'Browser storage is disabled or blocked. Progress will not persist after closing the game.'}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="border border-white/10 bg-[#0B1018] px-3 py-2">
              <div className="text-[10px] text-slate-400">BALANCE</div>
              <div className="mt-0.5 font-mono font-bold text-amber-400">
                {formatCredits(saveData.credits)}
              </div>
            </div>
            <div className="border border-white/10 bg-[#0B1018] px-3 py-2">
              <div className="text-[10px] text-slate-400">OWNED VEHICLES</div>
              <div className="mt-0.5 font-mono font-bold text-white">
                {saveData.ownedVehicleIds.length} ({saveData.purchasedCarIds.length}C / {saveData.purchasedMotorcycleIds.length}B bought)
              </div>
            </div>
            <div className="border border-white/10 bg-[#0B1018] px-3 py-2">
              <div className="text-[10px] text-slate-400">RACES / WINS</div>
              <div className="mt-0.5 font-mono font-bold text-white">
                {saveData.racesCompleted} / {saveData.racesWon}
              </div>
            </div>
            <div className="border border-white/10 bg-[#0B1018] px-3 py-2">
              <div className="text-[10px] text-slate-400">LAST SAVED</div>
              <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-200 truncate">
                {formatTimestamp(saveData.lastSavedAt)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={handleManualSave}
              className="flex h-9 items-center gap-1.5 bg-[#E53935] px-4 font-display text-xs font-bold tracking-[0.12em] text-white hover:bg-[#dc2626] disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>SAVE GAME</span>
            </button>

            {!confirmReset ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmReset(true)}
                className="flex h-9 items-center gap-1.5 border border-white/20 bg-white/5 px-4 font-display text-xs font-semibold tracking-[0.12em] text-slate-200 hover:bg-white/12 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>RESET PROGRESS</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 border border-red-500/60 bg-red-950/40 px-3 py-1.5">
                <span className="text-xs font-medium text-red-200">
                  Erase all credits, vehicles &amp; history?
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmReset}
                  className="bg-[#E53935] px-2.5 py-1 font-mono text-[11px] font-bold text-white cursor-pointer"
                >
                  CONFIRM
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmReset(false)}
                  className="border border-white/20 px-2.5 py-1 font-mono text-[11px] text-slate-200 cursor-pointer"
                >
                  CANCEL
                </button>
              </div>
            )}

            {saveMessage && (
              <span
                className={`text-xs font-medium ${
                  saveMessage.ok ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {saveMessage.text}
              </span>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function SettingToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-slate-200">{label}</span>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`h-8 w-16 font-mono text-xs font-bold tracking-wider cursor-pointer ${
          checked
            ? 'bg-[#E53935] text-white'
            : 'border border-white/20 bg-white/5 text-slate-400'
        }`}
      >
        {checked ? 'ON' : 'OFF'}
      </button>
    </div>
  );
}

function SettingSlider({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-sm">
        <span className="text-slate-200">{label}</span>
        <span className="font-mono text-xs tabular-nums text-amber-400">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-[#E53935] cursor-pointer"
      />
    </div>
  );
}

function SettingSelect<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 text-sm text-slate-200">{label}</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`px-3 py-1.5 font-mono text-xs font-semibold cursor-pointer ${
              value === opt.value
                ? 'bg-[#E53935] text-white'
                : 'border border-white/15 bg-white/5 text-slate-300 hover:bg-white/12'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
