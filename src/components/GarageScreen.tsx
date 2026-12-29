import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Lock, Pause, Play, RotateCcw } from 'lucide-react';
import { VehicleCategory, VehicleCustomization, VehicleSpecs } from '../game/types';
import { CARS, formatCredits, MOTORCYCLES, PAINT_SWATCHES } from '../game/vehicles';
import {
  applyUpgradesToSpec,
  BUMPER_OPTIONS,
  createDefaultCustomization,
  DASHBOARD_OPTIONS,
  DECAL_OPTIONS,
  DOOR_OPTIONS,
  EXHAUST_OPTIONS,
  FENDER_OPTIONS,
  getUpgradeCost,
  GRILLE_OPTIONS,
  HEADLIGHT_OPTIONS,
  HOOD_OPTIONS,
  INTERIOR_COLOR_SWATCHES,
  MIRROR_OPTIONS,
  PAINT_FINISH_OPTIONS,
  RIM_COLOR_SWATCHES,
  RIM_STYLE_OPTIONS,
  ROOF_OPTIONS,
  SPOILER_OPTIONS,
  STEERING_WHEEL_OPTIONS,
  TAILLIGHT_OPTIONS,
  TINT_OPTIONS,
  TIRE_STYLE_OPTIONS,
  TYRE_OPTIONS,
  UPGRADE_META,
  UpgradeKey,
} from '../game/customization';

type RightTab = 'specs' | 'style' | 'upgrades';
type StyleSubTab = 'body' | 'wheels' | 'visual' | 'interior' | 'open';

interface GarageScreenProps {
  credits: number;
  ownedIds: string[];
  selectedId: string;
  previewId: string;
  paintOverrides: Record<string, string>;
  customizations: Record<string, VehicleCustomization>;
  onPreview: (id: string) => void;
  onSelectOwned: (id: string) => void;
  onPurchase: (id: string) => { ok: boolean; reason?: string };
  onPaintChange: (id: string, hex: string) => void;
  onCustomizationChange: (id: string, next: VehicleCustomization) => void;
  onResetCustomization: (id: string) => void;
  onPurchaseUpgrade: (id: string, key: UpgradeKey) => { ok: boolean; reason?: string };
  onResetView: () => void;
  onAutoRotateChange: (enabled: boolean) => void;
  onSetShowroomOpenState?: (open: { doors?: boolean; hood?: boolean; trunk?: boolean }) => void;
  onInsetsChange: (left: number, right: number, top: number, bottom: number) => void;
  onBack: () => void;
}

