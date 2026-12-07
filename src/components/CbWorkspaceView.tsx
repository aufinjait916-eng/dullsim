import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CbCutMeta,
  CbParams,
  CbTab,
  CutRecord,
  DiagramLayers,
  SimulationResult,
} from '../types/cnc';
import { clamp, degToRad, pointsToSvgString } from '../engine/kinematics';
import { generateCbCutCsv } from '../engine/cbKinematics';

interface CbWorkspaceViewProps {
  tab: Exclude<CbTab, 'render3d'>;
  params: CbParams;
  sim: SimulationResult;
  meta: CbCutMeta;
  layers: DiagramLayers;
  onToggleLayer: (key: keyof DiagramLayers) => void;
  visibleCutCount: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onScrubCut: (count: number) => void;
  onResetPlayback: () => void;
  selectedCutIndex: number | null;
  onSelectCut: (index: number | null) => void;
  onJumpToCut: (index: number) => void;
}

const PAGE_SIZE = 50;

export const CbWorkspaceView: React.FC<CbWorkspaceViewProps> = ({
  tab,
  params,
  sim,
  meta,
  layers,
  onToggleLayer,
  visibleCutCount,
  isPlaying,
  onTogglePlay,
  onScrubCut,
  onResetPlayback,
  selectedCutIndex,
  onSelectCut,
  onJumpToCut,
}) => {
  // Diagram pan/zoom & crosshair probe state
  const [zoom, setZoom] = useState<number>(3.0);
  const [panCenterS, setPanCenterS] = useState<number>(sim.circumferenceMm * 0.5);
  const [isDraggingDetail, setIsDraggingDetail] = useState(false);
  const [isDraggingOverview, setIsDraggingOverview] = useState(false);
  const dragOriginRef = useRef<{ clientX: number; startCenterS: number }>({
    clientX: 0,
    startCenterS: 0,
  });
  const detailSvgRef = useRef<SVGSVGElement | null>(null);
  const overviewSvgRef = useRef<SVGSVGElement | null>(null);

  const [probe, setProbe] = useState<{
    sMm: number;
    xMm: number;
    cDeg: number;
    nearestCut: CutRecord | null;
  } | null>(null);

  // Table search & pagination state
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const visibleCuts = useMemo(
    () => sim.cuts.slice(0, visibleCutCount),
    [sim.cuts, visibleCutCount]
  );

  const windowSpanS = sim.circumferenceMm / zoom;
  const clampedCenterS = clamp(
    panCenterS,
    windowSpanS / 2,
    Math.max(windowSpanS / 2, sim.circumferenceMm - windowSpanS / 2)
  );

  const inspectedCut: CutRecord | null = useMemo(() => {
    if (probe?.nearestCut) return probe.nearestCut;
    if (selectedCutIndex !== null) {
      return sim.cuts[selectedCutIndex - 1] ?? null;
    }
    return visibleCuts[visibleCuts.length - 1] ?? null;
  }, [probe, selectedCutIndex, sim.cuts, visibleCuts]);

  // Overview SVG metrics
  const ovW = 1040;
  const ovMarginL = 56;
  const ovMarginR = 24;
  const ovMarginT = 26;
  const ovMarginB = 26;
  const ovPlotW = ovW - ovMarginL - ovMarginR;
  const ovPlotH = 92;
  const ovH = ovMarginT + ovPlotH + ovMarginB;
  const ovScaleX = ovPlotW / sim.circumferenceMm;
  const ovScaleY = ovPlotH / params.ringWidth;

  // Detail 1:1 SVG metrics
  const detW = 1040;
  const detMarginL = 62;
  const detMarginR = 26;
  const detMarginT = 36;
  const detMarginB = 42;
  const detPlotW = detW - detMarginL - detMarginR;
  const detPlotH = 340;
  const detH = detMarginT + detPlotH + detMarginB;

  const mmToPxX = detPlotW / windowSpanS;
  const trueScale = Math.min(mmToPxX, (detPlotH - 36) / params.ringWidth);
  const detBandH = params.ringWidth * trueScale;
  const detBandTop = detMarginT + (detPlotH - detBandH) / 2;

  const actualSpanS = detPlotW / trueScale;
  const detMinS = clamp(
    clampedCenterS - actualSpanS / 2,
    0,
    Math.max(0, sim.circumferenceMm - actualSpanS)
  );
  const detMaxS = Math.min(sim.circumferenceMm, detMinS + actualSpanS);
  const detBandW = (detMaxS - detMinS) * trueScale;
  const detBandLeft = detMarginL + (detPlotW - detBandW) / 2;

  const detailRenderItems = useMemo(() => {
    const items: { cut: CutRecord; shift: number }[] = [];
    const pad = Math.max(meta.cutLengthMm, meta.vGrooveWidthMm) + 1.5;

    for (const cut of visibleCuts) {
      const shifts = [0];
      if (cut.circumferenceMm < pad) shifts.push(sim.circumferenceMm);
      if (cut.circumferenceMm > sim.circumferenceMm - pad) shifts.push(-sim.circumferenceMm);

      for (const shift of shifts) {
        const sCenter = cut.circumferenceMm + shift;
        if (sCenter >= detMinS - pad && sCenter <= detMaxS + pad) {
          items.push({ cut, shift });
        }
      }
    }
    return items;
  }, [visibleCuts, sim.circumferenceMm, meta.cutLengthMm, meta.vGrooveWidthMm, detMinS, detMaxS]);

  const detailTickStepMm = useMemo(() => {
    const span = detMaxS - detMinS;
    if (span <= 8) return 1;
    if (span <= 18) return 2;
    if (span <= 40) return 5;
    return 10;
  }, [detMaxS, detMinS]);

  const detailTicksMm = useMemo(() => {
    const ticks: number[] = [];
    const first = Math.ceil(detMinS / detailTickStepMm) * detailTickStepMm;
    for (let s = first; s <= detMaxS + 1e-6; s += detailTickStepMm) {
      ticks.push(Number(s.toFixed(3)));
    }
    return ticks;
  }, [detMinS, detMaxS, detailTickStepMm]);

  const widthTickStep = params.ringWidth <= 5 ? 1 : params.ringWidth <= 12 ? 2 : 5;
  const widthTicks = useMemo(() => {
    const set = new Set<number>([0, Number(params.ringWidth.toFixed(2))]);
    for (let x = widthTickStep; x < params.ringWidth; x += widthTickStep) {
      set.add(Number(x.toFixed(2)));
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [params.ringWidth, widthTickStep]);

  const filteredTableCuts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sim.cuts;
    return sim.cuts.filter(
      (c) =>
        String(c.index).includes(q) ||
        `r${c.revolution}`.includes(q) ||
        `row ${c.revolution}`.includes(q) ||
        c.bAngleDeg.toFixed(1).includes(q) ||
        c.xPosMm.toFixed(2).includes(q)
    );
  }, [sim.cuts, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredTableCuts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageCuts = filteredTableCuts.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const handleDetailMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = detailSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * detW;
    const svgY = ((e.clientY - rect.top) / rect.height) * detH;

    if (isDraggingDetail) {
      const dxPx = e.clientX - dragOriginRef.current.clientX;
      const dxSvg = (dxPx / rect.width) * detW;
      const dxMm = dxSvg / trueScale;
      setPanCenterS(
        clamp(dragOriginRef.current.startCenterS - dxMm, 0, sim.circumferenceMm)
      );
      return;
    }

    const sMm = detMinS + (svgX - detBandLeft) / trueScale;
    const xMm = (svgY - detBandTop) / trueScale;

    if (sMm < detMinS || sMm > detMaxS || xMm < -0.5 || xMm > params.ringWidth + 0.5) {
      setProbe(null);
      return;
    }

    const clampedS = clamp(sMm, 0, sim.circumferenceMm);
    const clampedX = clamp(xMm, 0, params.ringWidth);
    const cDeg = (clampedS / sim.circumferenceMm) * 360;

    let nearest: CutRecord | null = null;
    let bestDistSq = Infinity;
    for (const item of detailRenderItems) {
      const ds = item.cut.circumferenceMm + item.shift - clampedS;
      const dx = item.cut.xPosMm - clampedX;
      const d2 = ds * ds + dx * dx;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        nearest = item.cut;
      }
    }

    setProbe({
      sMm: clampedS,
      xMm: clampedX,
      cDeg,
      nearestCut: bestDistSq <= 9 ? nearest : null,
    });
  };

  const handleDetailMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    setIsDraggingDetail(true);
    dragOriginRef.current = {
      clientX: e.clientX,
      startCenterS: clampedCenterS,
    };
  };

  const handleDetailWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setZoom((z) => clamp(Number((z * factor).toFixed(2)), 1, 10));
  };

  const updateOverviewPanFromEvent = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = overviewSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * ovW;
    const sMm = (svgX - ovMarginL) / ovScaleX;
    setPanCenterS(clamp(sMm, 0, sim.circumferenceMm));
  };

  const handleExportCsv = () => {
    const csv = generateCbCutCsv(sim);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ringcut-cb-r2_${params.rowGapR2}-r5_${params.lineAngleR5}-${sim.cuts.length}cuts.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // =========================================================================
  // TAB 1: CB 2D SURFACE DIAGRAM
  // =========================================================================
  if (tab === 'cb-diagram') {
    const layerControls: { key: keyof DiagramLayers; label: string }[] = [
      { key: 'showKeel', label: 'Centerline' },
      { key: 'showVEdges', label: 'V-Edges' },
      { key: 'showFacetFill', label: 'Facet Fill' },
      { key: 'showToolPath', label: 'Row Guides' },
      { key: 'showGrid', label: 'Grid' },
    ];

    return (
      <div className="flex flex-col h-full min-h-0">
        {/* Toolbar */}
        <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 flex-wrap">
            {layerControls.map((ctrl) => (
              <button
                key={ctrl.key}
                type="button"
                onClick={() => onToggleLayer(ctrl.key)}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                  layers[ctrl.key]
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {ctrl.label}
              </button>
            ))}
          </div>

          {/* Playback Controls */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onTogglePlay}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded transition-colors whitespace-nowrap shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Simulate'}</span>
            </button>
            <button
              type="button"
              onClick={onResetPlayback}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors"
              title="Show all CB cuts"
              aria-label="Show all CB cuts"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center gap-2">
              <input
                type="range"
                className="cad-slider w-24 sm:w-32"
                min={1}
                max={Math.max(1, sim.cuts.length)}
                step={1}
                value={visibleCutCount}
                onChange={(e) => onScrubCut(parseInt(e.target.value, 10))}
                aria-label="Scrub CB cut progression"
              />
              <span className="text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                {visibleCutCount}/{sim.cuts.length}
              </span>
            </div>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => clamp(Number((z / 1.35).toFixed(2)), 1, 10))}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-xs font-mono tabular-nums text-slate-700 min-w-[48px] text-center">
              {zoom.toFixed(1)}×
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => clamp(Number((z * 1.35).toFixed(2)), 1, 10))}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPanCenterS(sim.circumferenceMm / 2);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors whitespace-nowrap shrink-0"
              title="Fit full 360° circumference"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Fit</span>
            </button>
          </div>
        </div>

        {/* Drafting Stage */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50 space-y-4">
          {/* 1. Full 360° C-Axis Overview Strip */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs text-slate-700 min-w-0">
                <span className="font-semibold text-slate-900 whitespace-nowrap">
                  CB Full 360° Unrolled Ring Surface
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-500 truncate">
                  {meta.rowCount} rows (R2 {params.rowGapR2.toFixed(2)} mm) · {meta.cutsPerRow} cuts/row (R6 {params.lineGapR6.toFixed(2)} mm) · R5 {params.lineAngleR5}°
                </span>
              </div>
              <span className="text-[11px] text-slate-500 hidden sm:inline whitespace-nowrap">
                Click or drag band to pan magnified view
              </span>
            </div>

            <div className="p-2 select-none">
              <svg
                ref={overviewSvgRef}
                viewBox={`0 0 ${ovW} ${ovH}`}
                className="w-full h-auto block cursor-ew-resize"
                onMouseDown={(e) => {
                  setIsDraggingOverview(true);
                  updateOverviewPanFromEvent(e);
                }}
                onMouseMove={(e) => {
                  if (isDraggingOverview) updateOverviewPanFromEvent(e);
                }}
                onMouseUp={() => setIsDraggingOverview(false)}
                onMouseLeave={() => setIsDraggingOverview(false)}
              >
                <defs>
                  <clipPath id="cb-overview-clip">
                    <rect x={ovMarginL} y={ovMarginT} width={ovPlotW} height={ovPlotH} />
                  </clipPath>
                </defs>

                <rect
                  x={ovMarginL}
                  y={ovMarginT}
                  width={ovPlotW}
                  height={ovPlotH}
                  fill="#f8fafc"
                />

                {layers.showGrid &&
                  [0, 45, 90, 135, 180, 225, 270, 315, 360].map((deg) => {
                    const gx = ovMarginL + (deg / 360) * ovPlotW;
                    return (
                      <g key={deg}>
                        <line
                          x1={gx}
                          y1={ovMarginT}
                          x2={gx}
                          y2={ovMarginT + ovPlotH}
                          stroke="#e2e8f0"
                          strokeWidth={1}
                        />
                        <text
                          x={gx}
                          y={ovMarginT - 8}
                          textAnchor="middle"
                          className="fill-slate-500 font-mono text-[10px]"
                        >
                          {deg}°
                        </text>
                        <text
                          x={gx}
                          y={ovMarginT + ovPlotH + 15}
                          textAnchor="middle"
                          className="fill-slate-400 font-mono text-[10px]"
                        >
                          {((deg / 360) * sim.circumferenceMm).toFixed(1)}
                        </text>
                      </g>
                    );
                  })}

                <text
                  x={ovMarginL - 8}
                  y={ovMarginT + 8}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  0.0
                </text>
                <text
                  x={ovMarginL - 8}
                  y={ovMarginT + ovPlotH}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  {params.ringWidth.toFixed(1)}
                </text>
                <text
                  x={14}
                  y={ovMarginT + ovPlotH / 2}
                  textAnchor="middle"
                  transform={`rotate(-90 14 ${ovMarginT + ovPlotH / 2})`}
                  className="fill-slate-400 font-mono text-[9px]"
                >
                  Width
                </text>

                <g clipPath="url(#cb-overview-clip)">
                  {layers.showToolPath &&
                    meta.rowPositionsMm.map((rowX, idx) => (
                      <line
                        key={`ov-row-${idx}`}
                        x1={ovMarginL}
                        y1={ovMarginT + rowX * ovScaleY}
                        x2={ovMarginL + ovPlotW}
                        y2={ovMarginT + rowX * ovScaleY}
                        stroke="#d97706"
                        strokeWidth={0.8}
                        strokeDasharray="3 2"
                      />
                    ))}

                  {layers.showToolPath &&
                    meta.rowPositionsMm2.map((rowX, idx) => (
                      <line
                        key={`ov-row2-${idx}`}
                        x1={ovMarginL}
                        y1={ovMarginT + rowX * ovScaleY}
                        x2={ovMarginL + ovPlotW}
                        y2={ovMarginT + rowX * ovScaleY}
                        stroke="#0d9488"
                        strokeWidth={0.8}
                        strokeDasharray="2 2"
                      />
                    ))}

                  {visibleCuts.map((cut) => {
                    const isActive = inspectedCut?.index === cut.index;
                    const isR2 = cut.cycle === 2;
                    const x1 = ovMarginL + cut.keelStart.s * ovScaleX;
                    const y1 = ovMarginT + cut.keelStart.x * ovScaleY;
                    const x2 = ovMarginL + cut.keelEnd.s * ovScaleX;
                    const y2 = ovMarginT + cut.keelEnd.x * ovScaleY;

                    return (
                      <g key={cut.index}>
                        {(layers.showFacetFill || layers.showVEdges) && (
                          <polygon
                            points={pointsToSvgString(
                              cut.polygon,
                              ovScaleX,
                              ovScaleY,
                              ovMarginL,
                              ovMarginT
                            )}
                            fill={
                              layers.showFacetFill
                                ? isActive
                                  ? 'rgba(37, 99, 235, 0.35)'
                                  : isR2
                                    ? 'rgba(13, 148, 136, 0.11)'
                                    : 'rgba(37, 99, 235, 0.10)'
                                : 'none'
                            }
                            stroke={layers.showVEdges ? (isR2 ? '#0f766e' : '#64748b') : 'none'}
                            strokeWidth={0.5}
                          />
                        )}
                        {layers.showKeel && (
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke={isActive ? '#1d4ed8' : isR2 ? '#0f766e' : '#0f172a'}
                            strokeWidth={isActive ? 1.8 : 0.85}
                          />
                        )}
                      </g>
                    );
                  })}
                </g>

                <rect
                  x={ovMarginL}
                  y={ovMarginT}
                  width={ovPlotW}
                  height={ovPlotH}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth={1.25}
                />

                <rect
                  x={ovMarginL + detMinS * ovScaleX}
                  y={ovMarginT - 2}
                  width={Math.max(8, (detMaxS - detMinS) * ovScaleX)}
                  height={ovPlotH + 4}
                  fill="rgba(37, 99, 235, 0.08)"
                  stroke="#1d4ed8"
                  strokeWidth={1.5}
                />
              </svg>
            </div>
          </div>

          {/* 2. Magnified 1:1 CB Cut Line Diagram */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs flex-wrap">
                <span className="font-semibold text-slate-900">
                  CB 2D Cut Line Diagram (1:1 True Geometry)
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-500">
                  Window {detMinS.toFixed(2)} – {detMaxS.toFixed(2)} mm ({((detMinS / sim.circumferenceMm) * 360).toFixed(1)}° – {((detMaxS / sim.circumferenceMm) * 360).toFixed(1)}°)
                </span>
                {meta.round2Enabled && (
                  <>
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] text-slate-800">Rd1 Dark</span>
                    <span className="text-slate-300">/</span>
                    <span className="font-mono text-[11px] text-teal-700 font-medium">Rd2 Teal</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
                {probe ? (
                  <>
                    <span>C {probe.cDeg.toFixed(1)}°</span>
                    <span className="text-slate-300">/</span>
                    <span>S {probe.sMm.toFixed(2)} mm</span>
                    <span className="text-slate-300">/</span>
                    <span>W {probe.xMm.toFixed(2)} mm</span>
                  </>
                ) : (
                  <span className="text-slate-400 font-sans">
                    Hover to inspect cuts · Drag to pan · Scroll to zoom
                  </span>
                )}
              </div>
            </div>

            <div className="p-2 relative select-none">
              <svg
                ref={detailSvgRef}
                viewBox={`0 0 ${detW} ${detH}`}
                className={`w-full h-auto block ${isDraggingDetail ? 'cursor-grabbing' : 'cursor-crosshair'}`}
                onMouseMove={handleDetailMouseMove}
                onMouseDown={handleDetailMouseDown}
                onMouseUp={() => setIsDraggingDetail(false)}
                onMouseLeave={() => {
                  setIsDraggingDetail(false);
                  setProbe(null);
                }}
                onWheel={handleDetailWheel}
                onClick={() => {
                  if (probe?.nearestCut) {
                    onSelectCut(probe.nearestCut.index);
                  }
                }}
              >
                <defs>
                  <clipPath id="cb-detail-clip">
                    <rect x={detBandLeft} y={detBandTop} width={detBandW} height={detBandH} />
                  </clipPath>
                </defs>

                <rect x={0} y={0} width={detW} height={detH} fill="#ffffff" />
                <rect x={detBandLeft} y={detBandTop} width={detBandW} height={detBandH} fill="#f8fafc" />

                {layers.showGrid && (
                  <g>
                    {detailTicksMm.map((s) => {
                      const gx = detBandLeft + (s - detMinS) * trueScale;
                      const deg = (s / sim.circumferenceMm) * 360;
                      return (
                        <g key={s}>
                          <line
                            x1={gx}
                            y1={detBandTop}
                            x2={gx}
                            y2={detBandTop + detBandH}
                            stroke="#e2e8f0"
                            strokeWidth={1}
                          />
                          <line
                            x1={gx}
                            y1={detBandTop - 5}
                            x2={gx}
                            y2={detBandTop}
                            stroke="#94a3b8"
                            strokeWidth={1}
                          />
                          <text
                            x={gx}
                            y={detBandTop - 10}
                            textAnchor="middle"
                            className="fill-slate-500 font-mono text-[10px]"
                          >
                            {deg.toFixed(1)}°
                          </text>
                          <line
                            x1={gx}
                            y1={detBandTop + detBandH}
                            x2={gx}
                            y2={detBandTop + detBandH + 5}
                            stroke="#94a3b8"
                            strokeWidth={1}
                          />
                          <text
                            x={gx}
                            y={detBandTop + detBandH + 18}
                            textAnchor="middle"
                            className="fill-slate-600 font-mono text-[10px]"
                          >
                            {s.toFixed(1)} mm
                          </text>
                        </g>
                      );
                    })}

                    {widthTicks.map((xVal) => {
                      const gy = detBandTop + xVal * trueScale;
                      const isEdge =
                        Math.abs(xVal) < 0.001 || Math.abs(xVal - params.ringWidth) < 0.01;
                      return (
                        <g key={xVal}>
                          <line
                            x1={detBandLeft}
                            y1={gy}
                            x2={detBandLeft + detBandW}
                            y2={gy}
                            stroke={isEdge ? '#94a3b8' : '#e2e8f0'}
                            strokeWidth={1}
                          />
                          <text
                            x={detBandLeft - 9}
                            y={gy + 3.5}
                            textAnchor="end"
                            className={`font-mono text-[10px] ${
                              isEdge ? 'fill-slate-900 font-semibold' : 'fill-slate-500'
                            }`}
                          >
                            {xVal.toFixed(1)}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                )}

                <text
                  x={16}
                  y={detBandTop + detBandH / 2}
                  textAnchor="middle"
                  transform={`rotate(-90 16 ${detBandTop + detBandH / 2})`}
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  RING WIDTH — R2 ROWS (mm)
                </text>
                <text
                  x={detBandLeft + detBandW / 2}
                  y={detH - 6}
                  textAnchor="middle"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  C-AXIS RING CIRCUMFERENCE — R6 LINE GAP (mm / deg)
                </text>

                {/* Row Guide Lines spaced by R2 */}
                {layers.showToolPath && (
                  <g clipPath="url(#cb-detail-clip)">
                    {meta.rowPositionsMm.map((rowX, rIdx) => {
                      const gy = detBandTop + rowX * trueScale;
                      return (
                        <g key={`row-guide-${rIdx}`}>
                          <line
                            x1={detBandLeft}
                            y1={gy}
                            x2={detBandLeft + detBandW}
                            y2={gy}
                            stroke="#d97706"
                            strokeWidth={0.95}
                            strokeDasharray="5 3"
                          />
                          <text
                            x={detBandLeft + 6}
                            y={gy - 3}
                            className="fill-amber-700 font-mono text-[9px] font-medium"
                          >
                            Row {rIdx + 1} ({rowX.toFixed(2)} mm)
                          </text>
                        </g>
                      );
                    })}
                  </g>
                )}

                {/* Rendered Cuts */}
                <g clipPath="url(#cb-detail-clip)">
                  {detailRenderItems.map(({ cut, shift }) => {
                    const isInspected = inspectedCut?.index === cut.index;
                    const isR2 = cut.cycle === 2;
                    const x1 = detBandLeft + (cut.keelStart.s + shift - detMinS) * trueScale;
                    const y1 = detBandTop + cut.keelStart.x * trueScale;
                    const x2 = detBandLeft + (cut.keelEnd.s + shift - detMinS) * trueScale;
                    const y2 = detBandTop + cut.keelEnd.x * trueScale;
                    const cx = detBandLeft + (cut.circumferenceMm + shift - detMinS) * trueScale;
                    const cy = detBandTop + cut.xPosMm * trueScale;

                    const polyStr = pointsToSvgString(
                      cut.polygon,
                      trueScale,
                      trueScale,
                      detBandLeft - detMinS * trueScale,
                      detBandTop,
                      shift
                    );

                    return (
                      <g key={`${cut.index}-${shift}`}>
                        {(layers.showFacetFill || layers.showVEdges) && (
                          <polygon
                            points={polyStr}
                            fill={
                              layers.showFacetFill
                                ? isInspected
                                  ? 'rgba(29, 78, 216, 0.24)'
                                  : isR2
                                    ? 'rgba(13, 148, 136, 0.10)'
                                    : 'rgba(37, 99, 235, 0.09)'
                                : 'none'
                            }
                            stroke={
                              layers.showVEdges
                                ? isInspected
                                  ? '#1d4ed8'
                                  : isR2
                                    ? '#0f766e'
                                    : '#475569'
                                : 'none'
                            }
                            strokeWidth={isInspected ? 1.5 : 0.85}
                          />
                        )}
                        {layers.showKeel && (
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke={isInspected ? '#1d4ed8' : isR2 ? '#0f766e' : '#0f172a'}
                            strokeWidth={isInspected ? 2.1 : 1.15}
                            strokeLinecap="round"
                          />
                        )}
                        {isInspected && (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={3.5}
                            fill="#1d4ed8"
                            stroke="#ffffff"
                            strokeWidth={1.2}
                          />
                        )}
                      </g>
                    );
                  })}
                </g>

                <rect
                  x={detBandLeft}
                  y={detBandTop}
                  width={detBandW}
                  height={detBandH}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth={1.5}
                />

                {probe && (
                  <g pointerEvents="none">
                    <line
                      x1={detBandLeft + (probe.sMm - detMinS) * trueScale}
                      y1={detBandTop}
                      x2={detBandLeft + (probe.sMm - detMinS) * trueScale}
                      y2={detBandTop + detBandH}
                      stroke="#2563eb"
                      strokeWidth={0.85}
                      strokeDasharray="3 3"
                    />
                    <line
                      x1={detBandLeft}
                      y1={detBandTop + probe.xMm * trueScale}
                      x2={detBandLeft + detBandW}
                      y2={detBandTop + probe.xMm * trueScale}
                      stroke="#2563eb"
                      strokeWidth={0.85}
                      strokeDasharray="3 3"
                    />
                  </g>
                )}

                {/* True-Scale Reference Bar */}
                <g transform={`translate(${detBandLeft + detBandW - 96}, ${detBandTop + detBandH + 24})`}>
                  <line
                    x1={0}
                    y1={6}
                    x2={Math.min(84, (trueScale >= 25 ? 1 : 5) * trueScale)}
                    y2={6}
                    stroke="#0f172a"
                    strokeWidth={1.5}
                  />
                  <line x1={0} y1={2} x2={0} y2={10} stroke="#0f172a" strokeWidth={1.2} />
                  <line
                    x1={Math.min(84, (trueScale >= 25 ? 1 : 5) * trueScale)}
                    y1={2}
                    x2={Math.min(84, (trueScale >= 25 ? 1 : 5) * trueScale)}
                    y2={10}
                    stroke="#0f172a"
                    strokeWidth={1.2}
                  />
                  <text
                    x={Math.min(84, (trueScale >= 25 ? 1 : 5) * trueScale) / 2}
                    y={18}
                    textAnchor="middle"
                    className="fill-slate-600 font-mono text-[9px]"
                  >
                    {trueScale >= 25 ? '1.0 mm' : '5.0 mm'} (1:1)
                  </text>
                </g>
              </svg>
            </div>

            {inspectedCut && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-xs">
                <div className="flex items-center gap-2 font-medium text-slate-900">
                  <span>Inspected Cut #{inspectedCut.index}</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className={`font-mono ${inspectedCut.cycle === 2 ? 'text-teal-700 font-semibold' : 'text-slate-600'}`}>
                    Round {inspectedCut.cycle}
                  </span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-mono text-slate-600">
                    Row {inspectedCut.revolution}
                  </span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    t = {inspectedCut.timeSec.toFixed(3)} s
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums text-slate-700">
                  <span>C: {inspectedCut.bAngleDeg.toFixed(2)}°</span>
                  <span>W: {inspectedCut.xPosMm.toFixed(2)} mm</span>
                  <span>R5: {inspectedCut.cAngleDeg.toFixed(1)}°</span>
                  <span>R3: {inspectedCut.effectiveDepthMm.toFixed(3)} mm</span>
                  <span className="text-blue-700 font-medium">
                    L: {inspectedCut.cutLengthMm.toFixed(3)} mm
                  </span>
                  <span className="text-blue-700 font-medium">
                    V-W: {inspectedCut.cutWidthTotalMm.toFixed(3)} mm
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TAB 2: CB MACHINE AXES & R-PARAMETER SCHEMATIC
  // =========================================================================
  if (tab === 'cb-axes') {
    const activeCut = visibleCuts[visibleCuts.length - 1] ?? sim.cuts[0] ?? null;
    const activeCAngle = activeCut ? activeCut.bAngleDeg : 0;
    const activeRow = activeCut ? activeCut.revolution : 1;
    const activeXMm = activeCut ? activeCut.xPosMm : params.ringWidth / 2;

    const cRad = degToRad(activeCAngle);
    const r5Rad = degToRad(params.lineAngleR5);

    return (
      <div className="flex flex-col h-full min-h-0">
        {/* Playback Strip */}
        <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <span className="font-semibold text-slate-900">CB Machine Kinematics</span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-500">
              C-Axis {activeCAngle.toFixed(1)}° · Row {activeRow}/{meta.rowCount} · R10 {params.millingSpeedR10} RPM
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onTogglePlay}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded transition-colors whitespace-nowrap shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Simulate'}</span>
            </button>
            <button
              type="button"
              onClick={onResetPlayback}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors"
              title="Reset playback"
              aria-label="Reset playback"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              className="cad-slider w-28 sm:w-40"
              min={1}
              max={Math.max(1, sim.cuts.length)}
              step={1}
              value={visibleCutCount}
              onChange={(e) => onScrubCut(parseInt(e.target.value, 10))}
              aria-label="Scrub CB kinematics"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50 space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            {/* View 1: C-Axis Ring Clamp & Z-Axis Milling Spindle */}
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 text-xs flex items-center justify-between">
                <span className="font-semibold text-slate-900">C-Axis Clamp &amp; Z Depth (R3)</span>
                <span className="font-mono text-slate-500">R4 · R10</span>
              </div>
              <div className="p-3">
                <svg viewBox="0 0 320 250" className="w-full h-auto block">
                  <rect width="320" height="250" fill="#ffffff" />
                  {/* Milling spindle overhead */}
                  <rect x="136" y="16" width="48" height="36" rx="3" fill="#f1f5f9" stroke="#334155" strokeWidth="1.5" />
                  <text x="160" y="38" textAnchor="middle" className="fill-slate-700 font-mono text-[10px]">
                    R10 {params.millingSpeedR10}
                  </text>
                  {/* V-tool plunging by R3 */}
                  <polygon
                    points={`148,52 172,52 160,${74 + Math.min(18, params.depthOfCutR3 * 24)}`}
                    fill="#dbeafe"
                    stroke="#1d4ed8"
                    strokeWidth="1.5"
                  />
                  {/* Z depth arrow */}
                  <line x1="205" y1="54" x2="205" y2="86" stroke="#1d4ed8" strokeWidth="1.2" />
                  <text x="212" y="74" className="fill-blue-700 font-mono text-[10px]">
                    Z = R3 ({params.depthOfCutR3.toFixed(2)} mm)
                  </text>

                  {/* Ring clamped on C-axis center */}
                  <circle cx="160" cy="152" r="68" fill="#fef9c3" stroke="#b45309" strokeWidth="2" />
                  <circle cx="160" cy="152" r="46" fill="#ffffff" stroke="#b45309" strokeWidth="1.5" />
                  {/* Center chuck cross */}
                  <line x1="146" y1="152" x2="174" y2="152" stroke="#64748b" strokeWidth="1" strokeDasharray="3 2" />
                  <line x1="160" y1="138" x2="160" y2="166" stroke="#64748b" strokeWidth="1" strokeDasharray="3 2" />
                  <circle cx="160" cy="152" r="3" fill="#0f172a" />

                  {/* Rotating C-axis reference marker */}
                  <line
                    x1="160"
                    y1="152"
                    x2={160 + Math.sin(cRad) * 68}
                    y2={152 - Math.cos(cRad) * 68}
                    stroke="#0f766e"
                    strokeWidth="1.8"
                  />
                  <circle
                    cx={160 + Math.sin(cRad) * 68}
                    cy={152 - Math.cos(cRad) * 68}
                    r="3.5"
                    fill="#0f766e"
                  />

                  <text x="160" y="238" textAnchor="middle" className="fill-slate-600 font-mono text-[10px]">
                    C-Axis Clamp · Feed R4 = {params.feedRateR4.toFixed(2)} mm/rev
                  </text>
                </svg>
              </div>
            </div>

            {/* View 2: Width & Row Gap (R2) Step Schematic */}
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 text-xs flex items-center justify-between">
                <span className="font-semibold text-slate-900">Ring Width &amp; Row Gap (R2)</span>
                <span className="font-mono text-slate-500">{meta.rowCount} rows</span>
              </div>
              <div className="p-3">
                <svg viewBox="0 0 320 250" className="w-full h-auto block">
                  <rect width="320" height="250" fill="#ffffff" />
                  {/* Ring side profile rectangle */}
                  <rect x="60" y="96" width="200" height="96" rx="4" fill="#fef9c3" stroke="#b45309" strokeWidth="1.8" />
                  {/* Row lines across width */}
                  {meta.rowPositionsMm.map((rowX, idx) => {
                    const rx = 60 + (rowX / params.ringWidth) * 200;
                    const isCur = idx + 1 === activeRow;
                    return (
                      <g key={idx}>
                        <line
                          x1={rx}
                          y1="96"
                          x2={rx}
                          y2="192"
                          stroke={isCur ? '#1d4ed8' : '#b45309'}
                          strokeWidth={isCur ? 2 : 1}
                          strokeDasharray={isCur ? undefined : '4 3'}
                        />
                        {idx < 6 && (
                          <text
                            x={rx}
                            y="208"
                            textAnchor="middle"
                            className={`font-mono text-[9px] ${isCur ? 'fill-blue-700 font-semibold' : 'fill-slate-500'}`}
                          >
                            {idx + 1}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Active tool marker over active row */}
                  {(() => {
                    const tx = 60 + (activeXMm / params.ringWidth) * 200;
                    return (
                      <g>
                        <rect x={tx - 10} y="34" width="20" height="34" rx="2" fill="#f1f5f9" stroke="#334155" strokeWidth="1.2" />
                        <polygon points={`${tx - 7},68 ${tx + 7},68 ${tx},96`} fill="#dbeafe" stroke="#1d4ed8" strokeWidth="1.4" />
                      </g>
                    );
                  })()}

                  {/* Width dimension */}
                  <line x1="60" y1="224" x2="260" y2="224" stroke="#334155" strokeWidth="1" />
                  <text x="160" y="238" textAnchor="middle" className="fill-slate-600 font-mono text-[10px]">
                    Width = {params.ringWidth.toFixed(1)} mm · Row Gap R2 = {params.rowGapR2.toFixed(2)} mm
                  </text>
                </svg>
              </div>
            </div>

            {/* View 3: Line Angle (R5) & Line Gap (R6) Vector Geometry */}
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 text-xs flex items-center justify-between">
                <span className="font-semibold text-slate-900">Line Angle (R5) &amp; Line Gap (R6)</span>
                <span className="font-mono text-slate-500">{params.lineAngleR5}°</span>
              </div>
              <div className="p-3">
                <svg viewBox="0 0 320 250" className="w-full h-auto block">
                  <rect width="320" height="250" fill="#ffffff" />
                  <rect x="28" y="34" width="264" height="170" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.2" />

                  {/* Two schematic rows showing R2 vertical gap and R6 horizontal gap */}
                  {[84, 154].map((ry, rIdx) => (
                    <g key={ry}>
                      <line x1="28" y1={ry} x2="292" y2={ry} stroke="#e2e8f0" strokeDasharray="4 3" />
                      {[90, 160, 230].map((cx, cIdx) => {
                        const shift = rIdx === 1 ? clamp(Math.tan(r5Rad) * 28, -32, 32) : 0;
                        const x0 = cx + shift;
                        const dx = Math.sin(r5Rad) * 22;
                        const dy = Math.cos(r5Rad) * 22;
                        return (
                          <line
                            key={cIdx}
                            x1={x0 - dx}
                            y1={ry - dy}
                            x2={x0 + dx}
                            y2={ry + dy}
                            stroke={cIdx === 1 && rIdx === 0 ? '#1d4ed8' : '#0f172a'}
                            strokeWidth={cIdx === 1 && rIdx === 0 ? 2.4 : 1.8}
                            strokeLinecap="round"
                          />
                        );
                      })}
                    </g>
                  ))}

                  {/* Vertical reference line at center cut showing R5 angle */}
                  <line x1="160" y1="48" x2="160" y2="120" stroke="#94a3b8" strokeWidth="1" strokeDasharray="3 2" />
                  <text x="172" y="58" className="fill-blue-700 font-mono text-[10px] font-semibold">
                    R5 = {params.lineAngleR5.toFixed(1)}°
                  </text>

                  {/* R6 horizontal callout */}
                  <line x1="90" y1="186" x2="160" y2="186" stroke="#0f766e" strokeWidth="1.2" />
                  <text x="125" y="198" textAnchor="middle" className="fill-teal-700 font-mono text-[10px]">
                    R6 = {params.lineGapR6.toFixed(2)} mm
                  </text>

                  {/* R2 vertical callout */}
                  <line x1="46" y1="84" x2="46" y2="154" stroke="#d97706" strokeWidth="1.2" />
                  <text x="52" y="122" className="fill-amber-700 font-mono text-[10px]">
                    R2 = {params.rowGapR2.toFixed(2)}
                  </text>

                  <text x="160" y="232" textAnchor="middle" className="fill-slate-600 font-mono text-[10px]">
                    {meta.cutsPerRow} cuts/row · {meta.rowCount} rows = {sim.totalCalculatedCuts.toLocaleString()} total cuts
                  </text>
                </svg>
              </div>
            </div>
          </div>

          {/* CB R-Parameter & Calculated Kinematics Summary Table */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-900">
              CB R-Parameter &amp; Kinematic Readout
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-xs">
              <div className="p-3.5">
                <div className="text-[11px] font-mono text-blue-700 font-semibold">R2 · Row Gap</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
                  {params.rowGapR2.toFixed(2)} mm
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{meta.rowCount} rows across width</div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] font-mono text-blue-700 font-semibold">R3 · Depth of Cut</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
                  {params.depthOfCutR3.toFixed(3)} mm
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">V-width {meta.vGrooveWidthMm.toFixed(3)} mm</div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] font-mono text-blue-700 font-semibold">R4 · Feed Rate</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
                  {params.feedRateR4.toFixed(2)} mm/rev
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">C-axis {meta.cAxisRpm.toFixed(1)} RPM</div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] font-mono text-blue-700 font-semibold">R5 · Line Angle</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
                  {params.lineAngleR5.toFixed(1)}°
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Cut len {meta.cutLengthMm.toFixed(3)} mm</div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] font-mono text-blue-700 font-semibold">R6 · Line Gap</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
                  {params.lineGapR6.toFixed(2)} mm
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{meta.cutsPerRow} cuts / 360°</div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] font-mono text-blue-700 font-semibold">R10 · Milling Speed</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
                  {params.millingSpeedR10.toLocaleString()} RPM
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{meta.surfaceSpeedMpm.toFixed(0)} m/min surface</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TAB 3: CB CUT SCHEDULE TABLE
  // =========================================================================
  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by cut #, row, C angle, width..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600 focus:border-blue-600"
          />
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Showing {filteredTableCuts.length.toLocaleString()} of {sim.cuts.length.toLocaleString()} cuts
          </span>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-white">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-2.5 px-3 text-left font-semibold">Cut #</th>
              <th className="py-2.5 px-3 text-left font-semibold">Round</th>
              <th className="py-2.5 px-3 text-left font-semibold">Row</th>
              <th className="py-2.5 px-3 text-right font-semibold">C-Axis (°)</th>
              <th className="py-2.5 px-3 text-right font-semibold">Circ. S (mm)</th>
              <th className="py-2.5 px-3 text-right font-semibold">Width X (mm)</th>
              <th className="py-2.5 px-3 text-right font-semibold">R5 Angle (°)</th>
              <th className="py-2.5 px-3 text-right font-semibold">R3 Depth (mm)</th>
              <th className="py-2.5 px-3 text-right font-semibold">Length (mm)</th>
              <th className="py-2.5 px-3 text-right font-semibold">V-Width (mm)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
            {pageCuts.map((c) => {
              const isSelected = selectedCutIndex === c.index;
              return (
                <tr
                  key={c.index}
                  onClick={() => onJumpToCut(c.index)}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-blue-50 text-blue-900'
                      : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <td className="py-2 px-3 font-semibold text-slate-900">#{c.index}</td>
                  <td className={`py-2 px-3 font-semibold ${c.cycle === 2 ? 'text-teal-700' : 'text-slate-600'}`}>
                    Rd{c.cycle}
                  </td>
                  <td className="py-2 px-3 text-slate-600">Row {c.revolution}</td>
                  <td className="py-2 px-3 text-right">{c.bAngleDeg.toFixed(2)}°</td>
                  <td className="py-2 px-3 text-right">{c.circumferenceMm.toFixed(3)}</td>
                  <td className="py-2 px-3 text-right">{c.xPosMm.toFixed(3)}</td>
                  <td className="py-2 px-3 text-right">{c.cAngleDeg.toFixed(1)}°</td>
                  <td className="py-2 px-3 text-right">{c.effectiveDepthMm.toFixed(3)}</td>
                  <td className="py-2 px-3 text-right text-blue-700">{c.cutLengthMm.toFixed(3)}</td>
                  <td className="py-2 px-3 text-right text-blue-700">{c.cutWidthTotalMm.toFixed(3)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar */}
      <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
        <span className="font-mono tabular-nums text-slate-500">
          Page {safePage} of {totalPages}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
};
