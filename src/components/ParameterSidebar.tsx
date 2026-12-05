import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Lock,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { CncParams, SyncMode } from '../types/cnc';
import { MACHINE_PRESETS } from '../engine/kinematics';

interface ParameterSidebarProps {
  params: CncParams;
  activePresetId: string | null;
  onChangeParam: <K extends keyof CncParams>(key: K, value: CncParams[K]) => void;
  onSelectPreset: (presetId: string) => void;
  onReset: () => void;
  onExportParams: () => void;
  onImportParams: (rawJson: string) => { ok: true } | { ok: false; error: string };
}

interface NumberControlProps {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  sliderMin?: number;
  sliderMax?: number;
  readOnly?: boolean;
  hint?: string;
  onChange: (val: number) => void;
}

function NumberControl({
  label,
  unit,
  value,
  min,
  max,
  step,
  sliderMin,
  sliderMax,
  readOnly = false,
  hint,
  onChange,
}: NumberControlProps) {
  const effectiveSliderMin = sliderMin ?? min;
  const effectiveSliderMax = sliderMax ?? max;
  const clampedSliderVal = Math.max(
    effectiveSliderMin,
    Math.min(effectiveSliderMax, value)
  );

  const handleNumberInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const parsed = parseFloat(e.target.value);
    if (!Number.isNaN(parsed)) {
      onChange(parsed);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5 truncate">
          <span>{label}</span>
          {readOnly && <Lock className="w-3 h-3 text-slate-400 shrink-0" aria-label="Auto-synchronized" />}
        </label>
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            value={Number.isFinite(value) ? value : 0}
            min={min}
            max={max}
            step={step}
            readOnly={readOnly}
            onChange={handleNumberInput}
            aria-label={`${label} (${unit})`}
            className={`w-20 px-2 py-1 text-right text-xs font-mono tabular-nums rounded border transition-colors focus:outline-none focus:ring-1 focus:ring-blue-600 focus:border-blue-600 ${
              readOnly
                ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                : 'bg-white text-slate-900 border-slate-300 hover:border-slate-400'
            }`}
          />
          <span className="text-[11px] font-mono text-slate-500 w-12 text-left shrink-0">
            {unit}
          </span>
        </div>
      </div>
      {!readOnly && (
        <input
          type="range"
          className="cad-slider w-full block"
          min={effectiveSliderMin}
          max={effectiveSliderMax}
          step={step}
          value={clampedSliderVal}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          aria-label={`${label} slider`}
        />
      )}
      {hint && <p className="text-[11px] text-slate-500 leading-snug">{hint}</p>}
    </div>
  );
}

interface AccordionSectionProps {
  title: string;
  subtitle: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

function AccordionSection({
  title,
  subtitle,
  defaultOpen = true,
  children,
}: AccordionSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="border-b border-slate-200">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-slate-100/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900 truncate">{title}</div>
          <div className="text-[11px] text-slate-500 truncate">{subtitle}</div>
        </div>
        {open ? (
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 ml-2" />
        ) : (
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 ml-2" />
        )}
      </button>
      {open && <div className="px-4 pb-4 pt-1 space-y-3.5">{children}</div>}
    </section>
  );
}

