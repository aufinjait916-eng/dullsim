import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, Info } from 'lucide-react';
import {
  CbParams,
  CncParams,
  DiagramLayers,
  MACHINE_PROFILES,
  MachineId,
  RingRenderSpec,
  WorkspaceTab,
} from './types/cnc';
import {
  MACHINE_PRESETS,
  generateExportSvg,
  parseImportedParams,
  serializeParamsJson,
  simulateRingCuts,
  synchronizeSpeeds,
} from './engine/kinematics';
import {
  CB_PRESETS,
  DEFAULT_CB_PARAMS,
  generateCbExportSvg,
  parseImportedCbParams,
  serializeCbParamsJson,
  simulateCbRing,
} from './engine/cbKinematics';
import { MachineSwitcher } from './components/MachineSwitcher';
import { ParameterSidebar } from './components/ParameterSidebar';
import { CbParameterSidebar } from './components/CbParameterSidebar';
import { SurfaceDiagramView } from './components/SurfaceDiagramView';
import { Ring3DView } from './components/Ring3DView';
import { MachineAxesView } from './components/MachineAxesView';
import { CutGeometryView } from './components/CutGeometryView';
import { CutTableView } from './components/CutTableView';
import { CbWorkspaceView } from './components/CbWorkspaceView';
import { AuthMode, LoginScreen } from './components/LoginScreen';

const WHITE_MC_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'diagram', label: 'Surface Diagram' },
  { id: 'render3d', label: '3D Gold Render' },
  { id: 'axes', label: 'Machine Axes' },
  { id: 'geometry', label: 'Cut Geometry' },
  { id: 'table', label: 'Cut Table' },
];

const CB_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'cb-diagram', label: 'CB Diagram' },
  { id: 'render3d', label: '3D Gold Render' },
  { id: 'cb-axes', label: 'CB Axes' },
  { id: 'cb-table', label: 'CB Cut Table' },
];

function shallowEqual<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[];
  for (const k of keys) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

interface AuthState {
  checking: boolean;
  authenticated: boolean;
  mode: AuthMode;
  token: string | null;
  serverError: string | null;
}

