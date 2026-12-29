import { AiDifficulty, MapDef, RacingMode, VehicleSpecs } from '../game/types';
import { getMapsByMode, MAPS, MODE_INFO } from '../game/maps';
import { formatCredits } from '../game/vehicles';
import { ArrowLeft } from 'lucide-react';

interface ModeSelectProps {
  onSelectMode: (mode: RacingMode) => void;
  onBack: () => void;
  selectedVehicle: VehicleSpecs;
}

export function ModeSelect({ onSelectMode, onBack, selectedVehicle }: ModeSelectProps) {
  const modes: RacingMode[] = ['dirt', 'snow', 'highway'];

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between bg-[#090C11]/55 rr-safe-pad sm:p-6">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 border border-white/15 bg-[#0B0F16]/82 px-3 py-2 sm:px-5 sm:py-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 items-center gap-1.5 border border-white/15 bg-[#111620] px-3 text-xs font-medium text-slate-100 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display text-lg sm:text-2xl font-bold tracking-[0.08em] text-white">
              SELECT RACING MODE
            </h1>
            <p className="text-[10px] sm:text-[11px] text-slate-300">
              AI matched to {selectedVehicle.category === 'car' ? 'cars only' : 'motorcycles only'}
            </p>
          </div>
        </div>
        <div className="text-right">
          <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-slate-400">
            {selectedVehicle.brand} &middot; {selectedVehicle.category === 'car' ? 'Car' : 'Motorcycle'}
          </div>
          <div className="font-display text-xs sm:text-base font-bold text-white">
            {selectedVehicle.model}
          </div>
        </div>
      </div>

      <div className="mx-auto my-auto grid w-full max-w-6xl grid-cols-3 gap-3 sm:gap-5 py-3">
        {modes.map((mode, idx) => {
          const info = MODE_INFO[mode];
          const mapCount = getMapsByMode(mode).length;
          return (
            <button
              key={mode}
              type="button"
              onClick={() => onSelectMode(mode)}
              className="flex flex-col justify-between border border-white/15 bg-[#10151F] p-4 sm:p-6 text-left active:bg-white/10 cursor-pointer"
            >
              <div>
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>0{idx + 1}</span>
                  <span>{mapCount} MAPS</span>
                </div>
                <div className="mt-2 h-1 w-10" style={{ backgroundColor: info.accent }} />
                <h2 className="mt-2 font-display text-base sm:text-2xl font-bold tracking-[0.06em] text-white">
                  {info.title}
                </h2>
                <p className="mt-1 text-[11px] sm:text-sm text-slate-300">{info.tagline}</p>
                <p className="mt-2 hidden sm:block text-xs leading-relaxed text-slate-400">{info.description}</p>
              </div>
              <div className="mt-4 border-t border-white/10 pt-2">
                <div className="text-[10px] text-slate-400">{info.surfaceLabel}</div>
                <div className="mt-1 font-display text-xs font-bold tracking-[0.12em]" style={{ color: info.accent }}>
                  CHOOSE MAP &rsaquo;
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TrackPreviewSvg({ map }: { map: MapDef }) {
  const pts = map.controlPoints;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, , z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const pad = 26;
  const w = Math.max(10, maxX - minX);
  const h = Math.max(10, maxZ - minZ);
  const norm = pts.map(([x, , z]) => [
    ((x - minX) / w) * (160 - pad) + pad / 2,
    ((z - minZ) / h) * (80 - pad) + pad / 2,
  ]);
  const d =
    norm.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ') + ' Z';
  const stroke = map.mode === 'dirt' ? '#D97706' : map.mode === 'snow' ? '#38BDF8' : '#E53935';

  return (
    <svg viewBox="0 0 160 80" className="h-16 sm:h-20 w-full bg-[#090C11] border border-white/10">
      <path d={d} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="5" strokeLinejoin="round" />
      <path d={d} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx={norm[0][0]} cy={norm[0][1]} r="3.5" fill="#FFFFFF" />
    </svg>
  );
}

interface MapSelectProps {
  mode: RacingMode | null;
  selectedVehicle: VehicleSpecs;
  bestTimes: Record<string, number>;
  aiDifficulty: AiDifficulty;
  onAiDifficultyChange: (d: AiDifficulty) => void;
  onLaunch: (map: MapDef, isFreeRoam: boolean) => void;
  onBack: () => void;
}

const AI_DIFFS: Array<{ id: AiDifficulty; label: string }> = [
  { id: 'easy', label: 'Easy' },
  { id: 'normal', label: 'Normal' },
  { id: 'hard', label: 'Hard' },
  { id: 'expert', label: 'Expert' },
  { id: 'professional', label: 'Pro' },
];

export function MapSelect({
  mode,
  selectedVehicle,
  bestTimes,
  aiDifficulty,
  onAiDifficultyChange,
  onLaunch,
  onBack,
}: MapSelectProps) {
  const isFreeRoam = mode === null;
  const list = isFreeRoam ? MAPS : getMapsByMode(mode);
  const title = isFreeRoam ? 'FREE ROAM — SELECT MAP' : `${MODE_INFO[mode].title} — SELECT MAP`;

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 100);
    return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-[#090C11]/95 rr-safe-pad sm:p-6">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 border-b border-white/12 pb-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 items-center gap-1.5 border border-white/15 bg-[#111620] px-3 text-xs font-medium text-slate-100 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display text-lg sm:text-2xl font-bold tracking-[0.08em] text-white">
              {title}
            </h1>
            <p className="text-[10px] sm:text-xs text-slate-400">
              {selectedVehicle.name} &middot;{' '}
              {isFreeRoam ? 'Open roam' : `AI: ${selectedVehicle.category === 'car' ? 'Cars only' : 'Motorcycles only'}`}
            </p>
          </div>
        </div>

        {!isFreeRoam && (
          <div className="flex items-center gap-1">
            <span className="mr-1 font-mono text-[9px] uppercase tracking-[0.12em] text-slate-400">AI</span>
            {AI_DIFFS.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => onAiDifficultyChange(d.id)}
                className={`px-2 py-1 font-mono text-[10px] font-semibold cursor-pointer ${
                  aiDifficulty === d.id
                    ? 'bg-[#E53935] text-white'
                    : 'border border-white/15 bg-white/5 text-slate-300'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="rr-scroll mx-auto mt-3 grid w-full max-w-6xl flex-1 grid-cols-3 gap-3 sm:gap-4 overflow-y-auto pb-4">
        {list.map((map) => {
          const accent = MODE_INFO[map.mode].accent;
          const best = bestTimes[map.id];
          return (
            <div key={map.id} className="flex flex-col justify-between border border-white/15 bg-[#10151F] p-3 sm:p-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span style={{ color: accent }} className="uppercase font-semibold">{map.mode}</span>
                  <span>{map.difficulty}</span>
                </div>
                <TrackPreviewSvg map={map} />
                <h2 className="mt-2 font-display text-sm sm:text-lg font-bold text-white leading-tight">{map.name}</h2>
                <p className="hidden sm:block mt-1 text-[11px] text-slate-400">{map.subtitle}</p>

                <div className="mt-2 grid grid-cols-3 gap-1 border-t border-white/10 pt-2 font-mono text-[10px] tabular-nums">
                  <div>
                    <div className="text-[8px] text-slate-500">KM</div>
                    <div>{(map.lengthMeters / 1000).toFixed(1)}</div>
                  </div>
                  <div>
                    <div className="text-[8px] text-slate-500">GRIP</div>
                    <div>{Math.round(map.gripMultiplier * 100)}%</div>
                  </div>
                  <div>
                    <div className="text-[8px] text-slate-500">{isFreeRoam ? 'MODE' : 'LAPS'}</div>
                    <div>{isFreeRoam ? 'Open' : map.laps}</div>
                  </div>
                </div>

                {!isFreeRoam && (
                  <div className="mt-1.5 flex items-center justify-between text-[10px]">
                    <span className="text-slate-400">1st Prize</span>
                    <span className="font-mono font-bold tabular-nums text-amber-400">{formatCredits(map.rewards[0])}</span>
                  </div>
                )}
                {!isFreeRoam && best !== undefined && (
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-slate-500">Best</span>
                    <span className="font-mono tabular-nums text-slate-300">{formatTime(best)}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => onLaunch(map, isFreeRoam)}
                className="mt-3 h-9 sm:h-10 w-full bg-[#E53935] font-display text-xs font-bold tracking-[0.12em] text-white cursor-pointer"
              >
                {isFreeRoam ? 'FREE ROAM' : 'RACE'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
