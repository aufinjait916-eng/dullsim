import React from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { CncParams, CutRecord, SimulationResult } from '../types/cnc';
import { clamp, degToRad } from '../engine/kinematics';

interface MachineAxesViewProps {
  params: CncParams;
  sim: SimulationResult;
  visibleCutCount: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onScrubCut: (count: number) => void;
  onResetPlayback: () => void;
}

export const MachineAxesView: React.FC<MachineAxesViewProps> = ({
  params,
  sim,
  visibleCutCount,
  isPlaying,
  onTogglePlay,
  onScrubCut,
  onResetPlayback,
}) => {
  const activeCut: CutRecord =
    sim.cuts[Math.min(visibleCutCount - 1, sim.cuts.length - 1)] ?? sim.cuts[0];

  if (!activeCut) {
    return (
      <div className="p-8 text-sm text-slate-500">
        No cuts generated for the current machine parameters.
      </div>
    );
  }

  // Normalized X offset along ring width (-0.5 .. +0.5)
  const xNorm = params.ringWidth > 0 ? activeCut.xPosMm / params.ringWidth - 0.5 : 0;

  // Side Elevation (X-Z-A Plane) coordinates
  const sideW = 500;
  const sideH = 310;
  const pivotX = 250;
  const pivotY = 205;
  const ringPixelW = clamp(params.ringWidth * 13, 56, 150);
  const ringPixelD = clamp(params.ringOuterDiameter * 3.8, 56, 118);
  const xShiftPx = clamp(-xNorm * ringPixelW, -155, 155); // head moves left/right beneath stationary spindle
  const spindleWheelR = clamp(params.spindleRadius * 3.2, 32, 74);
  const zPlungeVisual = clamp(params.zDepth * 26, 4, 22);
  const spindleCenterY = pivotY - ringPixelD / 2 - spindleWheelR + zPlungeVisual;

  // Top Plan View (X-Y-C Plane) coordinates
  const topW = 500;
  const topH = 310;
  const topCx = 250;
  const topCy = 158;
  const topRingW = clamp(params.ringWidth * 14, 58, 156);
  const topRingD = clamp(params.ringOuterDiameter * 4.4, 70, 140);
  const topCutLenPx = clamp(activeCut.cutLengthMm * 14, 16, 130);
  const topCutWidthPx = clamp(activeCut.cutWidthTotalMm * 16, 5, 36);

  // End View (B-Axis Circular Ring Cross-Section) coordinates
  const endW = 500;
  const endH = 280;
  const endCx = 250;
  const endCy = 152;
  const endOuterR = clamp(params.ringOuterDiameter * 3.4, 52, 86);
  const endInnerR = endOuterR * 0.78;
  const bRad = degToRad(activeCut.bAngleDeg);

  // Subsample perimeter cut marks for readability on B-axis end view
  const maxMarks = 120;
  const stepMark = Math.max(1, Math.floor(visibleCutCount / maxMarks));

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Synchronized Axis Playback Ribbon */}
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded transition-colors whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Animate Axes'}</span>
          </button>
          <button
            type="button"
            onClick={onResetPlayback}
            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 transition-colors"
            title="Reset to final cut"
            aria-label="Reset playback"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            className="cad-slider w-36 sm:w-48"
            min={1}
            max={Math.max(1, sim.cuts.length)}
            step={1}
            value={visibleCutCount}
            onChange={(e) => onScrubCut(parseInt(e.target.value, 10))}
            aria-label="Scrub machining timeline"
          />
          <span className="text-xs font-mono tabular-nums text-slate-600">
            Cut #{activeCut.index} / {sim.cuts.length}
          </span>
        </div>

        {/* Live 5-Axis Readout */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-700">
          <span className={activeCut.cycle === 2 ? 'text-teal-700 font-semibold' : 'text-slate-900 font-semibold'}>
            Cycle {activeCut.cycle}
          </span>
          <span>B {activeCut.bAngleDeg.toFixed(1)}°</span>
          <span>X {activeCut.xPosMm.toFixed(2)} mm</span>
          <span>Y {params.yOffset >= 0 ? '+' : ''}{params.yOffset.toFixed(2)} mm</span>
          <span>C {activeCut.cAngleDeg.toFixed(1)}°</span>
          <span>A {activeCut.aAngleDeg.toFixed(1)}°</span>
          <span>Z -{activeCut.effectiveDepthMm.toFixed(3)} mm</span>
        </div>
      </div>

      {/* Orthographic 2D Machine Schematics Grid */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* 1. Side Elevation: Horizontal Spindle (Z) + Ring Clamping Head (X & A Tilt) */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                Front Elevation — Vertical Z, Linear X & Tilt A Axis
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                A = {activeCut.aAngleDeg.toFixed(1)}° · X = {activeCut.xPosMm.toFixed(2)} mm
              </span>
            </div>
            <div className="p-3">
              <svg viewBox={`0 0 ${sideW} ${sideH}`} className="w-full h-auto block">
                {/* Drafting Grid */}
                <defs>
                  <pattern id="ortho-grid-1" width="20" height="20" patternUnits="userSpaceOnUse">
                    <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#f1f5f9" strokeWidth="1" />
                  </pattern>
                </defs>
                <rect width={sideW} height={sideH} fill="url(#ortho-grid-1)" />

                {/* Vertical Z-Axis Column & Spindle Housing */}
                <line
                  x1={pivotX}
                  y1={14}
                  x2={pivotX}
                  y2={sideH - 18}
                  stroke="#cbd5e1"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />

                {/* Vertical Z-Axis Indicator Arrow */}
                <g transform={`translate(${pivotX + spindleWheelR + 28}, ${spindleCenterY - 24})`}>
                  <line x1={0} y1={0} x2={0} y2={48} stroke="#1d4ed8" strokeWidth={1.5} />
                  <polygon points="-4,42 4,42 0,50" fill="#1d4ed8" />
                  <polygon points="-4,6 4,6 0,-2" fill="#1d4ed8" />
                  <text x={10} y={22} className="fill-blue-700 font-mono text-[10px] font-medium">
                    Z-Axis Depth
                  </text>
                  <text x={10} y={35} className="fill-slate-600 font-mono text-[10px]">
                    d = {params.zDepth.toFixed(3)} mm
                  </text>
                </g>

                {/* Horizontal Rotational Cutting Spindle Wheel */}
                <g transform={`translate(${pivotX}, ${spindleCenterY})`}>
                  {/* Spindle body */}
                  <circle
                    cx={0}
                    cy={0}
                    r={spindleWheelR}
                    fill="rgba(37, 99, 235, 0.06)"
                    stroke="#1d4ed8"
                    strokeWidth={1.5}
                    strokeDasharray="5 3"
                  />
                  {/* Spindle hub */}
                  <circle cx={0} cy={0} r={10} fill="#e2e8f0" stroke="#0f172a" strokeWidth={1.2} />
                  <circle cx={0} cy={0} r={2.5} fill="#0f172a" />
                  {/* Radius callout line */}
                  <line
                    x1={0}
                    y1={0}
                    x2={-spindleWheelR * 0.72}
                    y2={-spindleWheelR * 0.69}
                    stroke="#1d4ed8"
                    strokeWidth={1.2}
                  />
                  <text
                    x={-spindleWheelR - 8}
                    y={-spindleWheelR * 0.45}
                    textAnchor="end"
                    className="fill-blue-700 font-mono text-[10px]"
                  >
                    Spindle R = {params.spindleRadius.toFixed(1)} mm
                  </text>
                  <text
                    x={-spindleWheelR - 8}
                    y={-spindleWheelR * 0.45 + 13}
                    textAnchor="end"
                    className="fill-slate-500 font-mono text-[10px]"
                  >
                    {params.spindleRpm.toFixed(0)} RPM
                  </text>

                  {/* V-Tool Tip at Bottom Dead Center */}
                  <polygon
                    points={`0,${spindleWheelR} -7,${spindleWheelR - 14} 7,${spindleWheelR - 14}`}
                    fill="#d97706"
                    stroke="#92400e"
                    strokeWidth={1}
                  />
                </g>

                {/* Tilting Head Assembly (A-axis pitch + X-axis carriage shift) */}
                <g transform={`translate(${pivotX + xShiftPx}, ${pivotY}) rotate(${activeCut.aAngleDeg})`}>
                  {/* Mandrel / B-axis spindle shaft */}
                  <rect
                    x={-ringPixelW / 2 - 44}
                    y={-12}
                    width={ringPixelW + 88}
                    height={24}
                    rx={2}
                    fill="#f1f5f9"
                    stroke="#64748b"
                    strokeWidth={1.1}
                  />
                  {/* Clamping chuck housing (left side) */}
                  <rect
                    x={-ringPixelW / 2 - 64}
                    y={-28}
                    width={28}
                    height={56}
                    rx={2}
                    fill="#e2e8f0"
                    stroke="#334155"
                    strokeWidth={1.25}
                  />
                  {/* Ring Outer Body */}
                  <rect
                    x={-ringPixelW / 2}
                    y={-ringPixelD / 2}
                    width={ringPixelW}
                    height={ringPixelD}
                    rx={3}
                    fill="#ffffff"
                    stroke="#0f172a"
                    strokeWidth={1.8}
                  />
                  {/* Ring inner bore dashed lines */}
                  <line
                    x1={-ringPixelW / 2}
                    y1={-ringPixelD * 0.36}
                    x2={ringPixelW / 2}
                    y2={-ringPixelD * 0.36}
                    stroke="#94a3b8"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={-ringPixelW / 2}
                    y1={ringPixelD * 0.36}
                    x2={ringPixelW / 2}
                    y2={ringPixelD * 0.36}
                    stroke="#94a3b8"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                  {/* Ring centerline */}
                  <line
                    x1={-ringPixelW / 2 - 72}
                    y1={0}
                    x2={ringPixelW / 2 + 52}
                    y2={0}
                    stroke="#475569"
                    strokeWidth={0.9}
                    strokeDasharray="8 3 2 3"
                  />
                  <text
                    x={0}
                    y={4}
                    textAnchor="middle"
                    className="fill-slate-700 font-mono text-[10px] font-medium"
                  >
                    Ring (B-Axis)
                  </text>
                </g>

                {/* X-Axis Linear Carriage Rail */}
                <g transform={`translate(75, ${sideH - 28})`}>
                  <line x1={0} y1={0} x2={350} y2={0} stroke="#334155" strokeWidth={1.5} />
                  <polygon points="0,0 8,-4 8,4" fill="#334155" />
                  <polygon points="350,0 342,-4 342,4" fill="#334155" />
                  <text x={175} y={16} textAnchor="middle" className="fill-slate-600 font-mono text-[10px]">
                    X-Axis Head Travel ({params.xStart.toFixed(1)} → {params.xEnd.toFixed(1)} mm @ {params.xFeed} mm/min)
                  </text>
                </g>

                {/* A-Axis Tilt Arc Callout */}
                <g transform={`translate(${pivotX + 115}, ${pivotY - 12})`}>
                  <path
                    d="M 0,-28 A 28,28 0 0,1 0,28"
                    fill="none"
                    stroke="#d97706"
                    strokeWidth={1.3}
                  />
                  <text x={10} y={-2} className="fill-amber-700 font-mono text-[10px] font-medium">
                    A-Axis Tilt
                  </text>
                  <text x={10} y={11} className="fill-slate-600 font-mono text-[10px]">
                    {activeCut.aAngleDeg >= 0 ? '+' : ''}
                    {activeCut.aAngleDeg.toFixed(1)}°
                  </text>
                </g>
              </svg>
            </div>
          </div>

          {/* 2. Top Plan View: C-Axis Head Rotation + Spindle Cut Footprint */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                Top Plan View — Rotary C-Axis Head Swivel
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                C = {activeCut.cAngleDeg.toFixed(1)}° · L = {activeCut.cutLengthMm.toFixed(2)} mm
              </span>
            </div>
            <div className="p-3">
              <svg viewBox={`0 0 ${topW} ${topH}`} className="w-full h-auto block">
                <rect width={topW} height={topH} fill="url(#ortho-grid-1)" />

                {/* Rotary C-Axis Turntable Ring */}
                <circle
                  cx={topCx}
                  cy={topCy}
                  r={112}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth={1.2}
                  strokeDasharray="4 4"
                />
                {[-90, -45, 0, 45, 90].map((deg) => {
                  const rad = degToRad(deg - 90);
                  const tx = topCx + Math.cos(rad) * 124;
                  const ty = topCy + Math.sin(rad) * 124;
                  return (
                    <text
                      key={deg}
                      x={tx}
                      y={ty + 3}
                      textAnchor="middle"
                      className="fill-slate-400 font-mono text-[9px]"
                    >
                      {deg > 0 ? `+${deg}°` : `${deg}°`}
                    </text>
                  );
                })}

                {/* Swiveling Head + Clamped Ring rotated by C-axis */}
                <g transform={`translate(${topCx}, ${topCy}) rotate(${activeCut.cAngleDeg})`}>
                  {/* Chuck + Mandrel */}
                  <rect
                    x={-topRingW / 2 - 48}
                    y={-18}
                    width={32}
                    height={36}
                    rx={2}
                    fill="#e2e8f0"
                    stroke="#334155"
                    strokeWidth={1.1}
                  />
                  <line
                    x1={-topRingW / 2 - 54}
                    y1={0}
                    x2={topRingW / 2 + 40}
                    y2={0}
                    stroke="#64748b"
                    strokeWidth={1}
                    strokeDasharray="6 3"
                  />
                  {/* Ring top projection */}
                  <rect
                    x={-topRingW / 2}
                    y={-topRingD / 2}
                    width={topRingW}
                    height={topRingD}
                    rx={4}
                    fill="#ffffff"
                    stroke="#0f172a"
                    strokeWidth={1.8}
                  />
                  {/* Ring width dimension */}
                  <text
                    x={0}
                    y={topRingD / 2 + 16}
                    textAnchor="middle"
                    className="fill-slate-600 font-mono text-[10px]"
                  >
                    Width {params.ringWidth.toFixed(1)} mm
                  </text>
                </g>

                {/* Horizontal Spindle Cutting Plane shifted perpendicular to X by Y-axis offset */}
                {(() => {
                  const yRatioTop = params.ringOuterDiameter > 0 ? params.yOffset / (params.ringOuterDiameter / 2) : 0;
                  const yShiftTopPx = clamp(yRatioTop * (topRingD / 2), -105, 105);
                  return (
                    <g transform={`translate(${topCx}, ${topCy + yShiftTopPx})`}>
                      <line
                        x1={-155}
                        y1={0}
                        x2={155}
                        y2={0}
                        stroke="#1d4ed8"
                        strokeWidth={1.1}
                        strokeDasharray="5 3"
                      />
                      {/* Lenticular cut footprint directly under spindle */}
                      {!sim.yOutOfRing && (
                        <>
                          <ellipse
                            cx={0}
                            cy={0}
                            rx={topCutLenPx / 2}
                            ry={topCutWidthPx / 2}
                            fill="rgba(29, 78, 216, 0.22)"
                            stroke="#1d4ed8"
                            strokeWidth={1.4}
                          />
                          <line
                            x1={-topCutLenPx / 2}
                            y1={0}
                            x2={topCutLenPx / 2}
                            y2={0}
                            stroke="#0f172a"
                            strokeWidth={1.5}
                          />
                        </>
                      )}
                      <text
                        x={152}
                        y={-8}
                        textAnchor="end"
                        className="fill-blue-700 font-mono text-[10px]"
                      >
                        Spindle Plane (Y = {params.yOffset >= 0 ? '+' : ''}{params.yOffset.toFixed(1)} mm)
                      </text>
                    </g>
                  );
                })()}

                {/* C-Axis caption */}
                <text
                  x={topCx}
                  y={topH - 10}
                  textAnchor="middle"
                  className="fill-slate-600 font-mono text-[10px]"
                >
                  C1: {params.cStart}° → {params.cStop}°{params.enableSecondCycle ? ` | C2: ${params.c2Start}° → ${params.c2Stop}°` : ''} @ {params.cFeed} deg/min
                </text>
              </svg>
            </div>
          </div>

          {/* 3. End View: B-Axis Ring Outer Diameter & Circumferential Cut Indexing */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden xl:col-span-2">
            <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                Ring End View — B-Axis Rotation & Circumferential Cut Indexing
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                OD = {params.ringOuterDiameter.toFixed(2)} mm · {sim.effectiveCutsPerRev.toFixed(1)} cuts/rev · B = {params.bAxisRpm} RPM
              </span>
            </div>
            <div className="p-3 grid grid-cols-1 lg:grid-cols-3 gap-4 items-center">
              <div className="lg:col-span-2">
                <svg viewBox={`0 0 ${endW} ${endH}`} className="w-full max-h-[260px] h-auto block mx-auto">
                  <rect width={endW} height={endH} fill="url(#ortho-grid-1)" />

                  {/* Y-Axis Center Reference Line & Offset Tool Position */}
                  {(() => {
                    const yRatioEnd = params.ringOuterDiameter > 0 ? params.yOffset / (params.ringOuterDiameter / 2) : 0;
                    const yOffsetPx = clamp(yRatioEnd * endOuterR, -(endOuterR + 48), endOuterR + 48);
                    const toolTipX = endCx + yOffsetPx;
                    const contactYOnCircle =
                      Math.abs(yOffsetPx) < endOuterR
                        ? endCy - Math.sqrt(Math.max(0, endOuterR * endOuterR - yOffsetPx * yOffsetPx))
                        : endCy - endOuterR;

                    return (
                      <g>
                        {/* Vertical center Y=0 datum */}
                        <line
                          x1={endCx}
                          y1={14}
                          x2={endCx}
                          y2={endCy + endOuterR + 12}
                          stroke="#cbd5e1"
                          strokeWidth={1}
                          strokeDasharray="4 3"
                        />
                        {/* Y offset dimension bar when Y != 0 */}
                        {Math.abs(params.yOffset) > 0.01 && (
                          <g>
                            <line
                              x1={endCx}
                              y1={24}
                              x2={toolTipX}
                              y2={24}
                              stroke="#1d4ed8"
                              strokeWidth={1.4}
                            />
                            <text
                              x={(endCx + toolTipX) / 2}
                              y={18}
                              textAnchor="middle"
                              className="fill-blue-700 font-mono text-[10px] font-semibold"
                            >
                              Y = {params.yOffset >= 0 ? '+' : ''}{params.yOffset.toFixed(2)} mm
                            </text>
                          </g>
                        )}
                        {/* V-Tool Tip shifted left (Y < 0) or right (Y > 0) */}
                        <polygon
                          points={`${toolTipX},${contactYOnCircle + 4} ${toolTipX - 9},${contactYOnCircle - 22} ${toolTipX + 9},${contactYOnCircle - 22}`}
                          fill={sim.yOutOfRing ? '#dc2626' : '#d97706'}
                          stroke={sim.yOutOfRing ? '#991b1b' : '#92400e'}
                          strokeWidth={1.1}
                        />
                        <text
                          x={toolTipX + (yOffsetPx > 30 ? -14 : 14)}
                          y={contactYOnCircle - 10}
                          textAnchor={yOffsetPx > 30 ? 'end' : 'start'}
                          className="fill-amber-700 font-mono text-[10px] font-medium"
                        >
                          V-Tool ({params.vToolAngle}°)
                        </text>
                      </g>
                    );
                  })()}

                  {/* Rotating Ring Body */}
                  <g transform={`translate(${endCx}, ${endCy})`}>
                    {/* Outer & Inner Ring Circles */}
                    <circle
                      cx={0}
                      cy={0}
                      r={endOuterR}
                      fill="#ffffff"
                      stroke="#0f172a"
                      strokeWidth={1.8}
                    />
                    <circle
                      cx={0}
                      cy={0}
                      r={endInnerR}
                      fill="#f8fafc"
                      stroke="#64748b"
                      strokeWidth={1.2}
                    />

                    {/* Completed cut index ticks rotated relative to current B-axis angle */}
                    {sim.cuts.slice(0, visibleCutCount).map((cut, i) => {
                      if (i % stepMark !== 0 && i !== visibleCutCount - 1) return null;
                      const relAngle = degToRad(cut.bAngleDeg - activeCut.bAngleDeg - 90);
                      const x1 = Math.cos(relAngle) * (endOuterR - 7);
                      const y1 = Math.sin(relAngle) * (endOuterR - 7);
                      const x2 = Math.cos(relAngle) * endOuterR;
                      const y2 = Math.sin(relAngle) * endOuterR;
                      const isLatest = i === visibleCutCount - 1;
                      return (
                        <line
                          key={cut.index}
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={isLatest ? '#1d4ed8' : '#334155'}
                          strokeWidth={isLatest ? 2.2 : 1}
                        />
                      );
                    })}

                    {/* Reference 0° Datum Marker rotating with the ring */}
                    <g transform={`rotate(${-activeCut.bAngleDeg})`}>
                      <line
                        x1={0}
                        y1={-endInnerR + 4}
                        x2={0}
                        y2={-endOuterR}
                        stroke="#1d4ed8"
                        strokeWidth={1.4}
                        strokeDasharray="2 2"
                      />
                      <circle cx={0} cy={-endInnerR + 10} r={3} fill="#1d4ed8" />
                    </g>

                    {/* Center crosshair & OD label */}
                    <line x1={-12} y1={0} x2={12} y2={0} stroke="#94a3b8" strokeWidth={1} />
                    <line x1={0} y1={-12} x2={0} y2={12} stroke="#94a3b8" strokeWidth={1} />
                    <text
                      x={0}
                      y={24}
                      textAnchor="middle"
                      className="fill-slate-700 font-mono text-[10px]"
                    >
                      Ø {params.ringOuterDiameter.toFixed(2)} mm
                    </text>
                    <text
                      x={0}
                      y={38}
                      textAnchor="middle"
                      className="fill-slate-500 font-mono text-[10px]"
                    >
                      B = {activeCut.bAngleDeg.toFixed(1)}°
                    </text>

                    {/* B-axis rotation direction arc */}
                    <path
                      d={`M ${Math.cos(bRad * 0 + 0.4) * (endOuterR + 18)},${Math.sin(0.4) * (endOuterR + 18)} A ${endOuterR + 18},${endOuterR + 18} 0 0,0 ${Math.cos(-0.4) * (endOuterR + 18)},${Math.sin(-0.4) * (endOuterR + 18)}`}
                      fill="none"
                      stroke="#475569"
                      strokeWidth={1.2}
                    />
                  </g>
                </svg>
              </div>

              {/* Axis Timing Breakdown */}
              <div className="space-y-3 border-t lg:border-t-0 lg:border-l border-slate-200 pt-3 lg:pt-0 lg:pl-4">
                <div className="text-xs font-semibold text-slate-900">
                  Axis Synchronization Timing
                </div>
                <dl className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">B-Axis (1 Rev)</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {sim.axisDurationsSec.oneRev.toFixed(2)} s
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">X-Axis Travel</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {sim.axisDurationsSec.xTravel > 0
                        ? `${sim.axisDurationsSec.xTravel.toFixed(2)} s`
                        : 'Stationary'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">C-Axis Sweep</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {sim.axisDurationsSec.cTravel > 0
                        ? `${sim.axisDurationsSec.cTravel.toFixed(2)} s`
                        : 'Stationary'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">A-Axis Tilt</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {sim.axisDurationsSec.aTravel > 0
                        ? `${sim.axisDurationsSec.aTravel.toFixed(2)} s`
                        : 'Stationary'}
                    </dd>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
                    <dt className="font-medium text-slate-700">Spindle Cut Period</dt>
                    <dd className="font-mono tabular-nums font-medium text-blue-700">
                      {((60 / Math.max(1, params.spindleRpm)) * 1000).toFixed(2)} ms
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