export default function App() {
  // Bearer session token stays strictly in React memory (never persisted to localStorage/sessionStorage)
  const [auth, setAuth] = useState<AuthState>({
    checking: true,
    authenticated: false,
    mode: 'env',
    token: null,
    serverError: null,
  });

  const checkAuthStatus = useCallback(async (existingToken: string | null = null) => {
    setAuth((prev) => ({ ...prev, checking: true, serverError: null }));
    try {
      const headers: Record<string, string> = {};
      if (existingToken) {
        headers.Authorization = `Bearer ${existingToken}`;
      }
      const res = await fetch('/api/auth/status', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.includes('application/json')) {
        setAuth({
          checking: false,
          authenticated: false,
          mode: 'env',
          token: null,
          serverError:
            'Authentication server is unreachable. Start RingCut 2D with the Node.js server and configure APP_PASSWORD.',
        });
        return;
      }
      const data = (await res.json()) as {
        mode?: AuthMode;
        authenticated?: boolean;
      };
      const isAuthed = Boolean(data.authenticated && existingToken);
      setAuth({
        checking: false,
        authenticated: isAuthed,
        mode: data.mode ?? 'env',
        token: isAuthed ? existingToken : null,
        serverError: null,
      });
    } catch {
      setAuth({
        checking: false,
        authenticated: false,
        mode: 'env',
        token: null,
        serverError:
          'Unable to reach the authentication server. Verify the server is running and try again.',
      });
    }
  }, []);

  useEffect(() => {
    void checkAuthStatus(null);
  }, [checkAuthStatus]);

  const handleAuthenticated = useCallback(
    (token: string, nextMode: 'env' | 'claimed') => {
      setAuth({
        checking: false,
        authenticated: true,
        mode: nextMode,
        token,
        serverError: null,
      });
    },
    []
  );

  const handleLogout = useCallback(async () => {
    const currentToken = auth.token;
    setAuth((prev) => ({
      ...prev,
      authenticated: false,
      token: null,
    }));
    if (currentToken) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${currentToken}`,
          },
        });
      } catch {
        // Local session state is already cleared
      }
    }
  }, [auth.token]);

  if (auth.checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        Checking workspace access...
      </div>
    );
  }

  if (!auth.authenticated) {
    return (
      <LoginScreen
        mode={auth.mode}
        serverError={auth.serverError}
        onAuthenticated={handleAuthenticated}
        onRetryStatus={() => void checkAuthStatus(null)}
      />
    );
  }

  return <RingCutWorkspace onLogout={() => void handleLogout()} />;
}

interface RingCutWorkspaceProps {
  onLogout: () => void;
}

function RingCutWorkspace({ onLogout }: RingCutWorkspaceProps) {
  const defaultWhitePreset = MACHINE_PRESETS[0];
  const defaultCbPreset = CB_PRESETS[0];

  const [activeMachine, setActiveMachine] = useState<MachineId>('white-mc');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('diagram');

  // White M/C: separate Draft (zero-lag editing) vs Applied (rendered diagrams & 3D)
  const [whiteDraftParams, setWhiteDraftParams] = useState<CncParams>(() => ({
    ...defaultWhitePreset.params,
  }));
  const [whiteAppliedParams, setWhiteAppliedParams] = useState<CncParams>(() => ({
    ...defaultWhitePreset.params,
  }));
  const whiteDraftRef = useRef<CncParams>(whiteDraftParams);
  whiteDraftRef.current = whiteDraftParams;

  const [activeWhitePresetId, setActiveWhitePresetId] = useState<string | null>(
    defaultWhitePreset.id
  );

  // CB machine: separate Draft (zero-lag editing) vs Applied (rendered diagrams & 3D)
  const [cbDraftParams, setCbDraftParams] = useState<CbParams>(() => ({
    ...DEFAULT_CB_PARAMS,
  }));
  const [cbAppliedParams, setCbAppliedParams] = useState<CbParams>(() => ({
    ...DEFAULT_CB_PARAMS,
  }));
  const cbDraftRef = useRef<CbParams>(cbDraftParams);
  cbDraftRef.current = cbDraftParams;

  const [activeCbPresetId, setActiveCbPresetId] = useState<string | null>(
    defaultCbPreset.id
  );

  const [layers, setLayers] = useState<DiagramLayers>({
    showKeel: true,
    showVEdges: true,
    showFacetFill: true,
    showToolPath: false,
    showGrid: true,
  });

  // Only simulate from APPLIED params so typing in textboxes never triggers laggy re-renders
  const whiteSim = useMemo(
    () => simulateRingCuts(whiteAppliedParams),
    [whiteAppliedParams]
  );
  const cbBundle = useMemo(
    () => simulateCbRing(cbAppliedParams),
    [cbAppliedParams]
  );
  const cbSim = cbBundle.sim;
  const cbMeta = cbBundle.meta;

  const whiteHasPendingChanges = useMemo(
    () => !shallowEqual(whiteDraftParams, whiteAppliedParams),
    [whiteDraftParams, whiteAppliedParams]
  );
  const cbHasPendingChanges = useMemo(
    () => !shallowEqual(cbDraftParams, cbAppliedParams),
    [cbDraftParams, cbAppliedParams]
  );

  const activeSim = activeMachine === 'white-mc' ? whiteSim : cbSim;
  const activeProfile =
    MACHINE_PROFILES.find((m) => m.id === activeMachine) ?? MACHINE_PROFILES[0];

  const activeRingSpec: RingRenderSpec = useMemo(() => {
    if (activeMachine === 'white-mc') {
      return {
        ringOuterDiameter: whiteAppliedParams.ringOuterDiameter,
        ringWidth: whiteAppliedParams.ringWidth,
        zDepth: whiteAppliedParams.zDepth,
      };
    }
    const maxDepth = cbAppliedParams.enableSecondRound
      ? Math.max(cbAppliedParams.depthOfCutR3, cbAppliedParams.depthOfCutR3_2)
      : cbAppliedParams.depthOfCutR3;
    return {
      ringOuterDiameter: cbAppliedParams.ringOuterDiameter,
      ringWidth: cbAppliedParams.ringWidth,
      zDepth: maxDepth,
    };
  }, [
    activeMachine,
    whiteAppliedParams.ringOuterDiameter,
    whiteAppliedParams.ringWidth,
    whiteAppliedParams.zDepth,
    cbAppliedParams.ringOuterDiameter,
    cbAppliedParams.ringWidth,
    cbAppliedParams.depthOfCutR3,
    cbAppliedParams.depthOfCutR3_2,
    cbAppliedParams.enableSecondRound,
  ]);

  const [visibleCutCount, setVisibleCutCount] = useState<number>(activeSim.cuts.length);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedCutIndex, setSelectedCutIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!isPlaying) {
      setVisibleCutCount(activeSim.cuts.length);
    } else {
      setVisibleCutCount((prev) => Math.min(prev, activeSim.cuts.length));
    }
  }, [activeSim.cuts.length, isPlaying]);

  useEffect(() => {
    if (!isPlaying) return;
    if (activeSim.cuts.length <= 1) {
      setIsPlaying(false);
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    const cutsPerSec = Math.max(15, activeSim.cuts.length / 4.5);
    let accumulator = visibleCutCount >= activeSim.cuts.length ? 1 : visibleCutCount;
    if (visibleCutCount >= activeSim.cuts.length) {
      setVisibleCutCount(1);
    }

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      accumulator += dt * cutsPerSec;
      const nextCount = Math.min(activeSim.cuts.length, Math.floor(accumulator));
      setVisibleCutCount(nextCount);

      if (nextCount >= activeSim.cuts.length) {
        setIsPlaying(false);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, activeSim.cuts.length]);

  const handleSelectMachine = (machine: MachineId) => {
    if (machine === activeMachine) return;
    setIsPlaying(false);
    setSelectedCutIndex(null);
    setActiveMachine(machine);
    setActiveTab((prev) => {
      if (prev === 'render3d') return 'render3d';
      return machine === 'white-mc' ? 'diagram' : 'cb-diagram';
    });
  };

  // --- White M/C Handlers (Draft editing -> Generate button applies) ---
  const handleChangeWhiteParam = <K extends keyof CncParams>(
    key: K,
    value: CncParams[K]
  ) => {
    setActiveWhitePresetId(null);
    let next: CncParams = { ...whiteDraftRef.current, [key]: value };
    if (
      key === 'numberOfCuts' ||
      key === 'bAxisRpm' ||
      key === 'spindleRpm' ||
      key === 'syncMode'
    ) {
      next = synchronizeSpeeds(next, key);
    }
    whiteDraftRef.current = next;
    setWhiteDraftParams(next);
  };

  const handleGenerateWhite = () => {
    setIsPlaying(false);
    setSelectedCutIndex(null);
    setWhiteAppliedParams({ ...whiteDraftRef.current });
  };

  const handleExportWhiteParams = () => {
    const json = serializeParamsJson(whiteDraftRef.current);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ringcut-white-mc-od${whiteDraftRef.current.ringOuterDiameter.toFixed(1)}-${Math.round(whiteDraftRef.current.numberOfCuts)}cuts.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportWhiteParams = (
    rawJson: string
  ): { ok: true } | { ok: false; error: string } => {
    const result = parseImportedParams(rawJson);
    if (!result.ok) return result;
    setIsPlaying(false);
    setSelectedCutIndex(null);
    setActiveWhitePresetId(null);
    whiteDraftRef.current = result.params;
    setWhiteDraftParams(result.params);
    setWhiteAppliedParams(result.params);
    return { ok: true };
  };

  const handleSelectWhitePreset = (presetId: string) => {
    const found = MACHINE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setIsPlaying(false);
    setSelectedCutIndex(null);
    setActiveWhitePresetId(found.id);
    const next = { ...found.params };
    whiteDraftRef.current = next;
    setWhiteDraftParams(next);
    setWhiteAppliedParams(next);
  };

  const handleResetWhite = () => {
    handleSelectWhitePreset(defaultWhitePreset.id);
  };

  // --- CB Machine Handlers (Draft editing -> Generate button applies) ---
  const handleChangeCbParam = <K extends keyof CbParams>(
    key: K,
    value: CbParams[K]
  ) => {
    setActiveCbPresetId(null);
    const next: CbParams = { ...cbDraftRef.current, [key]: value };
    cbDraftRef.current = next;
    setCbDraftParams(next);
  };

  const handleMirrorRound1ToRound2 = () => {
    setActiveCbPresetId(null);
    const prev = cbDraftRef.current;
    const next: CbParams = {
      ...prev,
      rowGapR2_2: prev.rowGapR2,
      depthOfCutR3_2: prev.depthOfCutR3,
      feedRateR4_2: prev.feedRateR4,
      lineAngleR5_2: -prev.lineAngleR5,
      lineGapR6_2: prev.lineGapR6,
      millingSpeedR10_2: prev.millingSpeedR10,
    };
    cbDraftRef.current = next;
    setCbDraftParams(next);
  };

  const handleGenerateCb = () => {
    setIsPlaying(false);
    setSelectedCutIndex(null);
    setCbAppliedParams({ ...cbDraftRef.current });
  };

  const handleSelectCbPreset = (presetId: string) => {
    const found = CB_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setIsPlaying(false);
    setSelectedCutIndex(null);
    setActiveCbPresetId(found.id);
    const next = { ...found.params };
    cbDraftRef.current = next;
    setCbDraftParams(next);
    setCbAppliedParams(next);
  };

  const handleResetCb = () => {
    handleSelectCbPreset(defaultCbPreset.id);
  };

  const handleExportCbParams = () => {
    const json = serializeCbParamsJson(cbDraftRef.current);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ringcut-cb-r2_${cbDraftRef.current.rowGapR2}-r5_${cbDraftRef.current.lineAngleR5}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCbParams = (
    rawJson: string
  ): { ok: true } | { ok: false; error: string } => {
    const result = parseImportedCbParams(rawJson);
    if (!result.ok) return result;
    setIsPlaying(false);
    setSelectedCutIndex(null);
    setActiveCbPresetId(null);
    cbDraftRef.current = result.params;
    setCbDraftParams(result.params);
    setCbAppliedParams(result.params);
    return { ok: true };
  };

  // --- Shared Playback / Layer / Export Handlers ---
  const handleToggleLayer = (key: keyof DiagramLayers) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleTogglePlay = () => {
    if (!isPlaying && visibleCutCount >= activeSim.cuts.length) {
      setVisibleCutCount(1);
    }
    setIsPlaying((p) => !p);
  };

  const handleScrubCut = (count: number) => {
    setIsPlaying(false);
    setVisibleCutCount(Math.max(1, Math.min(activeSim.cuts.length, count)));
  };

  const handleResetPlayback = () => {
    setIsPlaying(false);
    setVisibleCutCount(activeSim.cuts.length);
  };

  const handleJumpToCut = (index: number) => {
    setSelectedCutIndex(index);
    setActiveTab(activeMachine === 'white-mc' ? 'diagram' : 'cb-diagram');
    if (visibleCutCount < index) {
      setVisibleCutCount(index);
    }
  };

  const handleExportSvg = () => {
    const svgContent =
      activeMachine === 'white-mc'
        ? generateExportSvg(whiteAppliedParams, whiteSim)
        : generateCbExportSvg(cbAppliedParams, cbSim, cbMeta);
    const filename =
      activeMachine === 'white-mc'
        ? `ringcut-white-mc-od${whiteAppliedParams.ringOuterDiameter.toFixed(1)}-${whiteSim.cuts.length}cuts.svg`
        : `ringcut-cb-od${cbAppliedParams.ringOuterDiameter.toFixed(1)}-${cbSim.cuts.length}cuts.svg`;
    const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const navTabs = activeMachine === 'white-mc' ? WHITE_MC_TABS : CB_TABS;
  const primaryWarning =
    activeSim.diagnostics.find((d) => d.level === 'warning') ??
    activeSim.diagnostics[0];

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="h-14 px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-8 shrink-0">
        <button
          type="button"
          onClick={() =>
            setActiveTab(activeMachine === 'white-mc' ? 'diagram' : 'cb-diagram')
          }
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          RingCut 2D
        </button>

        <nav
          aria-label={`${activeProfile.name} workspace views`}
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
        <aside className="w-full lg:w-[360px] xl:w-[380px] shrink-0 bg-slate-50 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col lg:h-full">
          <MachineSwitcher
            activeMachine={activeMachine}
            onSelectMachine={handleSelectMachine}
            onLogout={onLogout}
          />

          {activeMachine === 'white-mc' ? (
            <ParameterSidebar
              params={whiteDraftParams}
              activePresetId={activeWhitePresetId}
              hasPendingChanges={whiteHasPendingChanges}
              onChangeParam={handleChangeWhiteParam}
              onGenerate={handleGenerateWhite}
              onSelectPreset={handleSelectWhitePreset}
              onReset={handleResetWhite}
              onExportParams={handleExportWhiteParams}
              onImportParams={handleImportWhiteParams}
            />
          ) : (
            <CbParameterSidebar
              params={cbDraftParams}
              activePresetId={activeCbPresetId}
              hasPendingChanges={cbHasPendingChanges}
              onChangeParam={handleChangeCbParam}
              onMirrorRound1ToRound2={handleMirrorRound1ToRound2}
              onGenerate={handleGenerateCb}
              onSelectPreset={handleSelectCbPreset}
              onReset={handleResetCb}
              onExportParams={handleExportCbParams}
              onImportParams={handleImportCbParams}
            />
          )}
        </aside>

        {/* Right Primary Stage + Telemetry Strip */}
        <main className="flex-1 min-w-0 flex flex-col min-h-0">
          <div className="flex-1 min-h-0">
            {activeTab === 'render3d' && (
              <Ring3DView
                ringSpec={activeRingSpec}
                sim={activeSim}
                machineId={activeMachine}
                machineName={activeProfile.name}
              />
            )}

            {activeMachine === 'white-mc' && activeTab === 'diagram' && (
              <SurfaceDiagramView
                params={whiteAppliedParams}
                sim={whiteSim}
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
            {activeMachine === 'white-mc' && activeTab === 'axes' && (
              <MachineAxesView
                params={whiteAppliedParams}
                sim={whiteSim}
                visibleCutCount={visibleCutCount}
                isPlaying={isPlaying}
                onTogglePlay={handleTogglePlay}
                onScrubCut={handleScrubCut}
                onResetPlayback={handleResetPlayback}
              />
            )}
            {activeMachine === 'white-mc' && activeTab === 'geometry' && (
              <CutGeometryView
                params={whiteAppliedParams}
                sim={whiteSim}
                selectedCutIndex={selectedCutIndex}
              />
            )}
            {activeMachine === 'white-mc' && activeTab === 'table' && (
              <CutTableView
                sim={whiteSim}
                selectedCutIndex={selectedCutIndex}
                onJumpToCut={handleJumpToCut}
              />
            )}

            {activeMachine === 'cb' &&
              (activeTab === 'cb-diagram' ||
                activeTab === 'cb-axes' ||
                activeTab === 'cb-table') && (
                <CbWorkspaceView
                  tab={activeTab}
                  params={cbAppliedParams}
                  sim={cbSim}
                  meta={cbMeta}
                  layers={layers}
                  onToggleLayer={handleToggleLayer}
                  visibleCutCount={visibleCutCount}
                  isPlaying={isPlaying}
                  onTogglePlay={handleTogglePlay}
                  onScrubCut={handleScrubCut}
                  onResetPlayback={handleResetPlayback}
                  selectedCutIndex={selectedCutIndex}
                  onSelectCut={setSelectedCutIndex}
                  onJumpToCut={handleJumpToCut}
                />
              )}
          </div>

          {/* Bottom Engineering Metrics & Diagnostics Bar */}
          <footer className="bg-white border-t border-slate-200 px-4 py-2.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <dl className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs">
                <div>
                  <dt className="text-[11px] text-slate-500">Machine</dt>
                  <dd className="font-mono font-semibold text-slate-900">
                    {activeProfile.name}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Circumference</dt>
                  <dd className="font-mono tabular-nums font-semibold text-slate-900">
                    {activeSim.circumferenceMm.toFixed(2)}{' '}
                    <span className="font-normal text-slate-500">mm</span>
                  </dd>
                </div>
                {activeMachine === 'white-mc' ? (
                  <>
                    <div>
                      <dt className="text-[11px] text-slate-500">Cut Pitch</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900">
                        {whiteSim.pitchMm.toFixed(3)}{' '}
                        <span className="font-normal text-slate-500">
                          mm · {whiteSim.pitchDeg.toFixed(2)}°
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500">Cut Length (Nominal)</dt>
                      <dd className="font-mono tabular-nums font-semibold text-blue-700">
                        {whiteSim.nominalFlatCutLengthMm.toFixed(3)}{' '}
                        <span className="font-normal text-slate-500">mm</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500">V-Groove Width</dt>
                      <dd className="font-mono tabular-nums font-semibold text-blue-700">
                        {whiteSim.nominalVWidthMm.toFixed(3)}{' '}
                        <span className="font-normal text-slate-500">mm</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500">Cycle Output</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900">
                        {whiteSim.totalCalculatedCuts.toLocaleString()}{' '}
                        <span className="font-normal text-slate-500">
                          cuts · {whiteSim.totalRevolutions.toFixed(2)} rev ·{' '}
                          {whiteSim.cycleDurationSec.toFixed(2)} s
                        </span>
                      </dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <dt className="text-[11px] text-slate-500">Rows (R2)</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900">
                        {cbMeta.rowCount}
                        {cbMeta.round2Enabled ? ` + ${cbMeta.rowCount2}` : ''}{' '}
                        <span className="font-normal text-slate-500">
                          ({cbMeta.round2Enabled ? '2 rounds' : `${cbMeta.cutsPerRow} cuts/row`})
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500">Line Gap (R6)</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900">
                        {cbMeta.effectiveLineGapMm.toFixed(3)}{' '}
                        <span className="font-normal text-slate-500">
                          mm · {cbSim.pitchDeg.toFixed(2)}°
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500">Cut Length / V-Width</dt>
                      <dd className="font-mono tabular-nums font-semibold text-blue-700">
                        {cbMeta.cutLengthMm.toFixed(3)}{' '}
                        <span className="font-normal text-slate-500">/</span>{' '}
                        {cbMeta.vGrooveWidthMm.toFixed(3)}{' '}
                        <span className="font-normal text-slate-500">mm</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500">CB Output</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900">
                        {cbSim.totalCalculatedCuts.toLocaleString()}{' '}
                        <span className="font-normal text-slate-500">
                          cuts · C {cbMeta.cAxisRpm.toFixed(1)} RPM · {cbSim.cycleDurationSec.toFixed(1)} s
                        </span>
                      </dd>
                    </div>
                  </>
                )}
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