export const ParameterSidebar: React.FC<ParameterSidebarProps> = ({
  params,
  activePresetId,
  onChangeParam,
  onSelectPreset,
  onReset,
  onExportParams,
  onImportParams,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [ioNotice, setIoNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const syncModes: { id: SyncMode; label: string }[] = [
    { id: 'drive-spindle', label: 'Sync Spindle' },
    { id: 'drive-b-axis', label: 'Sync B-Axis' },
    { id: 'independent', label: 'Free RPM' },
  ];

  const handleExportClick = () => {
    onExportParams();
    setIoNotice({ type: 'success', text: 'Exported parameters as JSON.' });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const res = onImportParams(content);
      if (res.ok) {
        setIoNotice({ type: 'success', text: `Loaded ${file.name}` });
      } else {
        setIoNotice({ type: 'error', text: res.error });
      }
    };
    reader.onerror = () => {
      setIoNotice({ type: 'error', text: 'Failed to read the selected file.' });
    };
    reader.readAsText(file);
    // Reset input so loading the same filename again triggers onChange
    e.target.value = '';
  };

  const xSliderMin = -Math.max(10, Math.ceil(params.ringWidth));
  const xSliderMax = Math.max(20, Math.ceil(params.ringWidth * 2));

  return (
    <aside className="w-full lg:w-[360px] xl:w-[380px] shrink-0 bg-slate-50 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col lg:h-full">
      {/* Preset, Export/Load JSON & Reset Header */}
      <div className="px-4 py-3 border-b border-slate-200 bg-white space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-900">Machining Setup</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleExportClick}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors whitespace-nowrap shrink-0"
              title="Export custom parameters to JSON file"
            >
              <Download className="w-3 h-3" />
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors whitespace-nowrap shrink-0"
              title="Load parameters from JSON file"
            >
              <Upload className="w-3 h-3" />
              <span>Load</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIoNotice(null);
                onReset();
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors whitespace-nowrap shrink-0"
              title="Reset parameters to default preset"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
            aria-label="Load CNC parameters JSON file"
          />
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="preset-select" className="sr-only">
            Machining Preset
          </label>
          <select
            id="preset-select"
            value={activePresetId ?? 'custom'}
            onChange={(e) => {
              if (e.target.value !== 'custom') {
                setIoNotice(null);
                onSelectPreset(e.target.value);
              }
            }}
            className="w-full px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600 focus:border-blue-600"
          >
            {MACHINE_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
            {activePresetId === null && (
              <option value="custom">Custom Configuration</option>
            )}
          </select>
        </div>

        {ioNotice && (
          <div
            role="status"
            className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-[11px] border ${
              ioNotice.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              {ioNotice.type === 'success' ? (
                <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
              )}
              <span className="truncate">{ioNotice.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setIoNotice(null)}
              className="text-[11px] font-medium hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Parameter Sections */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-200/0">
        <AccordionSection
          title="01. Ring & Speed Synchronization"
          subtitle="Outer diameter, B-axis clamp, horizontal spindle"
          defaultOpen={true}
        >
          <NumberControl
            label="Ring Outer Diameter"
            unit="mm"
            value={params.ringOuterDiameter}
            min={10}
            max={40}
            step={0.1}
            onChange={(v) => onChangeParam('ringOuterDiameter', v)}
          />
          <NumberControl
            label="Ring Width (X Span)"
            unit="mm"
            value={params.ringWidth}
            min={2}
            max={20}
            step={0.1}
            onChange={(v) => onChangeParam('ringWidth', v)}
          />

          <div className="pt-1 space-y-1.5">
            <div className="text-xs font-medium text-slate-700">Spindle / B-Axis Sync Mode</div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-md">
              {syncModes.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onChangeParam('syncMode', mode.id)}
                  className={`px-2 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    params.syncMode === mode.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <NumberControl
            label="Number of Cuts"
            unit="cuts"
            value={params.numberOfCuts}
            min={4}
            max={1200}
            sliderMax={400}
            step={1}
            readOnly={params.syncMode === 'independent'}
            hint="Synchronized ratio N_spindle / N_B along the 360° outer circumference."
            onChange={(v) => onChangeParam('numberOfCuts', Math.max(1, Math.round(v)))}
          />
          <NumberControl
            label="B-Axis Rotation"
            unit="RPM"
            value={params.bAxisRpm}
            min={0.5}
            max={200}
            sliderMax={60}
            step={0.5}
            readOnly={params.syncMode === 'drive-b-axis'}
            onChange={(v) => onChangeParam('bAxisRpm', Math.max(0.1, v))}
          />
          <NumberControl
            label="Horizontal Spindle"
            unit="RPM"
            value={params.spindleRpm}
            min={60}
            max={24000}
            sliderMax={8000}
            step={10}
            readOnly={params.syncMode === 'drive-spindle'}
            onChange={(v) => onChangeParam('spindleRpm', Math.max(1, v))}
          />
        </AccordionSection>

        <AccordionSection
          title="02. V-Tool & Vertical Z Axis"
          subtitle="Cut depth, spindle cutting radius, V-angle"
          defaultOpen={true}
        >
          <NumberControl
            label="Vertical Z Depth of Cut"
            unit="mm"
            value={params.zDepth}
            min={0.02}
            max={2.0}
            sliderMax={0.8}
            step={0.01}
            onChange={(v) => onChangeParam('zDepth', Math.max(0.005, v))}
          />
          <NumberControl
            label="Spindle Cutting Radius"
            unit="mm"
            value={params.spindleRadius}
            min={2.0}
            max={60.0}
            sliderMax={35.0}
            step={0.5}
            hint="Determines cut arc length on the ring surface for a given Z depth."
            onChange={(v) => onChangeParam('spindleRadius', Math.max(0.5, v))}
          />
          <NumberControl
            label="V-Tool Cutting Angle"
            unit="deg"
            value={params.vToolAngle}
            min={30}
            max={170}
            step={1}
            onChange={(v) => onChangeParam('vToolAngle', Math.max(15, Math.min(175, v)))}
          />
        </AccordionSection>

        <AccordionSection
          title="03. X & Y Linear Axes"
          subtitle="X along ring width · Y perpendicular to X"
          defaultOpen={true}
        >
          <NumberControl
            label="X Start Position"
            unit="mm"
            value={params.xStart}
            min={-100}
            max={100}
            sliderMin={xSliderMin}
            sliderMax={xSliderMax}
            step={0.1}
            onChange={(v) => onChangeParam('xStart', v)}
          />
          <NumberControl
            label="X End Position"
            unit="mm"
            value={params.xEnd}
            min={-100}
            max={100}
            sliderMin={xSliderMin}
            sliderMax={xSliderMax}
            step={0.1}
            hint={`Ring surface spans 0.0 – ${params.ringWidth.toFixed(1)} mm; negative or >${params.ringWidth.toFixed(1)} mm values allow edge entry and overtravel.`}
            onChange={(v) => onChangeParam('xEnd', v)}
          />
          <NumberControl
            label="X Axis Feed"
            unit="mm/min"
            value={params.xFeed}
            min={0}
            max={600}
            sliderMax={200}
            step={1}
            onChange={(v) => onChangeParam('xFeed', Math.max(0, v))}
          />

          <div className="pt-2 border-t border-slate-200/80">
            <NumberControl
              label="Y Axis Offset"
              unit="mm"
              value={params.yOffset}
              min={-50}
              max={50}
              sliderMin={-Math.ceil(params.ringOuterDiameter / 2)}
              sliderMax={Math.ceil(params.ringOuterDiameter / 2)}
              step={0.1}
              hint="Perpendicular to X: 0 = ring center, negative = left, positive = right."
              onChange={(v) => onChangeParam('yOffset', v)}
            />
          </div>
        </AccordionSection>

        <AccordionSection
          title="04. C-Axis (1st & 2nd Cycle Rotation)"
          subtitle="Head angle sweep for Cycle 1 and optional Cycle 2"
          defaultOpen={true}
        >
          <div className="text-[11px] font-semibold text-slate-600">
            1st Cycle (X Start → X End)
          </div>
          <NumberControl
            label="C1 Start Angle"
            unit="deg"
            value={params.cStart}
            min={-90}
            max={90}
            step={1}
            onChange={(v) => onChangeParam('cStart', v)}
          />
          <NumberControl
            label="C1 Stop Angle"
            unit="deg"
            value={params.cStop}
            min={-90}
            max={90}
            step={1}
            onChange={(v) => onChangeParam('cStop', v)}
          />
          <NumberControl
            label="C Axis Feed"
            unit="deg/m"
            value={params.cFeed}
            min={0}
            max={6000}
            sliderMax={3000}
            step={10}
            onChange={(v) => onChangeParam('cFeed', Math.max(0, v))}
          />

          {/* 2nd Cycle C-Axis Toggle & Angles */}
          <div className="pt-2.5 border-t border-slate-200/80 space-y-3">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Enable 2nd Cycle Pass
                </div>
                <div className="text-[11px] text-slate-500">
                  Restarts X from Start → End with Cycle 2 C angles
                </div>
              </div>
              <input
                type="checkbox"
                checked={params.enableSecondCycle}
                onChange={(e) => onChangeParam('enableSecondCycle', e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
              />
            </label>

            {params.enableSecondCycle && (
              <div className="space-y-3 p-2.5 rounded bg-white border border-slate-200">
                <NumberControl
                  label="C2 Start Angle"
                  unit="deg"
                  value={params.c2Start}
                  min={-90}
                  max={90}
                  step={1}
                  onChange={(v) => onChangeParam('c2Start', v)}
                />
                <NumberControl
                  label="C2 Stop Angle"
                  unit="deg"
                  value={params.c2Stop}
                  min={-90}
                  max={90}
                  step={1}
                  onChange={(v) => onChangeParam('c2Stop', v)}
                />
              </div>
            )}
          </div>
        </AccordionSection>

        <AccordionSection
          title="05. A-Axis (Head Tilt Up / Down)"
          subtitle="Clamping head pitch angle and angular feed"
          defaultOpen={true}
        >
          <NumberControl
            label="A Start Angle"
            unit="deg"
            value={params.aStart}
            min={-40}
            max={40}
            step={0.5}
            onChange={(v) => onChangeParam('aStart', v)}
          />
          <NumberControl
            label="A End Angle"
            unit="deg"
            value={params.aEnd}
            min={-40}
            max={40}
            step={0.5}
            onChange={(v) => onChangeParam('aEnd', v)}
          />
          <NumberControl
            label="A Axis Feed"
            unit="deg/m"
            value={params.aFeed}
            min={0}
            max={3000}
            sliderMax={1200}
            step={5}
            onChange={(v) => onChangeParam('aFeed', Math.max(0, v))}
          />
        </AccordionSection>

        <AccordionSection
          title="06. Cycle & Path Profile"
          subtitle="Revolution window and axis sweep behavior"
          defaultOpen={false}
        >
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-700">Cycle Duration Window</div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-md">
              <button
                type="button"
                onClick={() => onChangeParam('cycleMode', 'single-rev')}
                className={`px-2 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  params.cycleMode === 'single-rev'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                1 Revolution (360°)
              </button>
              <button
                type="button"
                onClick={() => onChangeParam('cycleMode', 'full-cycle')}
                className={`px-2 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  params.cycleMode === 'full-cycle'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Full Axis Travel
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-700">X / C / A Motion Pattern</div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-md">
              <button
                type="button"
                onClick={() => onChangeParam('axisMotionMode', 'ramp')}
                className={`px-2 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  params.axisMotionMode === 'ramp'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Linear Ramp
              </button>
              <button
                type="button"
                onClick={() => onChangeParam('axisMotionMode', 'oscillate')}
                className={`px-2 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  params.axisMotionMode === 'oscillate'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Oscillate Wave
              </button>
            </div>
          </div>
        </AccordionSection>
      </div>
    </aside>
  );
};
