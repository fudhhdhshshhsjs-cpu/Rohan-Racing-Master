import { useEffect, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { VehicleCategory } from '../game/types';

interface TouchState {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
}

interface MobileControlsProps {
  category: VehicleCategory;
  nitro?: number;
  nitroActive?: boolean;
  nitroArmed?: boolean;
  onInputChange: (next: TouchState) => void;
  onNitroToggle: () => void;
  onCameraSwitch: () => void;
  onReset: () => void;
}

type HoldActionKey = 'left' | 'right' | 'gas' | 'brake' | 'reverse' | 'handbrake';

/**
 * Multi-touch Android/mobile landscape driving controller built with decoupled Pointer Events.
 * - Tracks independent pointer IDs for continuous controls (steering + gas/brake/drift/reverse)
 *   without setPointerCapture conflicts that can cancel sibling fingers on Android WebView.
 * - Nitro is strictly toggle-based (1st tap ON, 2nd tap OFF) on its own edge-triggered pointer
 *   path so a 3rd finger tapping Nitro never interrupts steering or throttle/brake holds.
 * - Supports thumb-sliding smoothly between Left and Right steering buttons.
 */
export function MobileControls({
  category,
  nitro = 0,
  nitroActive = false,
  nitroArmed = false,
  onInputChange,
  onNitroToggle,
  onCameraSwitch,
  onReset,
}: MobileControlsProps) {
  const activePointersRef = useRef<Map<number, HoldActionKey>>(new Map());
  const steerZoneRef = useRef<HTMLDivElement | null>(null);
  const onInputChangeRef = useRef(onInputChange);
  onInputChangeRef.current = onInputChange;
  const onNitroToggleRef = useRef(onNitroToggle);
  onNitroToggleRef.current = onNitroToggle;
  const lastPressedRef = useRef<Record<HoldActionKey, boolean>>({
    left: false,
    right: false,
    gas: false,
    brake: false,
    reverse: false,
    handbrake: false,
  });

  const [pressed, setPressed] = useState<Record<HoldActionKey, boolean>>({
    left: false,
    right: false,
    gas: false,
    brake: false,
    reverse: false,
    handbrake: false,
  });

  const emitFromMap = () => {
    let left = false;
    let right = false;
    let gas = false;
    let brake = false;
    let reverse = false;
    let handbrake = false;

    activePointersRef.current.forEach((act) => {
      if (act === 'left') left = true;
      else if (act === 'right') right = true;
      else if (act === 'gas') gas = true;
      else if (act === 'brake') brake = true;
      else if (act === 'reverse') reverse = true;
      else if (act === 'handbrake') handbrake = true;
    });

    const prev = lastPressedRef.current;
    if (
      prev.left !== left ||
      prev.right !== right ||
      prev.gas !== gas ||
      prev.brake !== brake ||
      prev.reverse !== reverse ||
      prev.handbrake !== handbrake
    ) {
      const next = { left, right, gas, brake, reverse, handbrake };
      lastPressedRef.current = next;
      setPressed(next);
    }

    onInputChangeRef.current({
      steer: (left ? 1 : 0) - (right ? 1 : 0),
      throttle: gas ? 1 : 0,
      brake: brake || reverse ? 1 : 0,
      handbrake,
    });
  };

  useEffect(() => {
    const clearAll = () => {
      if (activePointersRef.current.size > 0) {
        activePointersRef.current.clear();
        emitFromMap();
      }
    };
    const handleGlobalUp = (e: PointerEvent) => {
      if (activePointersRef.current.delete(e.pointerId)) {
        emitFromMap();
      }
    };
    const handleGlobalMove = (e: PointerEvent) => {
      const curAction = activePointersRef.current.get(e.pointerId);
      if (curAction !== 'left' && curAction !== 'right') return;
      const zone = steerZoneRef.current;
      if (!zone) return;
      const rect = zone.getBoundingClientRect();
      // Only switch steering direction smoothly while thumb slides near steering pad
      if (e.clientY < rect.top - 48 || e.clientY > rect.bottom + 48) return;
      if (e.clientX < rect.left - 36 || e.clientX > rect.right + 48) return;
      const midX = rect.left + rect.width * 0.5;
      const nextAction: HoldActionKey = e.clientX < midX ? 'left' : 'right';
      if (nextAction !== curAction) {
        activePointersRef.current.set(e.pointerId, nextAction);
        emitFromMap();
      }
    };

    window.addEventListener('pointerup', handleGlobalUp);
    window.addEventListener('pointercancel', handleGlobalUp);
    window.addEventListener('pointermove', handleGlobalMove, { passive: true });
    window.addEventListener('blur', clearAll);
    document.addEventListener('visibilitychange', clearAll);
    return () => {
      window.removeEventListener('pointerup', handleGlobalUp);
      window.removeEventListener('pointercancel', handleGlobalUp);
      window.removeEventListener('pointermove', handleGlobalMove);
      window.removeEventListener('blur', clearAll);
      document.removeEventListener('visibilitychange', clearAll);
      activePointersRef.current.clear();
    };
  }, []);

  const releasePointer = (pointerId: number) => {
    if (activePointersRef.current.delete(pointerId)) {
      emitFromMap();
    }
  };

  const bindHoldBtn = (action: HoldActionKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      activePointersRef.current.set(e.pointerId, action);
      emitFromMap();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      releasePointer(e.pointerId);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      releasePointer(e.pointerId);
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const isBike = category === 'motorcycle';
  const nitroOn = nitroArmed || nitroActive;
  const nitroPct = Math.max(0, Math.min(100, nitro));

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 rr-safe-pad select-none"
      style={{ touchAction: 'none', WebkitUserSelect: 'none' }}
    >
      {/* Top-center Utility Strip: Camera & Reset */}
      <div
        className="pointer-events-auto fixed left-1/2 -translate-x-1/2 flex items-center gap-2"
        style={{ top: 'max(10px, env(safe-area-inset-top))', touchAction: 'none' }}
      >
        <button
          type="button"
          aria-label="Switch Camera"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onCameraSwitch();
          }}
          className="rr-touch-btn flex h-9 items-center gap-1.5 border border-white/20 bg-[#090D14]/65 px-3 font-display text-[11px] font-bold tracking-[0.12em] text-slate-100 active:bg-white/25 cursor-pointer"
        >
          <Camera className="h-3.5 w-3.5" />
          <span>CAM</span>
        </button>
        <button
          type="button"
          aria-label="Reset Vehicle"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onReset();
          }}
          className="rr-touch-btn flex h-9 items-center gap-1.5 border border-white/20 bg-[#090D14]/65 px-3 font-display text-[11px] font-bold tracking-[0.12em] text-slate-100 active:bg-white/25 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>RESET</span>
        </button>
      </div>

      {/* LEFT SIDE: Steering Buttons (supports smooth slide-to-turn between left & right) */}
      <div
        ref={steerZoneRef}
        className="pointer-events-auto fixed flex items-end gap-3"
        style={{
          bottom: 'max(14px, env(safe-area-inset-bottom))',
          left: 'max(18px, env(safe-area-inset-left))',
          touchAction: 'none',
        }}
      >
        <button
          type="button"
          aria-label="Steer Left"
          {...bindHoldBtn('left')}
          className={`rr-touch-btn flex h-16 w-16 sm:h-[72px] sm:w-[72px] items-center justify-center rounded-xl border transition-colors ${
            pressed.left
              ? 'border-white bg-white/32 text-white'
              : 'border-white/28 bg-[#0B0F17]/55 text-white/90'
          }`}
        >
          <ChevronLeft className="h-9 w-9" />
        </button>
        <button
          type="button"
          aria-label="Steer Right"
          {...bindHoldBtn('right')}
          className={`rr-touch-btn flex h-16 w-16 sm:h-[72px] sm:w-[72px] items-center justify-center rounded-xl border transition-colors ${
            pressed.right
              ? 'border-white bg-white/32 text-white'
              : 'border-white/28 bg-[#0B0F17]/55 text-white/90'
          }`}
        >
          <ChevronRight className="h-9 w-9" />
        </button>
      </div>

      {/* RIGHT SIDE: Nitro Toggle / Handbrake / Reverse / Brake / Accelerator */}
      <div
        className="pointer-events-auto fixed flex flex-col items-end gap-2.5"
        style={{
          bottom: 'max(14px, env(safe-area-inset-bottom))',
          right: 'max(18px, env(safe-area-inset-right))',
          touchAction: 'none',
        }}
      >
        {/* Upper compact row: Toggle Nitro + Handbrake + Reverse */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={nitroOn ? 'Turn Nitro Off' : 'Turn Nitro On'}
            aria-pressed={nitroOn}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onNitroToggleRef.current();
            }}
            onContextMenu={(e) => e.preventDefault()}
            className={`rr-touch-btn relative flex h-11 min-w-[78px] flex-col items-center justify-center overflow-hidden rounded-lg border px-2.5 font-display text-[11px] font-bold tracking-[0.1em] transition-colors ${
              nitroOn
                ? 'border-sky-100 bg-sky-400/90 text-[#05101c] shadow-[0_0_16px_rgba(56,189,248,0.65)]'
                : nitroPct > 0
                  ? 'border-sky-400/70 bg-[#081726]/78 text-sky-200'
                  : 'border-white/15 bg-[#0B0F17]/42 text-slate-500'
            }`}
          >
            {nitroOn && <div className="absolute top-0 left-0 h-[3px] w-full bg-white" />}
            <span>{nitroOn ? 'NITRO ON' : 'NITRO'}</span>
            <div className="absolute bottom-0 left-0 h-[3px] w-full bg-white/18">
              <div
                className={nitroOn ? 'h-full bg-[#05101c]/70' : 'h-full bg-sky-300'}
                style={{ width: `${nitroPct}%` }}
              />
            </div>
          </button>
          <button
            type="button"
            aria-label="Handbrake"
            {...bindHoldBtn('handbrake')}
            className={`rr-touch-btn flex h-11 px-3.5 items-center justify-center rounded-lg border font-display text-[11px] font-bold tracking-[0.12em] ${
              pressed.handbrake
                ? 'border-amber-300 bg-amber-500/75 text-[#090C11]'
                : 'border-white/25 bg-[#0B0F17]/55 text-amber-300'
            }`}
          >
            {isBike ? 'SLIDE' : 'DRIFT'}
          </button>
          <button
            type="button"
            aria-label="Reverse"
            {...bindHoldBtn('reverse')}
            className={`rr-touch-btn flex h-11 px-3.5 items-center justify-center rounded-lg border font-display text-[11px] font-bold tracking-[0.12em] ${
              pressed.reverse
                ? 'border-red-300 bg-red-600/75 text-white'
                : 'border-white/25 bg-[#0B0F17]/55 text-slate-200'
            }`}
          >
            REV
          </button>
        </div>

        {/* Main pedals row: Brake + Accelerator */}
        <div className="flex items-end gap-3">
          <button
            type="button"
            aria-label="Brake"
            {...bindHoldBtn('brake')}
            className={`rr-touch-btn flex h-16 w-16 sm:h-[72px] sm:w-[72px] flex-col items-center justify-center rounded-xl border font-display text-xs font-bold tracking-[0.1em] ${
              pressed.brake
                ? 'border-red-300 bg-red-600/82 text-white'
                : 'border-red-400/50 bg-[#1B0D0E]/60 text-red-200'
            }`}
          >
            <span>BRAKE</span>
          </button>
          <button
            type="button"
            aria-label="Accelerator"
            {...bindHoldBtn('gas')}
            className={`rr-touch-btn flex h-20 w-[76px] sm:h-[86px] sm:w-[82px] flex-col items-center justify-center rounded-xl border font-display text-sm font-bold tracking-[0.12em] ${
              pressed.gas
                ? 'border-emerald-300 bg-emerald-600/88 text-white'
                : 'border-emerald-400/55 bg-[#0B1B15]/62 text-emerald-200'
            }`}
          >
            <span>GAS</span>
          </button>
        </div>
      </div>
    </div>
  );
}