export function GarageScreen({
  credits,
  ownedIds,
  selectedId,
  previewId,
  paintOverrides,
  customizations,
  onPreview,
  onSelectOwned,
  onPurchase,
  onPaintChange,
  onCustomizationChange,
  onResetCustomization,
  onPurchaseUpgrade,
  onResetView,
  onAutoRotateChange,
  onSetShowroomOpenState,
  onInsetsChange,
  onBack,
}: GarageScreenProps) {
  const initialCat: VehicleCategory = MOTORCYCLES.some((m) => m.id === previewId) ? 'motorcycle' : 'car';
  const [category, setCategory] = useState<VehicleCategory>(initialCat);
  const [rightTab, setRightTab] = useState<RightTab>('specs');
  const [styleSubTab, setStyleSubTab] = useState<StyleSubTab>('body');
  const [openPanels, setOpenPanels] = useState({ doors: false, hood: false, trunk: false });
  const [autoSpin, setAutoSpin] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    setOpenPanels({ doors: false, hood: false, trunk: false });
    onSetShowroomOpenState?.({ doors: false, hood: false, trunk: false });
  }, [previewId, onSetShowroomOpenState]);

  useEffect(() => {
    return () => {
      onSetShowroomOpenState?.({ doors: false, hood: false, trunk: false });
    };
  }, [onSetShowroomOpenState]);

  const toggleOpenPanel = (part: 'doors' | 'hood' | 'trunk') => {
    setOpenPanels((prev) => {
      const next = { ...prev, [part]: !prev[part] };
      onSetShowroomOpenState?.(next);
      return next;
    });
  };

  const closeAllPanels = () => {
    const next = { doors: false, hood: false, trunk: false };
    setOpenPanels(next);
    onSetShowroomOpenState?.(next);
  };

  const topBarRef = useRef<HTMLDivElement | null>(null);
  const leftPanelRef = useRef<HTMLElement | null>(null);
  const rightPanelRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const updateInsets = () => {
      const left = leftPanelRef.current ? leftPanelRef.current.getBoundingClientRect().right : 0;
      const right = rightPanelRef.current ? window.innerWidth - rightPanelRef.current.getBoundingClientRect().left : 0;
      const top = topBarRef.current ? topBarRef.current.getBoundingClientRect().bottom : 0;
      onInsetsChange(left, right, top, 36);
    };
    updateInsets();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateInsets) : null;
    if (ro) {
      if (topBarRef.current) ro.observe(topBarRef.current);
      if (leftPanelRef.current) ro.observe(leftPanelRef.current);
      if (rightPanelRef.current) ro.observe(rightPanelRef.current);
    }
    window.addEventListener('resize', updateInsets);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateInsets);
    };
  }, [onInsetsChange]);

  const list = category === 'car' ? CARS : MOTORCYCLES;
  const baseSpec: VehicleSpecs =
    [...CARS, ...MOTORCYCLES].find((v) => v.id === previewId) || list[0];
  const isOwned = ownedIds.includes(baseSpec.id);
  const isSelected = selectedId === baseSpec.id;
  const canAfford = credits >= baseSpec.price;
  const currentCustom: VehicleCustomization =
    customizations[baseSpec.id] || createDefaultCustomization(paintOverrides[baseSpec.id] || '');
  const activeSpec: VehicleSpecs = applyUpgradesToSpec(baseSpec, currentCustom);
  const currentPaint = currentCustom.paintHex || paintOverrides[baseSpec.id] || '';
  const activeSwatchName = PAINT_SWATCHES.find((s) => s.hex === currentPaint)?.name || 'Factory';
  const updateCustom = <K extends keyof VehicleCustomization>(key: K, value: VehicleCustomization[K]) => {
    onCustomizationChange(baseSpec.id, { ...currentCustom, [key]: value });
  };

  const handleCategorySwitch = (cat: VehicleCategory) => {
    setCategory(cat);
    setFeedback(null);
    const first = cat === 'car' ? CARS[0] : MOTORCYCLES[0];
    if (activeSpec.category !== cat) {
      onPreview(first.id);
    }
  };

  const handleBuy = () => {
    const res = onPurchase(activeSpec.id);
    if (res.ok) {
      setFeedback({ text: `Purchased ${activeSpec.name}.`, ok: true });
    } else {
      setFeedback({ text: res.reason || 'Purchase failed.', ok: false });
    }
  };

  const handleSelect = () => {
    onSelectOwned(activeSpec.id);
    setFeedback({ text: `${activeSpec.name} selected.`, ok: true });
  };

  const handleToggleSpin = () => {
    const next = !autoSpin;
    setAutoSpin(next);
    onAutoRotateChange(next);
  };

  const maxSpeedRef = activeSpec.category === 'car' ? 420 : 320;
  // Convert 0-100 km/h time to normalized acceleration bar (2.2s = 100%, 17s = 15%)
  const accelRatio = Math.max(0.12, Math.min(1, 1 - (activeSpec.accelZeroToHundred - 2.2) / 15.5));
  const ownershipLabel = isSelected ? 'Equipped' : isOwned ? 'Owned' : 'Locked';
  const ownershipColor = isSelected
    ? 'text-emerald-400 border-emerald-500/40 bg-emerald-950/60'
    : isOwned
      ? 'text-sky-300 border-sky-400/35 bg-sky-950/50'
      : 'text-amber-300 border-amber-500/35 bg-amber-950/50';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between rr-safe-pad sm:p-3.5">
      {/* Compact Top Bar */}
      <div
        ref={topBarRef}
        className="pointer-events-auto flex items-center justify-between border border-white/15 bg-[#0B0F16]/86 px-3 py-1.5 sm:px-5 sm:py-2"
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-8 items-center gap-1.5 border border-white/15 bg-[#151C28] px-3 text-xs font-medium text-white hover:bg-[#1e2736] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display text-sm sm:text-lg font-bold tracking-[0.1em] text-white">GARAGE</h1>
            <p className="hidden sm:block text-[10px] text-slate-400">
              Drag to rotate &middot; Pinch/scroll to zoom &middot; {ownedIds.length}/30 Owned
            </p>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[9px] font-medium tracking-[0.14em] text-slate-400">WALLET</div>
          <div className="font-mono text-sm sm:text-base font-bold tabular-nums text-amber-400">
            {formatCredits(credits)}
          </div>
        </div>
      </div>

      {/* Main Split keeping central 3D showroom preview completely clear and interactive */}
      <div className="relative mt-2 sm:mt-2.5 flex min-h-0 flex-1 items-stretch justify-between gap-2 sm:gap-3">
        {/* Left Vehicle List */}
        <aside
          ref={leftPanelRef}
          className="pointer-events-auto flex w-[168px] sm:w-60 shrink-0 flex-col border border-white/15 bg-[#0B0F16]/88"
        >
          <div className="grid grid-cols-2 border-b border-white/12">
            <button
              type="button"
              onClick={() => handleCategorySwitch('car')}
              className={`h-8 sm:h-9 font-display text-[10px] sm:text-[11px] font-bold tracking-[0.1em] cursor-pointer ${
                category === 'car' ? 'bg-[#E53935] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              CARS ({CARS.length})
            </button>
            <button
              type="button"
              onClick={() => handleCategorySwitch('motorcycle')}
              className={`h-8 sm:h-9 font-display text-[10px] sm:text-[11px] font-bold tracking-[0.1em] cursor-pointer ${
                category === 'motorcycle' ? 'bg-[#E53935] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              BIKES ({MOTORCYCLES.length})
            </button>
          </div>

          <div className="rr-scroll flex-1 overflow-y-auto">
            {list.map((v) => {
              const owned = ownedIds.includes(v.id);
              const active = v.id === activeSpec.id;
              const equipped = v.id === selectedId;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    onPreview(v.id);
                    setFeedback(null);
                  }}
                  className={`flex w-full flex-col border-b border-white/8 px-2.5 py-2 text-left cursor-pointer ${
                    active ? 'bg-white/16 border-l-2 border-l-[#E53935]' : 'hover:bg-white/6'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-display text-[11px] sm:text-xs font-semibold text-white">
                      {v.brand} {v.model}
                    </span>
                    {equipped ? (
                      <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                    ) : !owned ? (
                      <Lock className="h-2.5 w-2.5 shrink-0 text-slate-500" />
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[9px] sm:text-[10px] font-mono tabular-nums">
                    <span className="text-slate-400">{v.topSpeedKmh} km/h</span>
                    <span className={owned ? 'text-emerald-400' : credits >= v.price ? 'text-amber-400' : 'text-slate-500'}>
                      {owned ? (equipped ? 'Active' : 'Owned') : formatCredits(v.price)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Open Interactive 3D Preview Overlay Controls */}
        <div className="pointer-events-none flex flex-1 flex-col items-center justify-between py-1">
          <div className="px-2.5 py-1 border border-white/15 bg-[#0B0F16]/68 text-center">
            <div className="font-mono text-[9px] tracking-[0.16em] text-slate-300 uppercase">
              {activeSpec.category === 'car' ? 'Car' : 'Motorcycle'} &middot; {activeSpec.yearLabel}
            </div>
            <div className="font-display text-xs sm:text-sm font-bold text-white leading-tight">
              {activeSpec.brand} {activeSpec.model}
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleSpin}
              className={`flex h-7 items-center gap-1 border px-2.5 font-mono text-[10px] font-semibold tracking-wider cursor-pointer ${
                autoSpin
                  ? 'border-[#E53935] bg-[#E53935]/85 text-white'
                  : 'border-white/20 bg-[#0B0F16]/75 text-slate-200 hover:bg-white/15'
              }`}
            >
              {autoSpin ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>{autoSpin ? 'PAUSE' : 'SPIN'}</span>
            </button>
            <button
              type="button"
              onClick={onResetView}
              className="flex h-7 items-center gap-1 border border-white/20 bg-[#0B0F16]/75 px-2.5 font-mono text-[10px] font-semibold tracking-wider text-slate-200 hover:bg-white/15 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>RESET VIEW</span>
            </button>
          </div>
        </div>

        {/* Right Specs & Purchase Panel */}
        <aside
          ref={rightPanelRef}
          className="pointer-events-auto rr-scroll flex w-[192px] sm:w-68 shrink-0 flex-col justify-between overflow-y-auto border border-white/15 bg-[#0B0F16]/88 p-2.5 sm:p-3.5"
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-slate-400">
                {activeSpec.brand}
              </span>
              <span className={`border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${ownershipColor}`}>
                {ownershipLabel}
              </span>
            </div>

            <h2 className="mt-0.5 font-display text-sm sm:text-lg font-bold leading-tight text-white">
              {activeSpec.model}
            </h2>
            <div className="mt-0.5 font-mono text-[9px] text-slate-400">
              {activeSpec.category === 'car' ? 'Car' : 'Motorcycle'} &middot; {activeSpec.drivetrain} &middot; {activeSpec.horsepower} HP
            </div>

            <div className="mt-2 grid grid-cols-3 border border-white/12 text-[9px] font-display font-bold tracking-[0.08em]">
              {(['specs', 'style', 'upgrades'] as RightTab[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setRightTab(tab);
                    setFeedback(null);
                  }}
                  className={`py-1 uppercase cursor-pointer ${
                    rightTab === tab ? 'bg-[#E53935] text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab === 'specs' ? 'Paint' : tab === 'style' ? 'Style' : 'Tune'}
                </button>
              ))}
            </div>

            {rightTab === 'specs' && (
              <>
                <div className="mt-2 grid grid-cols-3 gap-1 border-b border-white/10 pb-1.5 font-mono tabular-nums text-[10px]">
                  <div>
                    <div className="text-[8px] text-slate-500">TOP SPD</div>
                    <div className="font-bold text-white">{activeSpec.topSpeedKmh}</div>
                  </div>
                  <div>
                    <div className="text-[8px] text-slate-500">0–100</div>
                    <div className="font-bold text-white">{activeSpec.accelZeroToHundred.toFixed(1)}s</div>
                  </div>
                  <div>
                    <div className="text-[8px] text-slate-500">PRICE</div>
                    <div className="font-bold text-amber-400 truncate">
                      {baseSpec.price === 0 ? 'Starter' : `${Math.round(baseSpec.price / 1000)}k`}
                    </div>
                  </div>
                </div>

                <div className="mt-2 space-y-1.5 text-[9px] sm:text-[10px]">
                  <SpecBar label="Max Speed" value={activeSpec.topSpeedKmh / maxSpeedRef} display={`${activeSpec.topSpeedKmh} km/h`} />
                  <SpecBar label="Acceleration" value={accelRatio} display={`${activeSpec.accelZeroToHundred.toFixed(1)}s`} />
                  <SpecBar label="Handling" value={activeSpec.handlingRating / 10} display={`${activeSpec.handlingRating.toFixed(1)}/10`} />
                  <SpecBar label="Braking" value={activeSpec.brakingRating / 10} display={`${activeSpec.brakingRating.toFixed(1)}/10`} />
                </div>

                <div className="mt-2.5">
                  <div className="mb-1 flex items-center justify-between text-[9px] tracking-[0.12em]">
                    <span className="font-medium text-slate-400">PAINT</span>
                    <span className="font-mono text-slate-200">{activeSwatchName}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PAINT_SWATCHES.map((sw) => {
                      const isActiveSwatch = currentPaint === sw.hex;
                      const bg = sw.hex || baseSpec.defaultColor;
                      return (
                        <button
                          key={sw.name}
                          type="button"
                          title={sw.name}
                          onClick={() => {
                            onPaintChange(baseSpec.id, sw.hex);
                            updateCustom('paintHex', sw.hex);
                          }}
                          className={`h-5 w-5 border cursor-pointer ${
                            isActiveSwatch ? 'border-white scale-110 ring-1 ring-white/60' : 'border-white/25'
                          }`}
                          style={{ backgroundColor: bg }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="mt-2">
                  <div className="mb-1 text-[9px] tracking-[0.12em] text-slate-400">FINISH</div>
                  <div className="grid grid-cols-3 gap-1">
                    {PAINT_FINISH_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateCustom('paintFinish', opt.id)}
                        className={`py-1 font-mono text-[9px] font-semibold cursor-pointer ${
                          currentCustom.paintFinish === opt.id
                            ? 'bg-white text-[#0B0F16]'
                            : 'border border-white/15 bg-white/5 text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {rightTab === 'style' && (() => {
              const isCar = baseSpec.category === 'car';
              const subTabs: Array<{ id: StyleSubTab; label: string }> = isCar
                ? [
                    { id: 'body', label: 'Body' },
                    { id: 'wheels', label: 'Whls' },
                    { id: 'visual', label: 'Look' },
                    { id: 'interior', label: 'Cab' },
                    { id: 'open', label: 'Open' },
                  ]
                : [
                    { id: 'wheels', label: 'Wheels' },
                    { id: 'visual', label: 'Visual' },
                  ];
              const activeSub: StyleSubTab = subTabs.some((t) => t.id === styleSubTab)
                ? styleSubTab
                : subTabs[0].id;
              const rimSizePct = Math.round((currentCustom.rimSize ?? 1.0) * 100);
              const rideCm = Math.round((currentCustom.rideHeight ?? 0) * 100);

              return (
                <div className="mt-2 space-y-2.5 text-[9px]">
                  <div className={`grid ${isCar ? 'grid-cols-5' : 'grid-cols-2'} border border-white/12 text-[8px] font-display font-bold tracking-[0.06em]`}>
                    {subTabs.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setStyleSubTab(t.id)}
                        className={`py-1 uppercase cursor-pointer ${
                          activeSub === t.id ? 'bg-white text-[#0B0F16]' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {activeSub === 'body' && isCar && (
                    <div className="space-y-2">
                      <OptionGroup
                        label="FRONT BUMPER"
                        options={BUMPER_OPTIONS}
                        value={currentCustom.frontBumper ?? 'stock'}
                        onSelect={(v) => updateCustom('frontBumper', v)}
                        cols={2}
                      />
                      <OptionGroup
                        label="REAR BUMPER"
                        options={BUMPER_OPTIONS}
                        value={currentCustom.rearBumper ?? 'stock'}
                        onSelect={(v) => updateCustom('rearBumper', v)}
                        cols={2}
                      />
                      <OptionGroup
                        label="HOOD"
                        options={HOOD_OPTIONS}
                        value={currentCustom.hoodStyle ?? 'stock'}
                        onSelect={(v) => updateCustom('hoodStyle', v)}
                        cols={2}
                      />
                      <OptionGroup
                        label="SPOILER"
                        options={SPOILER_OPTIONS}
                        value={currentCustom.spoilerStyle}
                        onSelect={(v) => updateCustom('spoilerStyle', v)}
                        cols={2}
                      />
                      <OptionGroup
                        label="ROOF"
                        options={ROOF_OPTIONS}
                        value={currentCustom.roofAccessory ?? 'none'}
                        onSelect={(v) => updateCustom('roofAccessory', v)}
                        cols={2}
                      />
                      <OptionGroup
                        label="FENDERS"
                        options={FENDER_OPTIONS}
                        value={currentCustom.fenderStyle ?? 'stock'}
                        onSelect={(v) => updateCustom('fenderStyle', v)}
                        cols={3}
                      />
                      <OptionGroup
                        label="DOOR TRIM"
                        options={DOOR_OPTIONS}
                        value={currentCustom.doorStyle ?? 'stock'}
                        onSelect={(v) => updateCustom('doorStyle', v)}
                        cols={3}
                      />
                      <OptionGroup
                        label="MIRRORS"
                        options={MIRROR_OPTIONS}
                        value={currentCustom.mirrorStyle ?? 'stock'}
                        onSelect={(v) => updateCustom('mirrorStyle', v)}
                        cols={3}
                      />
                      <OptionGroup
                        label="GRILLE"
                        options={GRILLE_OPTIONS}
                        value={currentCustom.grilleStyle ?? 'stock'}
                        onSelect={(v) => updateCustom('grilleStyle', v)}
                        cols={3}
                      />
                      <OptionGroup
                        label="HEADLIGHTS"
                        options={HEADLIGHT_OPTIONS}
                        value={currentCustom.headlightStyle ?? 'stock'}
                        onSelect={(v) => updateCustom('headlightStyle', v)}
                        cols={2}
                      />
                      <OptionGroup
                        label="TAILLIGHTS"
                        options={TAILLIGHT_OPTIONS}
                        value={currentCustom.taillightStyle ?? 'stock'}
                        onSelect={(v) => updateCustom('taillightStyle', v)}
                        cols={3}
                      />
                      <OptionGroup
                        label="EXHAUST"
                        options={EXHAUST_OPTIONS}
                        value={currentCustom.exhaustStyle ?? 'stock'}
                        onSelect={(v) => updateCustom('exhaustStyle', v)}
                        cols={2}
                      />
                    </div>
                  )}

                  {activeSub === 'wheels' && (
                    <div className="space-y-2">
                      {isCar && (
                        <>
                          <OptionGroup
                            label="RIM DESIGN"
                            options={RIM_STYLE_OPTIONS}
                            value={currentCustom.rimStyle ?? 'stock'}
                            onSelect={(v) => updateCustom('rimStyle', v)}
                            cols={3}
                          />
                          <div>
                            <div className="mb-1 flex items-center justify-between tracking-[0.12em]">
                              <span className="text-slate-400">RIM SIZE</span>
                              <span className="font-mono text-slate-200 tabular-nums">{rimSizePct}%</span>
                            </div>
                            <input
                              type="range"
                              min={92}
                              max={112}
                              step={1}
                              value={rimSizePct}
                              onChange={(e) => updateCustom('rimSize', Number(e.target.value) / 100)}
                              className="w-full accent-[#E53935] cursor-pointer"
                            />
                          </div>
                        </>
                      )}
                      <div>
                        <div className="mb-1 tracking-[0.12em] text-slate-400">RIM COLOR</div>
                        <div className="flex flex-wrap gap-1.5">
                          {RIM_COLOR_SWATCHES.map((sw) => (
                            <button
                              key={sw.name}
                              type="button"
                              title={sw.name}
                              onClick={() => updateCustom('rimColor', sw.hex)}
                              className={`h-5 w-5 border cursor-pointer ${
                                currentCustom.rimColor === sw.hex ? 'border-white scale-110 ring-1 ring-white/60' : 'border-white/25'
                              }`}
                              style={{ backgroundColor: sw.hex || '#9CA3AF' }}
                            />
                          ))}
                        </div>
                      </div>
                      <OptionGroup
                        label="TIRE STYLE"
                        options={TIRE_STYLE_OPTIONS}
                        value={currentCustom.tireStyle ?? 'street'}
                        onSelect={(v) => updateCustom('tireStyle', v)}
                        cols={2}
                      />
                      <OptionGroup
                        label="TYRE COMPOUND"
                        options={TYRE_OPTIONS}
                        value={currentCustom.tyreCompound}
                        onSelect={(v) => updateCustom('tyreCompound', v)}
                        cols={3}
                      />
                    </div>
                  )}

                  {activeSub === 'visual' && (
                    <div className="space-y-2">
                      <div>
                        <div className="mb-1 flex items-center justify-between tracking-[0.12em]">
                          <span className="text-slate-400">PAINT</span>
                          <span className="font-mono text-slate-200">{activeSwatchName}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {PAINT_SWATCHES.map((sw) => {
                            const isActiveSwatch = currentPaint === sw.hex;
                            const bg = sw.hex || baseSpec.defaultColor;
                            return (
                              <button
                                key={sw.name}
                                type="button"
                                title={sw.name}
                                onClick={() => {
                                  onPaintChange(baseSpec.id, sw.hex);
                                  updateCustom('paintHex', sw.hex);
                                }}
                                className={`h-5 w-5 border cursor-pointer ${
                                  isActiveSwatch ? 'border-white scale-110 ring-1 ring-white/60' : 'border-white/25'
                                }`}
                                style={{ backgroundColor: bg }}
                              />
                            );
                          })}
                        </div>
                      </div>
                      <OptionGroup
                        label="FINISH"
                        options={PAINT_FINISH_OPTIONS}
                        value={currentCustom.paintFinish}
                        onSelect={(v) => updateCustom('paintFinish', v)}
                        cols={3}
                      />
                      <OptionGroup
                        label="WINDOW TINT"
                        options={TINT_OPTIONS}
                        value={currentCustom.windowTint}
                        onSelect={(v) => updateCustom('windowTint', v)}
                        cols={3}
                      />
                      <OptionGroup
                        label="DECALS & LIVERY"
                        options={DECAL_OPTIONS}
                        value={currentCustom.decal}
                        onSelect={(v) => updateCustom('decal', v)}
                        cols={2}
                      />
                      {isCar && (
                        <div>
                          <div className="mb-1 tracking-[0.12em] text-slate-400">LICENSE PLATE</div>
                          <input
                            type="text"
                            maxLength={10}
                            value={currentCustom.plateText ?? 'RRM 01'}
                            onChange={(e) =>
                              updateCustom(
                                'plateText',
                                e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 10)
                              )
                            }
                            placeholder="RRM 01"
                            className="w-full border border-white/20 bg-[#0E131D] px-2 py-1 font-mono text-[10px] font-bold tracking-[0.12em] text-white uppercase focus:border-[#E53935] focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {activeSub === 'interior' && isCar && (
                    <div className="space-y-2">
                      <div>
                        <div className="mb-1 tracking-[0.12em] text-slate-400">INTERIOR COLOR</div>
                        <div className="flex flex-wrap gap-1.5">
                          {INTERIOR_COLOR_SWATCHES.map((sw) => (
                            <button
                              key={sw.name}
                              type="button"
                              title={sw.name}
                              onClick={() => updateCustom('interiorColor', sw.hex)}
                              className={`h-5 w-5 border cursor-pointer ${
                                (currentCustom.interiorColor || '#1f242d').toLowerCase() === sw.hex.toLowerCase()
                                  ? 'border-white scale-110 ring-1 ring-white/60'
                                  : 'border-white/25'
                              }`}
                              style={{ backgroundColor: sw.hex }}
                            />
                          ))}
                        </div>
                      </div>
                      <OptionGroup
                        label="STEERING WHEEL"
                        options={STEERING_WHEEL_OPTIONS}
                        value={currentCustom.steeringWheelStyle ?? 'stock'}
                        onSelect={(v) => updateCustom('steeringWheelStyle', v)}
                        cols={2}
                      />
                      <OptionGroup
                        label="DASHBOARD"
                        options={DASHBOARD_OPTIONS}
                        value={currentCustom.dashboardStyle ?? 'standard'}
                        onSelect={(v) => updateCustom('dashboardStyle', v)}
                        cols={2}
                      />
                      <div>
                        <div className="mb-1 flex items-center justify-between tracking-[0.12em]">
                          <span className="text-slate-400">RIDE HEIGHT</span>
                          <span className="font-mono text-slate-200 tabular-nums">
                            {rideCm > 0 ? `+${rideCm}` : rideCm} cm
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-5}
                          max={8}
                          step={1}
                          value={rideCm}
                          onChange={(e) => updateCustom('rideHeight', Number(e.target.value) / 100)}
                          className="w-full accent-[#E53935] cursor-pointer"
                        />
                      </div>
                    </div>
                  )}

                  {activeSub === 'open' && isCar && (
                    <div className="space-y-2">
                      <div className="text-[9px] text-slate-400 leading-snug">
                        Inspect interior, engine bay &amp; trunk live in the showroom.
                      </div>
                      <div className="grid grid-cols-1 gap-1.5">
                        {(
                          [
                            { key: 'doors', label: 'DOORS' },
                            { key: 'hood', label: 'HOOD' },
                            { key: 'trunk', label: 'TRUNK' },
                          ] as const
                        ).map((item) => {
                          const isOpen = openPanels[item.key];
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => toggleOpenPanel(item.key)}
                              className={`flex items-center justify-between border px-2.5 py-2 font-mono text-[10px] font-bold tracking-[0.1em] cursor-pointer ${
                                isOpen
                                  ? 'border-[#E53935] bg-[#E53935]/90 text-white'
                                  : 'border-white/15 bg-white/6 text-slate-200 hover:bg-white/12'
                              }`}
                            >
                              <span>{item.label}</span>
                              <span>{isOpen ? 'OPEN' : 'CLOSED'}</span>
                            </button>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        onClick={closeAllPanels}
                        className="w-full border border-white/20 bg-white/5 py-1.5 font-mono text-[9px] font-semibold text-slate-300 hover:bg-white/12 cursor-pointer"
                      >
                        CLOSE ALL
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onResetCustomization(baseSpec.id);
                      closeAllPanels();
                      setFeedback({ text: 'Visual style reset to factory.', ok: true });
                    }}
                    className="w-full border border-white/20 bg-white/5 py-1 font-mono text-[9px] text-slate-300 hover:bg-white/12 cursor-pointer"
                  >
                    RESET VISUALS
                  </button>
                </div>
              );
            })()}

            {rightTab === 'upgrades' && (
              <div className="mt-2 space-y-2 text-[9px]">
                {UPGRADE_META.map((u) => {
                  const lvl = currentCustom[u.key] || 0;
                  const maxed = lvl >= 3;
                  const cost = maxed ? 0 : getUpgradeCost(baseSpec, lvl + 1);
                  const affordable = credits >= cost;
                  return (
                    <div key={u.key} className="border border-white/12 bg-[#0E131D] p-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-200">{u.label}</span>
                        <span className="font-mono text-amber-400">LV {lvl}/3</span>
                      </div>
                      <div className="mt-1 flex gap-1">
                        {[1, 2, 3].map((pip) => (
                          <div
                            key={pip}
                            className={`h-1 flex-1 ${pip <= lvl ? 'bg-[#E53935]' : 'bg-white/15'}`}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={!isOwned || maxed || !affordable}
                        onClick={() => {
                          const res = onPurchaseUpgrade(baseSpec.id, u.key);
                          setFeedback(
                            res.ok
                              ? { text: `${u.label} upgraded to Lv ${lvl + 1}.`, ok: true }
                              : { text: res.reason || 'Upgrade failed.', ok: false }
                          );
                        }}
                        className={`mt-1.5 w-full py-1 font-mono text-[9px] font-bold ${
                          !isOwned
                            ? 'bg-white/5 text-slate-500 cursor-not-allowed'
                            : maxed
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/35'
                              : affordable
                                ? 'bg-amber-500 text-[#0B0F16] cursor-pointer'
                                : 'bg-white/5 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {!isOwned ? 'OWN TO TUNE' : maxed ? 'MAXED' : `BUY · ${formatCredits(cost)}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-2.5 border-t border-white/12 pt-2">
            {feedback && (
              <div
                className={`mb-1.5 border px-2 py-1 text-[9px] ${
                  feedback.ok
                    ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                    : 'border-red-500/40 bg-red-950/60 text-red-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {isOwned ? (
              <button
                type="button"
                disabled={isSelected}
                onClick={handleSelect}
                className={`h-8 sm:h-9 w-full font-display text-xs font-bold tracking-[0.12em] ${
                  isSelected
                    ? 'border border-emerald-500/50 bg-emerald-950/60 text-emerald-300'
                    : 'bg-[#E53935] text-white cursor-pointer'
                }`}
              >
                {isSelected ? 'SELECTED' : 'SELECT VEHICLE'}
              </button>
            ) : (
              <div>
                <div className="mb-1 flex items-center justify-between font-mono text-[10px] tabular-nums">
                  <span className="text-slate-400">PRICE</span>
                  <span className="font-bold text-amber-400">{formatCredits(activeSpec.price)}</span>
                </div>
                <button
                  type="button"
                  disabled={!canAfford}
                  onClick={handleBuy}
                  className={`h-8 sm:h-9 w-full font-display text-xs font-bold tracking-[0.12em] ${
                    canAfford
                      ? 'bg-amber-500 text-[#0B0F16] cursor-pointer'
                      : 'border border-white/15 bg-white/5 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {canAfford ? 'PURCHASE' : 'LOW CREDITS'}
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function SpecBar({ label, value, display }: { label: string; value: number; display: string }) {
  const pct = Math.max(8, Math.min(100, Math.round(value * 100)));
  return (
    <div>
      <div className="mb-0.5 flex justify-between">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono tabular-nums text-slate-200">{display}</span>
      </div>
      <div className="h-1 w-full bg-white/12">
        <div className="h-full bg-[#E53935]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function OptionGroup<T extends string>({
  label,
  options,
  value,
  onSelect,
  cols = 2,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T;
  onSelect: (val: T) => void;
  cols?: 2 | 3;
}) {
  const gridClass = cols === 3 ? 'grid-cols-3' : 'grid-cols-2';
  return (
    <div>
      <div className="mb-1 tracking-[0.12em] text-slate-400">{label}</div>
      <div className={`grid ${gridClass} gap-1`}>
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onSelect(opt.id)}
            className={`py-1 font-mono text-[9px] font-semibold cursor-pointer ${
              value === opt.id
                ? 'bg-white text-[#0B0F16]'
                : 'border border-white/15 bg-white/5 text-slate-300'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
