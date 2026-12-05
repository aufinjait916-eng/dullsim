import React, { useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CncParams, CutRecord, DiagramLayers, SimulationResult } from '../types/cnc';
import { clamp, pointsToSvgString } from '../engine/kinematics';

interface SurfaceDiagramViewProps {
  params: CncParams;
  sim: SimulationResult;
  layers: DiagramLayers;
  onToggleLayer: (key: keyof DiagramLayers) => void;
  visibleCutCount: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onScrubCut: (count: number) => void;
  onResetPlayback: () => void;
  selectedCutIndex: number | null;
  onSelectCut: (index: number | null) => void;
}

export const SurfaceDiagramView: React.FC<SurfaceDiagramViewProps> = ({
  params,
  sim,
  layers,
  onToggleLayer,
  visibleCutCount,
  isPlaying,
  onTogglePlay,
  onScrubCut,
  onResetPlayback,
  selectedCutIndex,
  onSelectCut,
}) => {
  // Magnified detail viewport window in mm along the circumference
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
    bDeg: number;
    nearestCut: CutRecord | null;
  } | null>(null);

  const visibleCuts = useMemo(
    () => sim.cuts.slice(0, visibleCutCount),
    [sim.cuts, visibleCutCount]
  );

  // Ensure panCenterS stays within ring circumference
  const windowSpanS = sim.circumferenceMm / zoom;
  const clampedCenterS = clamp(
    panCenterS,
    windowSpanS / 2,
    Math.max(windowSpanS / 2, sim.circumferenceMm - windowSpanS / 2)
  );
  const viewMinS = clampedCenterS - windowSpanS / 2;
  const viewMaxS = clampedCenterS + windowSpanS / 2;

  // Active cut to inspect (selected, hovered, or latest animated cut)
  const inspectedCut: CutRecord | null = useMemo(() => {
    if (probe?.nearestCut) return probe.nearestCut;
    if (selectedCutIndex !== null) {
      return sim.cuts[selectedCutIndex - 1] ?? null;
    }
    return visibleCuts[visibleCuts.length - 1] ?? null;
  }, [probe, selectedCutIndex, sim.cuts, visibleCuts]);

  // --- Geometry constants for FULL 360° OVERVIEW SVG ---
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

  // --- Geometry constants for MAGNIFIED TRUE 1:1 DETAIL SVG ---
  const detW = 1040;
  const detMarginL = 62;
  const detMarginR = 26;
  const detMarginT = 36;
  const detMarginB = 42;
  const detPlotW = detW - detMarginL - detMarginR;
  const detPlotH = 340;
  const detH = detMarginT + detPlotH + detMarginB;

  // Vertical X-axis display bounds: always frame [0, ringWidth] plus overtravel when X moves outside
  const xTravelMin = Math.min(0, params.xStart, params.xEnd);
  const xTravelMax = Math.max(params.ringWidth, params.xStart, params.xEnd);
  const hasOvertravel =
    xTravelMin < -0.001 || xTravelMax > params.ringWidth + 0.001;
  const overtravelPad = hasOvertravel ? 0.6 : 0;
  const displayMinX = hasOvertravel
    ? Math.max(-params.ringWidth * 2.5, xTravelMin - overtravelPad)
    : 0;
  const displayMaxX = hasOvertravel
    ? Math.min(params.ringWidth * 3.5, xTravelMax + overtravelPad)
    : params.ringWidth;
  const displaySpanX = Math.max(0.5, displayMaxX - displayMinX);

  // True 1:1 millimeter scale inside detail canvas (or fitted vertically if span is wide)
  const mmToPxX = detPlotW / windowSpanS;
  const trueScale = Math.min(mmToPxX, (detPlotH - 36) / displaySpanX);
  const detViewH = displaySpanX * trueScale;
  const detViewTop = detMarginT + (detPlotH - detViewH) / 2;
  // Physical ring outer surface [0 .. ringWidth] vertical coordinates inside detail view
  const detBandTop = detViewTop + (0 - displayMinX) * trueScale;
  const detBandH = params.ringWidth * trueScale;

  // Horizontal scale uses the exact same trueScale when true 1:1 fits, otherwise fills plot width cleanly
  const actualSpanS = detPlotW / trueScale;
  const detMinS = clamp(
    clampedCenterS - actualSpanS / 2,
    0,
    Math.max(0, sim.circumferenceMm - actualSpanS)
  );
  const detMaxS = Math.min(sim.circumferenceMm, detMinS + actualSpanS);
  const detBandW = (detMaxS - detMinS) * trueScale;
  const detBandLeft = detMarginL + (detPlotW - detBandW) / 2;

  // Determine which cuts intersect the magnified window (including periodic wrap-around)
  const detailRenderItems = useMemo(() => {
    const items: { cut: CutRecord; shift: number }[] = [];
    const pad = Math.max(sim.nominalFlatCutLengthMm, sim.nominalVWidthMm) + 1.5;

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
  }, [visibleCuts, sim.circumferenceMm, sim.nominalFlatCutLengthMm, sim.nominalVWidthMm, detMinS, detMaxS]);

  // Toolpath segments split cleanly by cycle (1 vs 2) and across 360° -> 0° wrap seams
  const toolPathSegmentsOverview = useMemo(() => {
    if (!layers.showToolPath || visibleCuts.length < 2) {
      return [] as { cycle: 1 | 2; points: string }[];
    }
    const segs: { cycle: 1 | 2; points: string }[] = [];
    let currentPts: string[] = [];
    let prevCut: CutRecord | null = null;

    for (const c of visibleCuts) {
      const wrapJump =
        prevCut !== null &&
        (prevCut.cycle !== c.cycle ||
          Math.abs(c.circumferenceMm - prevCut.circumferenceMm) > sim.circumferenceMm * 0.45);
      if (wrapJump && currentPts.length > 1 && prevCut) {
        segs.push({ cycle: prevCut.cycle, points: currentPts.join(' ') });
        currentPts = [];
      } else if (wrapJump) {
        currentPts = [];
      }
      currentPts.push(
        `${(ovMarginL + c.circumferenceMm * ovScaleX).toFixed(1)},${(ovMarginT + c.xPosMm * ovScaleY).toFixed(1)}`
      );
      prevCut = c;
    }
    if (currentPts.length > 1 && prevCut) {
      segs.push({ cycle: prevCut.cycle, points: currentPts.join(' ') });
    }
    return segs;
  }, [layers.showToolPath, visibleCuts, sim.circumferenceMm, ovMarginL, ovScaleX, ovMarginT, ovScaleY]);

  const toolPathSegmentsDetail = useMemo(() => {
    if (!layers.showToolPath || detailRenderItems.length < 2) {
      return [] as { cycle: 1 | 2; points: string }[];
    }
    const baseItems = detailRenderItems.filter((it) => it.shift === 0);
    const segs: { cycle: 1 | 2; points: string }[] = [];
    let currentPts: string[] = [];
    let prevCut: CutRecord | null = null;

    for (const { cut } of baseItems) {
      const breakSeg =
        prevCut !== null &&
        (prevCut.cycle !== cut.cycle ||
          Math.abs(cut.circumferenceMm - prevCut.circumferenceMm) > sim.circumferenceMm * 0.45);
      if (breakSeg && currentPts.length > 1 && prevCut) {
        segs.push({ cycle: prevCut.cycle, points: currentPts.join(' ') });
        currentPts = [];
      } else if (breakSeg) {
        currentPts = [];
      }
      currentPts.push(
        `${(detBandLeft + (cut.circumferenceMm - detMinS) * trueScale).toFixed(2)},${(detBandTop + cut.xPosMm * trueScale).toFixed(2)}`
      );
      prevCut = cut;
    }
    if (currentPts.length > 1 && prevCut) {
      segs.push({ cycle: prevCut.cycle, points: currentPts.join(' ') });
    }
    return segs;
  }, [layers.showToolPath, detailRenderItems, sim.circumferenceMm, detBandLeft, detMinS, trueScale, detBandTop]);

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
    const xMm = displayMinX + (svgY - detViewTop) / trueScale;

    if (
      sMm < detMinS ||
      sMm > detMaxS ||
      xMm < displayMinX - 0.5 ||
      xMm > displayMaxX + 0.5
    ) {
      setProbe(null);
      return;
    }

    const clampedS = clamp(sMm, 0, sim.circumferenceMm);
    const clampedX = clamp(xMm, displayMinX, displayMaxX);
    const bDeg = (clampedS / sim.circumferenceMm) * 360;

    // Locate nearest visible cut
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
      bDeg,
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

  // Compute clean tick step in mm for magnified detail ruler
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

  const widthTickStep = displaySpanX <= 5 ? 1 : displaySpanX <= 12 ? 2 : 5;
  const widthTicks = useMemo(() => {
    const tickSet = new Set<number>([0, Number(params.ringWidth.toFixed(2))]);
    const first = Math.ceil(displayMinX / widthTickStep) * widthTickStep;
    for (let x = first; x <= displayMaxX + 1e-6; x += widthTickStep) {
      tickSet.add(Number(x.toFixed(2)));
    }
    return Array.from(tickSet)
      .filter((x) => x >= displayMinX - 1e-4 && x <= displayMaxX + 1e-4)
      .sort((a, b) => a - b);
  }, [displayMinX, displayMaxX, params.ringWidth, widthTickStep]);

  const layerControls: { key: keyof DiagramLayers; label: string }[] = [
    { key: 'showKeel', label: 'Centerline' },
    { key: 'showVEdges', label: 'V-Edges' },
    { key: 'showFacetFill', label: 'Facet Fill' },
    { key: 'showToolPath', label: 'Axis Path' },
    { key: 'showGrid', label: 'Grid' },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Workspace Toolbar: Layers, Playback, Zoom */}
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        {/* Layer Toggles */}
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
            title="Show all cuts"
            aria-label="Show all cuts"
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
              aria-label="Scrub cut progression"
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

      {/* Main Drafting Stage */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50 space-y-4">
        {/* 1. Full 360° Ring Circumference Overview Strip */}
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-slate-700 min-w-0">
              <span className="font-semibold text-slate-900 whitespace-nowrap">
                Full 360° Unrolled Ring Surface
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-500 truncate">
                0.0 – {sim.circumferenceMm.toFixed(2)} mm circumference × {params.ringWidth.toFixed(2)} mm width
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
                <clipPath id="overview-band-clip">
                  <rect x={ovMarginL} y={ovMarginT} width={ovPlotW} height={ovPlotH} />
                </clipPath>
              </defs>

              {/* Band background */}
              <rect
                x={ovMarginL}
                y={ovMarginT}
                width={ovPlotW}
                height={ovPlotH}
                fill="#f8fafc"
              />

              {/* Degree & mm grid ticks */}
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

              {/* Left width axis labels */}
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
                X (mm)
              </text>

              {/* Cuts on overview */}
              <g clipPath="url(#overview-band-clip)">
                {visibleCuts.map((cut) => {
                  const isActive = inspectedCut?.index === cut.index;
                  const isC2 = cut.cycle === 2;
                  const x1 = ovMarginL + cut.keelStart.s * ovScaleX;
                  const y1 = ovMarginT + cut.keelStart.x * ovScaleY;
                  const x2 = ovMarginL + cut.keelEnd.s * ovScaleX;
                  const y2 = ovMarginT + cut.keelEnd.x * ovScaleY;

                  return (
                    <g key={cut.index}>
                      {layers.showFacetFill && (
                        <polygon
                          points={pointsToSvgString(
                            cut.polygon,
                            ovScaleX,
                            ovScaleY,
                            ovMarginL,
                            ovMarginT
                          )}
                          fill={
                            isActive
                              ? 'rgba(37, 99, 235, 0.35)'
                              : isC2
                                ? 'rgba(13, 148, 136, 0.11)'
                                : 'rgba(37, 99, 235, 0.10)'
                          }
                          stroke={layers.showVEdges ? (isC2 ? '#0f766e' : '#64748b') : 'none'}
                          strokeWidth={0.5}
                        />
                      )}
                      {!layers.showFacetFill && layers.showVEdges && (
                        <polygon
                          points={pointsToSvgString(
                            cut.polygon,
                            ovScaleX,
                            ovScaleY,
                            ovMarginL,
                            ovMarginT
                          )}
                          fill="none"
                          stroke={isC2 ? '#0f766e' : '#64748b'}
                          strokeWidth={0.55}
                        />
                      )}
                      {layers.showKeel && (
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={isActive ? '#1d4ed8' : isC2 ? '#0f766e' : '#0f172a'}
                          strokeWidth={isActive ? 1.8 : 0.85}
                        />
                      )}
                    </g>
                  );
                })}

                {layers.showToolPath &&
                  toolPathSegmentsOverview.map((seg, idx) => (
                    <polyline
                      key={`ov-path-${idx}`}
                      points={seg.points}
                      fill="none"
                      stroke={seg.cycle === 2 ? '#0d9488' : '#d97706'}
                      strokeWidth={1.2}
                      strokeDasharray="3 2"
                    />
                  ))}
              </g>

              {/* Band border */}
              <rect
                x={ovMarginL}
                y={ovMarginT}
                width={ovPlotW}
                height={ovPlotH}
                fill="none"
                stroke="#0f172a"
                strokeWidth={1.25}
              />

              {/* Viewport bracket showing active magnified window */}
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

        {/* 2. Magnified True 1:1 Aspect CAD Line Diagram */}
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs flex-wrap">
              <span className="font-semibold text-slate-900">
                2D Cut Line Diagram (1:1 True Geometry)
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-500">
                Window {detMinS.toFixed(2)} – {detMaxS.toFixed(2)} mm ({((detMinS / sim.circumferenceMm) * 360).toFixed(1)}° – {((detMaxS / sim.circumferenceMm) * 360).toFixed(1)}°)
              </span>
              {sim.cycleCount === 2 && (
                <>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-mono text-[11px] text-slate-800">C1 Dark</span>
                  <span className="text-slate-300">/</span>
                  <span className="font-mono text-[11px] text-teal-700 font-medium">C2 Teal</span>
                </>
              )}
            </div>

            {/* Live Coordinate / Cut Inspector Readout */}
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
              {probe ? (
                <>
                  <span>B {probe.bDeg.toFixed(1)}°</span>
                  <span className="text-slate-300">/</span>
                  <span>S {probe.sMm.toFixed(2)} mm</span>
                  <span className="text-slate-300">/</span>
                  <span>X {probe.xMm.toFixed(2)} mm</span>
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
                <clipPath id="detail-band-clip">
                  <rect
                    x={detBandLeft}
                    y={detBandTop}
                    width={detBandW}
                    height={detBandH}
                  />
                </clipPath>
                <clipPath id="detail-overtravel-clip">
                  <rect
                    x={detBandLeft}
                    y={detViewTop}
                    width={detBandW}
                    height={detViewH}
                  />
                </clipPath>
              </defs>

              {/* Drafting background */}
              <rect x={0} y={0} width={detW} height={detH} fill="#ffffff" />

              {/* Overtravel region frame when X moves outside [0, ringWidth] */}
              {hasOvertravel && (
                <rect
                  x={detBandLeft}
                  y={detViewTop}
                  width={detBandW}
                  height={detViewH}
                  fill="#ffffff"
                  stroke="#cbd5e1"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />
              )}

              {/* Physical Ring Outer Surface [0 .. ringWidth] */}
              <rect
                x={detBandLeft}
                y={detBandTop}
                width={detBandW}
                height={detBandH}
                fill="#f8fafc"
              />

              {/* Precision millimeter grid across detail frame */}
              {layers.showGrid && (
                <g>
                  {detailTicksMm.map((s) => {
                    const gx = detBandLeft + (s - detMinS) * trueScale;
                    const deg = (s / sim.circumferenceMm) * 360;
                    return (
                      <g key={s}>
                        <line
                          x1={gx}
                          y1={detViewTop}
                          x2={gx}
                          y2={detViewTop + detViewH}
                          stroke="#e2e8f0"
                          strokeWidth={1}
                        />
                        <line
                          x1={gx}
                          y1={detViewTop - 5}
                          x2={gx}
                          y2={detViewTop}
                          stroke="#94a3b8"
                          strokeWidth={1}
                        />
                        <text
                          x={gx}
                          y={detViewTop - 10}
                          textAnchor="middle"
                          className="fill-slate-500 font-mono text-[10px]"
                        >
                          {deg.toFixed(1)}°
                        </text>
                        <line
                          x1={gx}
                          y1={detViewTop + detViewH}
                          x2={gx}
                          y2={detViewTop + detViewH + 5}
                          stroke="#94a3b8"
                          strokeWidth={1}
                        />
                        <text
                          x={gx}
                          y={detViewTop + detViewH + 18}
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
                    const isRingEdge =
                      Math.abs(xVal) < 0.001 ||
                      Math.abs(xVal - params.ringWidth) < 0.01;
                    return (
                      <g key={xVal}>
                        <line
                          x1={detBandLeft}
                          y1={gy}
                          x2={detBandLeft + detBandW}
                          y2={gy}
                          stroke={isRingEdge ? '#94a3b8' : '#e2e8f0'}
                          strokeWidth={1}
                        />
                        <line
                          x1={detBandLeft - 5}
                          y1={gy}
                          x2={detBandLeft}
                          y2={gy}
                          stroke={isRingEdge ? '#0f172a' : '#94a3b8'}
                          strokeWidth={1}
                        />
                        <text
                          x={detBandLeft - 9}
                          y={gy + 3.5}
                          textAnchor="end"
                          className={`font-mono text-[10px] ${
                            isRingEdge ? 'fill-slate-900 font-semibold' : 'fill-slate-500'
                          }`}
                        >
                          {xVal.toFixed(1)}
                        </text>
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Axis captions */}
              <text
                x={16}
                y={detViewTop + detViewH / 2}
                textAnchor="middle"
                transform={`rotate(-90 16 ${detViewTop + detViewH / 2})`}
                className="fill-slate-500 font-mono text-[10px]"
              >
                X-AXIS POSITION (mm)
              </text>
              <text
                x={detBandLeft + detBandW / 2}
                y={detH - 6}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[10px]"
              >
                RING OUTER CIRCUMFERENCE — B-AXIS (mm / deg)
              </text>

              {/* Ring Edge Centerline Reference */}
              <line
                x1={detBandLeft}
                y1={detBandTop + (params.ringWidth / 2) * trueScale}
                x2={detBandLeft + detBandW}
                y2={detBandTop + (params.ringWidth / 2) * trueScale}
                stroke="#cbd5e1"
                strokeWidth={1}
                strokeDasharray="6 4"
              />

              {/* Faint Ghost Overtravel Cuts & Full Axis Path Outside Physical Ring Edges */}
              {hasOvertravel && (
                <g clipPath="url(#detail-overtravel-clip)" opacity={0.55}>
                  {detailRenderItems.map(({ cut, shift }) => {
                    const x1 = detBandLeft + (cut.keelStart.s + shift - detMinS) * trueScale;
                    const y1 = detBandTop + cut.keelStart.x * trueScale;
                    const x2 = detBandLeft + (cut.keelEnd.s + shift - detMinS) * trueScale;
                    const y2 = detBandTop + cut.keelEnd.x * trueScale;
                    const polyStr = pointsToSvgString(
                      cut.polygon,
                      trueScale,
                      trueScale,
                      detBandLeft - detMinS * trueScale,
                      detBandTop,
                      shift
                    );
                    return (
                      <g key={`ghost-${cut.index}-${shift}`}>
                        {layers.showVEdges && (
                          <polygon
                            points={polyStr}
                            fill="none"
                            stroke="#94a3b8"
                            strokeWidth={0.7}
                            strokeDasharray="2 2"
                          />
                        )}
                        {layers.showKeel && (
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke="#94a3b8"
                            strokeWidth={0.85}
                            strokeDasharray="3 2"
                          />
                        )}
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Rendered Cuts inside Band Clip */}
              <g clipPath="url(#detail-band-clip)">
                {detailRenderItems.map(({ cut, shift }) => {
                  const isInspected = inspectedCut?.index === cut.index;
                  const isC2 = cut.cycle === 2;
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
                                ? 'rgba(29, 78, 216, 0.22)'
                                : isC2
                                  ? 'rgba(13, 148, 136, 0.10)'
                                  : 'rgba(37, 99, 235, 0.08)'
                              : 'none'
                          }
                          stroke={
                            layers.showVEdges
                              ? isInspected
                                ? '#1d4ed8'
                                : isC2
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
                          stroke={isInspected ? '#1d4ed8' : isC2 ? '#0f766e' : '#0f172a'}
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

              {/* Toolpath locus connecting cut centers (split per cycle & clipped to full overtravel view) */}
              {layers.showToolPath && toolPathSegmentsDetail.length > 0 && (
                <g clipPath="url(#detail-overtravel-clip)">
                  {toolPathSegmentsDetail.map((seg, idx) => (
                    <polyline
                      key={`det-path-${idx}`}
                      points={seg.points}
                      fill="none"
                      stroke={seg.cycle === 2 ? '#0d9488' : '#d97706'}
                      strokeWidth={1.4}
                      strokeDasharray="4 3"
                    />
                  ))}
                </g>
              )}

              {/* Ring Band Boundary Frame (Physical Metal Edges 0 .. ringWidth) */}
              <rect
                x={detBandLeft}
                y={detBandTop}
                width={detBandW}
                height={detBandH}
                fill="none"
                stroke="#0f172a"
                strokeWidth={1.5}
              />

              {/* Crosshair Lines */}
              {probe && (
                <g pointerEvents="none">
                  <line
                    x1={detBandLeft + (probe.sMm - detMinS) * trueScale}
                    y1={detViewTop}
                    x2={detBandLeft + (probe.sMm - detMinS) * trueScale}
                    y2={detViewTop + detViewH}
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

              {/* True-Scale Reference Bar (1 mm or 5 mm) */}
              <g transform={`translate(${detBandLeft + detBandW - 96}, ${detViewTop + detViewH + 24})`}>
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

          {/* Active / Inspected Cut Engineering Strip */}
          {inspectedCut && (
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-xs">
              <div className="flex items-center gap-2 font-medium text-slate-900">
                <span>Inspected Cut #{inspectedCut.index}</span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className={`font-mono ${inspectedCut.cycle === 2 ? 'text-teal-700 font-semibold' : 'text-slate-600'}`}>
                  Cycle {inspectedCut.cycle}
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-600">
                  t = {inspectedCut.timeSec.toFixed(3)} s
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums text-slate-700">
                <span>B: {inspectedCut.bAngleDeg.toFixed(2)}°</span>
                <span>X: {inspectedCut.xPosMm.toFixed(2)} mm</span>
                <span>Y: {inspectedCut.yOffsetMm.toFixed(2)} mm</span>
                <span>C: {inspectedCut.cAngleDeg.toFixed(1)}°</span>
                <span>A: {inspectedCut.aAngleDeg.toFixed(1)}°</span>
                <span className="text-blue-700 font-medium">
                  L: {inspectedCut.cutLengthMm.toFixed(3)} mm
                </span>
                <span className="text-blue-700 font-medium">
                  W: {inspectedCut.cutWidthTotalMm.toFixed(3)} mm
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
