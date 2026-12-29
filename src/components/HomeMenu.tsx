import { memo } from 'react';
import { VehicleSpecs } from '../game/types';
import { formatCredits } from '../game/vehicles';

interface HomeMenuProps {
  credits: number;
  selectedVehicle: VehicleSpecs;
  onStart: () => void;
  onFreeRoam: () => void;
  onGarage: () => void;
  onSettings: () => void;
  onExit: () => void;
}

const LEFT_SCRIM_STYLE = {
  background: 'linear-gradient(90deg, rgba(9,12,17,0.86) 0%, rgba(9,12,17,0.48) 58%, rgba(9,12,17,0) 100%)',
} as const;

export const HomeMenu = memo(function HomeMenu({
  credits,
  selectedVehicle,
  onStart,
  onFreeRoam,
  onGarage,
  onSettings,
  onExit,
}: HomeMenuProps) {
  const menuItems = [
    { label: 'START', primary: true, action: onStart },
    { label: 'FREE ROAM', primary: false, action: onFreeRoam },
    { label: 'GARAGE', primary: false, action: onGarage },
    { label: 'SETTINGS', primary: false, action: onSettings },
    { label: 'EXIT GAME', primary: false, action: onExit },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between rr-safe-pad sm:p-8">
      <div
        className="pointer-events-none absolute inset-y-0 left-0 w-full max-w-[460px]"
        style={LEFT_SCRIM_STYLE}
      />

      {/* Top row: Brand Lockup & Wallet */}
      <div className="relative z-10 flex items-start justify-between gap-4">
        <svg
          viewBox="0 0 290 62"
          fill="none"
          aria-label="ROHAN RACING"
          className="block h-10 sm:h-14 w-auto"
        >
          <path d="M0 44L14 14H28L14 44H0Z" fill="#E53935" />
          <path d="M18 44L32 14H39L25 44H18Z" fill="#F1F5F9" />
          <text x="48" y="34" fill="#F8FAFC" fontFamily="Chakra Petch, sans-serif" fontWeight="700" fontSize="30" letterSpacing="2.5">
            ROHAN
          </text>
          <text x="49" y="55" fill="#E53935" fontFamily="Chakra Petch, sans-serif" fontWeight="600" fontSize="18" letterSpacing="8">
            RACING
          </text>
        </svg>

        <div className="pointer-events-auto border border-white/15 bg-[#0B0F16]/85 px-3.5 py-1.5 sm:px-5 sm:py-2 text-right">
          <div className="text-[9px] sm:text-[10px] font-medium tracking-[0.14em] text-slate-400">
            RACING CREDITS
          </div>
          <div className="font-mono text-base sm:text-xl font-bold tabular-nums text-amber-400">
            {formatCredits(credits)}
          </div>
        </div>
      </div>

      {/* Main 5-item Menu Column (fits comfortably inside 360px phone landscape height!) */}
      <nav className="pointer-events-auto relative z-10 my-auto flex w-[220px] sm:w-[268px] flex-col gap-1.5 sm:gap-2.5">
        {menuItems.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.action}
            className={
              item.primary
                ? 'group flex h-10 sm:h-12 items-center justify-between border border-red-500/80 bg-[#E53935] px-4 sm:px-6 font-display text-sm sm:text-base font-bold tracking-[0.14em] text-white active:bg-[#dc2626] cursor-pointer'
                : 'group flex h-9 sm:h-11 items-center justify-between border border-white/15 bg-[#0C1018]/86 px-4 sm:px-6 font-display text-xs sm:text-sm font-semibold tracking-[0.14em] text-slate-100 active:bg-white/20 cursor-pointer'
            }
          >
            <span className="whitespace-nowrap">{item.label}</span>
            <span className={item.primary ? 'text-white/90' : 'text-slate-400'}>&rsaquo;</span>
          </button>
        ))}
      </nav>

      {/* Bottom row: Touch hint & Selected vehicle */}
      <div className="relative z-10 flex items-end justify-between gap-3">
        <div className="text-[10px] sm:text-xs text-slate-300/90">
          Touch Controls &middot; Landscape Mode
        </div>
        <div className="border border-white/15 bg-[#0B0F16]/85 px-3 py-1.5 sm:px-4 sm:py-2.5 text-right">
          <div className="text-[9px] sm:text-[10px] font-medium tracking-[0.14em] text-slate-400">
            {selectedVehicle.category === 'car' ? 'CAR' : 'MOTORCYCLE'}
          </div>
          <div className="font-display text-sm sm:text-base font-bold tracking-wide text-white">
            {selectedVehicle.name}
          </div>
          <div className="font-mono text-[10px] sm:text-xs tabular-nums text-slate-300">
            {selectedVehicle.horsepower} HP &middot; {selectedVehicle.topSpeedKmh} KM/H
          </div>
        </div>
      </div>
    </div>
  );
});
