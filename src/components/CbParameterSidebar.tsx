import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { CbParams } from '../types/cnc';
import { CB_PRESETS } from '../engine/cbKinematics';
import { NumericField } from './NumericField';

interface CbParameterSidebarProps {
  params: CbParams;
  activePresetId: string | null;
  hasPendingChanges: boolean;
  onChangeParam: <K extends keyof CbParams>(key: K, value: CbParams[K]) => void;
  onMirrorRound1ToRound2: () => void;
  onGenerate: () => void;
  onSelectPreset: (presetId: string) => void;
  onReset: () => void;
  onExportParams: () => void;
  onImportParams: (rawJson: string) => { ok: true } | { ok: false; error: string };
}

interface CbAccordionProps {
  title: string;
  subtitle: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

function CbAccordion({
  title,
  subtitle,
  defaultOpen = true,
  children,
}: CbAccordionProps) {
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

export const CbParameterSidebar: React.FC<CbParameterSidebarProps> = ({
  params,
  activePresetId,
  hasPendingChanges,
  onChangeParam,
  onMirrorRound1ToRound2,
  onGenerate,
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

  const handleExportClick = () => {
    onExportParams();
    setIoNotice({ type: 'success', text: 'Exported CB parameters as JSON.' });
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
    e.target.value = '';
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* CB Preset, Save/Load JSON & Reset Header */}
      <div className="px-4 py-3 border-b border-slate-200 bg-white space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-900">CB Setup</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleExportClick}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors whitespace-nowrap shrink-0"
              title="Export CB parameters to JSON file"
            >
              <Download className="w-3 h-3" />
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors whitespace-nowrap shrink-0"
              title="Load CB parameters from JSON file"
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
              title="Reset CB parameters to default preset"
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
            aria-label="Load CB CNC parameters JSON file"
          />
        </div>

        <div>
          <label htmlFor="cb-preset-select" className="sr-only">
            CB Machining Preset
          </label>
          <select
            id="cb-preset-select"
            value={activePresetId ?? 'custom'}
            onChange={(e) => {
              if (e.target.value !== 'custom') {
                setIoNotice(null);
                onSelectPreset(e.target.value);
              }
            }}
            className="w-full px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600 focus:border-blue-600"
          >
            {CB_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
            {activePresetId === null && (
              <option value="custom">Custom CB Configuration</option>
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

      {/* Scrollable CB Parameter Sections */}
      <div className="flex-1 overflow-y-auto">
        <CbAccordion
          title="01. Ring Dimensions"
          subtitle="Outer diameter up to 70 mm and band width"
          defaultOpen={true}
        >
          <NumericField
            label="Ring Outer Diameter"
            unit="mm"
            value={params.ringOuterDiameter}
            min={10}
            max={70}
            sliderMin={10}
            sliderMax={70}
            step={0.1}
            onChange={(v) => onChangeParam('ringOuterDiameter', v)}
            onSubmit={onGenerate}
          />
          <NumericField
            label="Ring Width"
            unit="mm"
            value={params.ringWidth}
            min={2}
            max={30}
            sliderMin={2}
            sliderMax={20}
            step={0.1}
            onChange={(v) => onChangeParam('ringWidth', v)}
            onSubmit={onGenerate}
          />
        </CbAccordion>

        <CbAccordion
          title="02. 1st Round Cutting (R-Values)"
          subtitle="Start to end of ring width · R2, R3, R4, R5, R6, R10"
          defaultOpen={true}
        >
          <NumericField
            code="R2"
            label="Row Gap"
            unit="mm"
            value={params.rowGapR2}
            min={0.1}
            max={20}
            sliderMin={0.2}
            sliderMax={5.0}
            step={0.05}
            hint="Gap between two rows of cutting along the ring width."
            onChange={(v) => onChangeParam('rowGapR2', v)}
            onSubmit={onGenerate}
          />
          <NumericField
            code="R3"
            label="Depth of Cut"
            unit="mm"
            value={params.depthOfCutR3}
            min={0.01}
            max={3.0}
            sliderMin={0.02}
            sliderMax={0.8}
            step={0.01}
            hint="Z-axis plunge depth into the outer ring surface."
            onChange={(v) => onChangeParam('depthOfCutR3', v)}
            onSubmit={onGenerate}
          />
          <NumericField
            code="R4"
            label="Feed Rate"
            unit="mm/rev"
            value={params.feedRateR4}
            min={0.05}
            max={500}
            sliderMin={0.2}
            sliderMax={15.0}
            step={0.1}
            hint="Feed rate per revolution of the C-axis ring clamp."
            onChange={(v) => onChangeParam('feedRateR4', v)}
            onSubmit={onGenerate}
          />
          <NumericField
            code="R5"
            label="Line Angle"
            unit="deg"
            value={params.lineAngleR5}
            min={-89}
            max={89}
            sliderMin={-80}
            sliderMax={80}
            step={1}
            hint="Angle of the cutting row along the ring width."
            onChange={(v) => onChangeParam('lineAngleR5', v)}
            onSubmit={onGenerate}
          />
          <NumericField
            code="R6"
            label="Line Gap"
            unit="mm"
            value={params.lineGapR6}
            min={0.1}
            max={30}
            sliderMin={0.2}
            sliderMax={6.0}
            step={0.05}
            hint="Gap between consecutive cuts along the ring circumference."
            onChange={(v) => onChangeParam('lineGapR6', v)}
            onSubmit={onGenerate}
          />
          <NumericField
            code="R10"
            label="Milling Speed"
            unit="RPM"
            value={params.millingSpeedR10}
            min={100}
            max={36000}
            sliderMin={500}
            sliderMax={18000}
            step={100}
            hint="Rotational speed (RPM) of the CB milling spindle."
            onChange={(v) => onChangeParam('millingSpeedR10', v)}
            onSubmit={onGenerate}
          />
        </CbAccordion>

        <CbAccordion
          title="03. 2nd Round Cutting"
          subtitle="Optional second pass from start to end of ring width"
          defaultOpen={true}
        >
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-slate-800">
                Enable 2nd Round of Cutting
              </div>
              <div className="text-[11px] text-slate-500">
                Runs a full-width second pass with independent R-values
              </div>
            </div>
            <input
              type="checkbox"
              checked={params.enableSecondRound}
              onChange={(e) => onChangeParam('enableSecondRound', e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer shrink-0"
            />
          </label>

          {params.enableSecondRound && (
            <div className="space-y-3.5 p-3 rounded bg-white border border-slate-200">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <span className="text-[11px] font-semibold text-teal-800">
                  Round 2 R-Parameters
                </span>
                <button
                  type="button"
                  onClick={onMirrorRound1ToRound2}
                  className="text-[11px] font-medium text-blue-700 hover:underline whitespace-nowrap"
                >
                  Copy &amp; Mirror R5
                </button>
              </div>

              <NumericField
                code="R2"
                label="Row Gap"
                unit="mm"
                value={params.rowGapR2_2}
                min={0.1}
                max={20}
                sliderMin={0.2}
                sliderMax={5.0}
                step={0.05}
                onChange={(v) => onChangeParam('rowGapR2_2', v)}
                onSubmit={onGenerate}
              />
              <NumericField
                code="R3"
                label="Depth of Cut"
                unit="mm"
                value={params.depthOfCutR3_2}
                min={0.01}
                max={3.0}
                sliderMin={0.02}
                sliderMax={0.8}
                step={0.01}
                onChange={(v) => onChangeParam('depthOfCutR3_2', v)}
                onSubmit={onGenerate}
              />
              <NumericField
                code="R4"
                label="Feed Rate"
                unit="mm/rev"
                value={params.feedRateR4_2}
                min={0.05}
                max={500}
                sliderMin={0.2}
                sliderMax={15.0}
                step={0.1}
                onChange={(v) => onChangeParam('feedRateR4_2', v)}
                onSubmit={onGenerate}
              />
              <NumericField
                code="R5"
                label="Line Angle"
                unit="deg"
                value={params.lineAngleR5_2}
                min={-89}
                max={89}
                sliderMin={-80}
                sliderMax={80}
                step={1}
                onChange={(v) => onChangeParam('lineAngleR5_2', v)}
                onSubmit={onGenerate}
              />
              <NumericField
                code="R6"
                label="Line Gap"
                unit="mm"
                value={params.lineGapR6_2}
                min={0.1}
                max={30}
                sliderMin={0.2}
                sliderMax={6.0}
                step={0.05}
                onChange={(v) => onChangeParam('lineGapR6_2', v)}
                onSubmit={onGenerate}
              />
              <NumericField
                code="R10"
                label="Milling Speed"
                unit="RPM"
                value={params.millingSpeedR10_2}
                min={100}
                max={36000}
                sliderMin={500}
                sliderMax={18000}
                step={100}
                onChange={(v) => onChangeParam('millingSpeedR10_2', v)}
                onSubmit={onGenerate}
              />
            </div>
          )}
        </CbAccordion>

        <CbAccordion
          title="04. Cutter Tool Profile"
          subtitle="Spindle cutter radius and V-tool included angle"
          defaultOpen={false}
        >
          <NumericField
            label="Cutter Radius"
            unit="mm"
            value={params.cutterRadius}
            min={1.0}
            max={50.0}
            sliderMax={25.0}
            step={0.5}
            hint="Controls individual milled cut arc length at Depth R3."
            onChange={(v) => onChangeParam('cutterRadius', v)}
            onSubmit={onGenerate}
          />
          <NumericField
            label="V-Tool Angle"
            unit="deg"
            value={params.vToolAngle}
            min={30}
            max={170}
            step={1}
            hint="Included angle of the V-profile milling tool."
            onChange={(v) => onChangeParam('vToolAngle', v)}
            onSubmit={onGenerate}
          />
        </CbAccordion>
      </div>

      {/* Pinned Generate Diagram Action Bar */}
      <div className="px-4 py-3 bg-white border-t border-slate-200 shrink-0 space-y-1.5">
        <button
          type="button"
          onClick={onGenerate}
          className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 ${
            hasPendingChanges
              ? 'bg-blue-700 hover:bg-blue-800 text-white'
              : 'bg-slate-900 hover:bg-slate-800 text-white'
          }`}
        >
          <Play className="w-3.5 h-3.5" />
          <span>
            {hasPendingChanges ? 'Generate Line Diagram (Update)' : 'Generate Line Diagram'}
          </span>
        </button>
        <p className="text-[11px] text-slate-500 text-center">
          {hasPendingChanges
            ? 'Parameters edited — click Generate or press Enter to render.'
            : 'Diagram matches current CB parameters.'}
        </p>
      </div>
    </div>
  );
};
