import { HudSnapshot, MinimapPoint, RaceResult } from '../game/types';
import { formatCredits } from '../game/vehicles';

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
}

interface RaceHudProps {
  hud: HudSnapshot;
  minimapPoints: MinimapPoint[];
  showFps: boolean;
  onPause: () => void;
}

export function RaceHud({ hud, minimapPoints, showFps, onPause }: RaceHudProps) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of minimapPoints) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const mw = Math.max(10, maxX - minX);
  const mh = Math.max(10, maxZ - minZ);
  const toMapX = (x: number) => ((x - minX) / mw) * 86 + 10;
  const toMapY = (z: number) => ((z - minZ) / mh) * 62 + 10;
  const pathD =
    minimapPoints.length > 0
      ? minimapPoints
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toMapX(p.x).toFixed(1)} ${toMapY(p.z).toFixed(1)}`)
          .join(' ') + ' Z'
      : '';

  const rpmPct = Math.round(hud.rpmRatio * 100);
  const redline = hud.rpmRatio > 0.85;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {/* CSS radial edge fallback — ONLY when GPU radial motion blur pass is bypassed (Low quality / software WebGL) */}
      {!hud.gpuMotionBlurActive && hud.motionBlurIntensity > 0.01 && (
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            opacity: hud.motionBlurIntensity * 0.48,
            background:
              'radial-gradient(ellipse at center, rgba(255,255,255,0) 56%, rgba(226,232,240,0.22) 82%, rgba(255,255,255,0.42) 100%)',
          }}
        />
      )}

      {/* Top Left: Ultra-Compact Single-Row Race Telemetry Strip */}
      <div
        className="fixed flex items-center divide-x divide-white/12 border border-white/12 bg-[#090D14]/60"
        style={{
          top: 'max(8px, env(safe-area-inset-top))',
          left: 'max(12px, env(safe-area-inset-left))',
        }}
      >
        {!hud.isFreeRoam ? (
          <>
            <div className="px-2 py-1 flex items-baseline gap-1">
              <span className="text-[8px] font-medium tracking-[0.12em] text-slate-400">POS</span>
              <span className="font-display text-sm sm:text-base font-bold leading-none tabular-nums text-white">
                {hud.position}
                <span className="text-[10px] text-slate-400">/{hud.totalRacers}</span>
              </span>
            </div>
            <div className="px-2 py-1 flex items-baseline gap-1">
              <span className="text-[8px] font-medium tracking-[0.12em] text-slate-400">LAP</span>
              <span className="font-display text-sm sm:text-base font-bold leading-none tabular-nums text-white">
                {hud.lap}
                <span className="text-[10px] text-slate-400">/{hud.totalLaps}</span>
              </span>
            </div>
            <div className="px-2 py-1 font-mono text-[11px] sm:text-xs font-semibold leading-none tabular-nums text-slate-100">
              {formatClock(hud.raceTime)}
            </div>
          </>
        ) : (
          <div className="px-2.5 py-1 flex items-center gap-2">
            <span className="text-[8px] font-bold tracking-[0.14em] text-amber-400">ROAM</span>
            <span className="font-mono text-[10px] sm:text-[11px] font-semibold tabular-nums text-slate-100">
              {hud.distanceKm.toFixed(1)} km &middot; +{formatCredits(hud.freeRoamCreditsEarned)}
            </span>
          </div>
        )}
      </div>

      {/* Top Right: Compact Pause + Optional FPS + Slim Minimap */}
      <div
        className="fixed flex flex-col items-end gap-1"
        style={{
          top: 'max(8px, env(safe-area-inset-top))',
          right: 'max(12px, env(safe-area-inset-right))',
        }}
      >
        <div className="flex items-center gap-1">
          {showFps && (
            <div className="border border-white/12 bg-[#090D14]/60 px-1.5 py-1 font-mono text-[9px] leading-none tabular-nums text-emerald-400">
              {hud.fps}
            </div>
          )}
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause"
            className="pointer-events-auto rr-touch-btn h-7 border border-white/18 bg-[#090D14]/65 px-2.5 font-display text-[10px] font-bold tracking-[0.12em] text-white active:bg-white/25 cursor-pointer"
          >
            II
          </button>
        </div>
        <svg
          width="74"
          height="56"
          viewBox="0 0 106 82"
          className="hidden sm:block border border-white/12 bg-[#090D14]/52"
        >
          {pathD && (
            <path d={pathD} fill="none" stroke="rgba(255,255,255,0.34)" strokeWidth="4" strokeLinejoin="round" />
          )}
          {hud.minimapRacers.map((r, i) => (
            <circle
              key={i}
              cx={toMapX(r.x)}
              cy={toMapY(r.z)}
              r={r.isPlayer ? 4.8 : 2.8}
              fill={r.isPlayer ? '#E53935' : r.color}
              stroke={r.isPlayer ? '#FFFFFF' : '#090D14'}
              strokeWidth={r.isPlayer ? 1.5 : 0.7}
            />
          ))}
        </svg>
      </div>

      {/* Countdown / Wrong Way / Drift */}
      {hud.countdown >= 0 && (
        <div className="fixed inset-0 flex items-center justify-center">
          <div className="font-display text-6xl sm:text-7xl font-bold tracking-[0.14em] text-white drop-shadow-[0_6px_18px_rgba(0,0,0,0.85)]">
            {hud.countdown === 0 ? 'GO' : hud.countdown}
          </div>
        </div>
      )}

      {hud.wrongWay && (
        <div className="fixed left-1/2 top-12 -translate-x-1/2 border border-red-500/75 bg-[#7f1d1d]/85 px-3 py-1 font-display text-xs sm:text-sm font-bold tracking-[0.14em] text-white">
          WRONG WAY
        </div>
      )}

      {hud.engineRespawnTimer !== undefined && hud.engineRespawnTimer > 0 && (
        <div className="fixed inset-0 flex flex-col items-center justify-center bg-[#190505]/45">
          <div className="border-2 border-red-500 bg-[#0B0F16]/92 px-6 py-4 text-center">
            <div className="font-display text-2xl sm:text-3xl font-bold tracking-[0.16em] text-red-500">
              ENGINE DAMAGE
            </div>
            <div className="mt-1.5 font-mono text-sm sm:text-base font-bold tabular-nums text-white">
              RESPAWNING IN {Math.max(1, Math.ceil(hud.engineRespawnTimer))}
            </div>
          </div>
        </div>
      )}

      {(hud.drifting || hud.inMud || hud.airborne) && (
        <div
          className="fixed left-1/2 -translate-x-1/2 flex items-center gap-2 font-display text-[10px] font-bold tracking-[0.14em] drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
          style={{ bottom: 'max(66px, calc(env(safe-area-inset-bottom) + 58px))' }}
        >
          {hud.drifting && <span className="text-amber-400">DRIFT {hud.driftScore}</span>}
          {hud.inMud && <span className="border border-amber-700/70 bg-[#2a1a0d]/80 px-1.5 py-0.5 text-amber-300">MUD</span>}
          {hud.airborne && <span className="border border-sky-400/70 bg-[#082032]/80 px-1.5 py-0.5 text-sky-300">AIR</span>}
        </div>
      )}

      {/* Bottom Center: Minimalist Compact Speedometer / Gear / Thin RPM Bar + Conditional Damage Diagram */}
      <div
        className="fixed left-1/2 -translate-x-1/2 flex items-end gap-1.5"
        style={{ bottom: 'max(8px, env(safe-area-inset-bottom))' }}
      >
        <div className="w-[142px] sm:w-[162px] border border-white/12 bg-[#090D14]/60 px-2.5 py-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1">
              <span className="font-display text-2xl sm:text-[26px] font-bold leading-none tabular-nums text-white">
                {hud.speedKmh}
              </span>
              <span className="font-mono text-[8px] tracking-[0.1em] text-slate-400">KM/H</span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-[7px] tracking-[0.1em] text-slate-400">G</span>
              <span className="font-display text-base sm:text-lg font-bold leading-none tabular-nums text-amber-400">
                {hud.gear}
              </span>
            </div>
          </div>
          <div className="mt-1 h-[3px] w-full bg-white/14">
            <div className={`h-full ${redline ? 'bg-[#E53935]' : 'bg-amber-400'}`} style={{ width: `${rpmPct}%` }} />
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span
              className={`font-mono text-[8px] font-bold tracking-[0.08em] ${
                hud.nitroActive || hud.nitroArmed ? 'text-sky-100' : 'text-sky-300'
              }`}
            >
              {hud.nitroActive || hud.nitroArmed ? 'N2O ON' : 'N2O'}
            </span>
            <div className="h-[4px] flex-1 bg-white/12">
              <div
                className={`h-full transition-colors ${
                  hud.nitroActive ? 'bg-white' : hud.nitroArmed ? 'bg-sky-200' : 'bg-sky-400'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, hud.nitro ?? 0))}%` }}
              />
            </div>
            <span className="font-mono text-[8px] tabular-nums text-sky-200">{hud.nitro ?? 0}%</span>
          </div>
        </div>

        {hud.damage && hud.damage.overallPct > 0 && (() => {
          const d = hud.damage;
          const zoneColor = (v: number) =>
            v >= 0.72 ? '#ef4444' : v >= 0.35 ? '#f59e0b' : v >= 0.08 ? '#fde047' : 'rgba(255,255,255,0.28)';
          const isBike = hud.vehicleCategory === 'motorcycle';
          return (
            <div
              className="border border-white/12 bg-[#090D14]/60 px-1.5 py-1 flex flex-col items-center justify-center"
              aria-label={`Vehicle damage ${d.overallPct}%`}
            >
              {isBike ? (
                <svg width="24" height="38" viewBox="0 0 24 38">
                  <rect x="8.5" y="2" width="7" height="8" rx="2" fill={zoneColor(Math.max(d.flWheel, d.frWheel))} />
                  <rect x="7" y="10" width="10" height="10" rx="2" fill={zoneColor(d.front)} />
                  <rect x="7.5" y="20" width="9" height="8" rx="1.5" fill={zoneColor(d.rear)} />
                  <rect x="8.5" y="28" width="7" height="8" rx="2" fill={zoneColor(Math.max(d.rlWheel, d.rrWheel))} />
                  <rect x="3" y="11" width="4" height="2" rx="1" fill={zoneColor(d.left)} />
                  <rect x="17" y="11" width="4" height="2" rx="1" fill={zoneColor(d.right)} />
                </svg>
              ) : (
                <svg width="28" height="38" viewBox="0 0 28 38">
                  {/* Body silhouette */}
                  <rect x="6" y="3" width="16" height="32" rx="3" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
                  {/* Front bumper / hood */}
                  <rect x="6.5" y="3.5" width="15" height="6" rx="1.5" fill={zoneColor(d.front)} />
                  {/* Windshield */}
                  <rect x="8" y="10.5" width="12" height="5" rx="0.8" fill={zoneColor(d.windshield)} />
                  {/* Left & Right doors */}
                  <rect x="6.5" y="16" width="3.5" height="11" rx="0.6" fill={zoneColor(d.left)} />
                  <rect x="18" y="16" width="3.5" height="11" rx="0.6" fill={zoneColor(d.right)} />
                  {/* Rear bumper / panels */}
                  <rect x="6.5" y="28.5" width="15" height="6" rx="1.5" fill={zoneColor(d.rear)} />
                  {/* Four wheel indicators */}
                  <rect x="2.5" y="6.5" width="3" height="6.5" rx="1" fill={zoneColor(d.flWheel)} />
                  <rect x="22.5" y="6.5" width="3" height="6.5" rx="1" fill={zoneColor(d.frWheel)} />
                  <rect x="2.5" y="24.5" width="3" height="6.5" rx="1" fill={zoneColor(d.rlWheel)} />
                  <rect x="22.5" y="24.5" width="3" height="6.5" rx="1" fill={zoneColor(d.rrWheel)} />
                </svg>
              )}
              <span
                className={`font-mono text-[8px] leading-none mt-0.5 tabular-nums ${
                  d.overallPct >= 55 ? 'text-red-400' : 'text-amber-300'
                }`}
              >
                {d.overallPct}%
              </span>
            </div>
          );
        })()}
      </div>
    </div>
  );
}

interface PauseModalProps {
  isFreeRoam: boolean;
  onResume: () => void;
  onRestart: () => void;
  onSettings: () => void;
  onExitToMenu: () => void;
}

export function PauseModal({
  isFreeRoam,
  onResume,
  onRestart,
  onSettings,
  onExitToMenu,
}: PauseModalProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090C11]/86 p-4">
      <div className="w-full max-w-sm border border-white/15 bg-[#10151F] p-5 sm:p-6">
        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-[0.12em] text-white">PAUSED</h2>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="h-11 bg-[#E53935] font-display text-sm font-bold tracking-[0.14em] text-white hover:bg-[#dc2626] cursor-pointer"
          >
            RESUME
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="h-10 border border-white/15 bg-white/5 font-display text-xs font-semibold tracking-[0.14em] text-white hover:bg-white/12 cursor-pointer"
          >
            {isFreeRoam ? 'RESET TO START' : 'RESTART RACE'}
          </button>
          <button
            type="button"
            onClick={onSettings}
            className="h-10 border border-white/15 bg-white/5 font-display text-xs font-semibold tracking-[0.14em] text-white hover:bg-white/12 cursor-pointer"
          >
            SETTINGS
          </button>
          <button
            type="button"
            onClick={onExitToMenu}
            className="h-10 border border-white/15 bg-transparent font-display text-xs font-semibold tracking-[0.14em] text-slate-300 hover:bg-white/8 cursor-pointer"
          >
            {isFreeRoam ? 'END FREE ROAM & COLLECT RC' : 'QUIT TO MENU'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ResultsModalProps {
  result: RaceResult;
  onRaceAgain: () => void;
  onGarage: () => void;
  onHome: () => void;
}

export function ResultsModal({ result, onRaceAgain, onGarage, onHome }: ResultsModalProps) {
  const suffix =
    result.position === 1 ? 'ST' : result.position === 2 ? 'ND' : result.position === 3 ? 'RD' : 'TH';

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090C11]/90 p-3 sm:p-6">
      <div className="rr-scroll max-h-[94vh] w-full max-w-2xl overflow-y-auto border border-white/15 bg-[#10151F] p-5 sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/12 pb-3">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-red-400">
              {result.mode} &middot; {result.mapName}
            </div>
            <h2 className="mt-0.5 font-display text-3xl sm:text-4xl font-bold tracking-[0.06em] text-white">
              FINISHED {result.position}
              <span className="text-xl text-amber-400">{suffix}</span>
            </h2>
            <p className="text-xs text-slate-400">
              {result.playerVehicleName} &middot; {formatClock(result.timeSeconds)}
              {result.isNewBest ? ' · New Best' : ''}
            </p>
          </div>
          <div className="text-right">
            <div className="text-[10px] font-medium tracking-[0.14em] text-slate-400">REWARD EARNED</div>
            <div className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-amber-400">
              +{formatCredits(result.creditsEarned)}
            </div>
          </div>
        </div>

        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-400">
            <span>RACE STANDINGS</span>
            <span>{result.category === 'car' ? 'Cars Only' : 'Motorcycles Only'}</span>
          </div>
          <div className="divide-y divide-white/8 border border-white/10">
            {result.standings.map((s) => (
              <div
                key={s.id}
                className={`flex items-center justify-between px-3 py-1.5 text-xs sm:text-sm ${
                  s.isPlayer ? 'bg-red-950/35 font-semibold text-white' : 'text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="w-5 font-mono tabular-nums text-slate-400">#{s.position}</span>
                  <span>{s.name}</span>
                  <span className="text-[11px] text-slate-400 truncate">&middot; {s.vehicleName}</span>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0 ml-2">
                  {s.finished ? formatClock(s.finishTime) : `Lap ${s.lap}`}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onRaceAgain}
            className="h-10 bg-[#E53935] font-display text-xs sm:text-sm font-bold tracking-[0.12em] text-white hover:bg-[#dc2626] cursor-pointer"
          >
            RACE AGAIN
          </button>
          <button
            type="button"
            onClick={onGarage}
            className="h-10 border border-white/15 bg-white/5 font-display text-xs sm:text-sm font-semibold tracking-[0.12em] text-white hover:bg-white/12 cursor-pointer"
          >
            GARAGE
          </button>
          <button
            type="button"
            onClick={onHome}
            className="h-10 border border-white/15 bg-transparent font-display text-xs sm:text-sm font-semibold tracking-[0.12em] text-slate-300 hover:bg-white/8 cursor-pointer"
          >
            HOME
          </button>
        </div>
      </div>
    </div>
  );
}
