import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, Info } from 'lucide-react';
import { CncParams, DiagramLayers, WorkspaceTab } from './types/cnc';
import {
  MACHINE_PRESETS,
  generateExportSvg,
  parseImportedParams,
  serializeParamsJson,
  simulateRingCuts,
  synchronizeSpeeds,
} from './engine/kinematics';
import { ParameterSidebar } from './components/ParameterSidebar';
import { SurfaceDiagramView } from './components/SurfaceDiagramView';
import { Ring3DView } from './components/Ring3DView';
import { MachineAxesView } from './components/MachineAxesView';
import { CutGeometryView } from './components/CutGeometryView';
import { CutTableView } from './components/CutTableView';

export default function App() {
  const defaultPreset = MACHINE_PRESETS[0];

  const [params, setParams] = useState<CncParams>(() => ({ ...defaultPreset.params }));
  const [activePresetId, setActivePresetId] = useState<string | null>(defaultPreset.id);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('diagram');

  const [layers, setLayers] = useState<DiagramLayers>({
    showKeel: true,
    showVEdges: true,
    showFacetFill: true,
    showToolPath: false,
    showGrid: true,
  });

  const sim = useMemo(() => simulateRingCuts(params), [params]);

  const [visibleCutCount, setVisibleCutCount] = useState<number>(sim.cuts.length);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedCutIndex, setSelectedCutIndex] = useState<number | null>(null);

  // Keep visibleCutCount synced when total simulated cuts changes and not mid-playback
  useEffect(() => {
    if (!isPlaying) {
      setVisibleCutCount(sim.cuts.length);
    } else {
      setVisibleCutCount((prev) => Math.min(prev, sim.cuts.length));
    }
  }, [sim.cuts.length, isPlaying]);

  // Smooth cut-by-cut animation loop
  useEffect(() => {
    if (!isPlaying) return;
    if (sim.cuts.length <= 1) {
      setIsPlaying(false);
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    // Aim for ~4.5 seconds to traverse a full set of cuts
    const cutsPerSec = Math.max(15, sim.cuts.length / 4.5);
    let accumulator = visibleCutCount >= sim.cuts.length ? 1 : visibleCutCount;
    if (visibleCutCount >= sim.cuts.length) {
      setVisibleCutCount(1);
    }

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      accumulator += dt * cutsPerSec;
      const nextCount = Math.min(sim.cuts.length, Math.floor(accumulator));
      setVisibleCutCount(nextCount);

      if (nextCount >= sim.cuts.length) {
        setIsPlaying(false);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, sim.cuts.length]);

  const handleChangeParam = <K extends keyof CncParams>(key: K, value: CncParams[K]) => {
    setActivePresetId(null);
    setSelectedCutIndex(null);
    setParams((prev) => {
      let next: CncParams = { ...prev, [key]: value };
      if (
        key === 'numberOfCuts' ||
        key === 'bAxisRpm' ||
        key === 'spindleRpm' ||
        key === 'syncMode'
      ) {
        next = synchronizeSpeeds(next, key);
      }
      return next;
    });
  };

  const handleExportParams = () => {
    const json = serializeParamsJson(params);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ringcut-params-od${params.ringOuterDiameter.toFixed(1)}-${Math.round(params.numberOfCuts)}cuts.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportParams = (
    rawJson: string
  ): { ok: true } | { ok: false; error: string } => {
    const result = parseImportedParams(rawJson);
    if (!result.ok) {
      return result;
    }
    setIsPlaying(false);
    setSelectedCutIndex(null);
    setActivePresetId(null);
    setParams(result.params);
    return { ok: true };
  };

  const handleSelectPreset = (presetId: string) => {
    const found = MACHINE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setIsPlaying(false);
    setSelectedCutIndex(null);
    setActivePresetId(found.id);
    setParams({ ...found.params });
  };

  const handleReset = () => {
    handleSelectPreset(defaultPreset.id);
  };

  const handleToggleLayer = (key: keyof DiagramLayers) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleTogglePlay = () => {
    if (!isPlaying && visibleCutCount >= sim.cuts.length) {
      setVisibleCutCount(1);
    }
    setIsPlaying((p) => !p);
  };

  const handleScrubCut = (count: number) => {
    setIsPlaying(false);
    setVisibleCutCount(Math.max(1, Math.min(sim.cuts.length, count)));
  };

  const handleResetPlayback = () => {
    setIsPlaying(false);
    setVisibleCutCount(sim.cuts.length);
  };

  const handleJumpToCut = (index: number) => {
    setSelectedCutIndex(index);
    setActiveTab('diagram');
    if (visibleCutCount < index) {
      setVisibleCutCount(index);
    }
  };

  const handleExportSvg = () => {
    const svgContent = generateExportSvg(params, sim);
    const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ringcut-od${params.ringOuterDiameter.toFixed(1)}-${sim.cuts.length}cuts.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const navTabs: { id: WorkspaceTab; label: string }[] = [
    { id: 'diagram', label: 'Surface Diagram' },
    { id: 'render3d', label: '3D Gold Render' },
    { id: 'axes', label: 'Machine Axes' },
    { id: 'geometry', label: 'Cut Geometry' },
    { id: 'table', label: 'Cut Table' },
  ];

  const primaryWarning = sim.diagnostics.find((d) => d.level === 'warning') ?? sim.diagnostics[0];

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="h-14 px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single text wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('diagram')}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          RingCut 2D
        </button>

        {/* Zone 2: 4 single-line text navigation links */}
        <nav
          aria-label="Workspace views"
          className="flex items-center gap-5 sm:gap-7 overflow-x-auto"
        >
          {navTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative py-4 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive
                    ? 'text-slate-900'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {tab.label}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-700" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export SVG</span>
          </button>
        </div>
      </header>

      {/* Main Asymmetric Split Console */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left Control Rail */}
        <ParameterSidebar
          params={params}
          activePresetId={activePresetId}
          onChangeParam={handleChangeParam}
          onSelectPreset={handleSelectPreset}
          onReset={handleReset}
          onExportParams={handleExportParams}
          onImportParams={handleImportParams}
        />

        {/* Right Primary Stage + Telemetry Strip */}
        <main className="flex-1 min-w-0 flex flex-col min-h-0">
          <div className="flex-1 min-h-0">
            {activeTab === 'diagram' && (
              <SurfaceDiagramView
                params={params}
                sim={sim}
                layers={layers}
                onToggleLayer={handleToggleLayer}
                visibleCutCount={visibleCutCount}
                isPlaying={isPlaying}
                onTogglePlay={handleTogglePlay}
                onScrubCut={handleScrubCut}
                onResetPlayback={handleResetPlayback}
                selectedCutIndex={selectedCutIndex}
                onSelectCut={setSelectedCutIndex}
              />
            )}
            {activeTab === 'render3d' && (
              <Ring3DView params={params} sim={sim} />
            )}
            {activeTab === 'axes' && (
              <MachineAxesView
                params={params}
                sim={sim}
                visibleCutCount={visibleCutCount}
                isPlaying={isPlaying}
                onTogglePlay={handleTogglePlay}
                onScrubCut={handleScrubCut}
                onResetPlayback={handleResetPlayback}
              />
            )}
            {activeTab === 'geometry' && (
              <CutGeometryView
                params={params}
                sim={sim}
                selectedCutIndex={selectedCutIndex}
              />
            )}
            {activeTab === 'table' && (
              <CutTableView
                sim={sim}
                selectedCutIndex={selectedCutIndex}
                onJumpToCut={handleJumpToCut}
              />
            )}
          </div>

          {/* Bottom Engineering Metrics & Diagnostics Bar */}
          <footer className="bg-white border-t border-slate-200 px-4 py-2.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <dl className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs">
                <div>
                  <dt className="text-[11px] text-slate-500">Circumference</dt>
                  <dd className="font-mono tabular-nums font-semibold text-slate-900">
                    {sim.circumferenceMm.toFixed(2)}{' '}
                    <span className="font-normal text-slate-500">mm</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Cut Pitch</dt>
                  <dd className="font-mono tabular-nums font-semibold text-slate-900">
                    {sim.pitchMm.toFixed(3)}{' '}
                    <span className="font-normal text-slate-500">
                      mm · {sim.pitchDeg.toFixed(2)}°
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Cut Length (Nominal)</dt>
                  <dd className="font-mono tabular-nums font-semibold text-blue-700">
                    {sim.nominalFlatCutLengthMm.toFixed(3)}{' '}
                    <span className="font-normal text-slate-500">mm</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">V-Groove Width</dt>
                  <dd className="font-mono tabular-nums font-semibold text-blue-700">
                    {sim.nominalVWidthMm.toFixed(3)}{' '}
                    <span className="font-normal text-slate-500">mm</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Cycle Output</dt>
                  <dd className="font-mono tabular-nums font-semibold text-slate-900">
                    {sim.totalCalculatedCuts.toLocaleString()}{' '}
                    <span className="font-normal text-slate-500">
                      cuts · {sim.totalRevolutions.toFixed(2)} rev · {sim.cycleDurationSec.toFixed(2)} s
                    </span>
                  </dd>
                </div>
              </dl>

              {primaryWarning && (
                <div
                  className={`flex items-center gap-1.5 text-xs max-w-md ${
                    primaryWarning.level === 'warning'
                      ? 'text-amber-800'
                      : 'text-slate-600'
                  }`}
                >
                  {primaryWarning.level === 'warning' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  ) : (
                    <Info className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  )}
                  <span className="truncate" title={primaryWarning.message}>
                    <strong className="font-mono font-semibold mr-1.5">
                      {primaryWarning.code}
                    </strong>
                    {primaryWarning.message}
                  </span>
                </div>
              )}
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
