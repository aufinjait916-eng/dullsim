import React from 'react';
import { CncParams, SimulationResult } from '../types/cnc';
import {
  calculateCutLengthMm,
  calculateVFlankFactors,
  clamp,
  degToRad,
} from '../engine/kinematics';

interface CutGeometryViewProps {
  params: CncParams;
  sim: SimulationResult;
  selectedCutIndex: number | null;
}

export const CutGeometryView: React.FC<CutGeometryViewProps> = ({
  params,
  sim,
  selectedCutIndex,
}) => {
  const sampleCut =
    (selectedCutIndex !== null ? sim.cuts[selectedCutIndex - 1] : null) ??
    sim.cuts[Math.floor(sim.cuts.length / 2)] ??
    sim.cuts[0];

  const aAngleDeg = sampleCut?.aAngleDeg ?? params.aStart;
  const cAngleDeg = sampleCut?.cAngleDeg ?? params.cStart;
  const effDepth = sampleCut?.effectiveDepthMm ?? params.zDepth;
  const cutLengthAtC = sampleCut?.cutLengthMm ?? sim.nominalFlatCutLengthMm;
  const cutLength90 = calculateCutLengthMm(
    params.spindleRadius,
    sim.ringRadiusMm,
    effDepth,
    Math.PI / 2
  );

  const combinedTiltRad =
    degToRad(aAngleDeg) +
    degToRad(sim.yContactAngleDeg) * Math.cos(degToRad(cAngleDeg));
  const { leftFactor, rightFactor } = calculateVFlankFactors(
    params.vToolAngle,
    combinedTiltRad
  );
  const wLeft = effDepth * leftFactor;
  const wRight = effDepth * rightFactor;
  const wTotal = wLeft + wRight;
  const landBetweenCuts = sim.pitchMm - wTotal;

  // --- SVG 1: Longitudinal Arc Section (Spindle Radius R_S vs Depth d_Z) ---
  const arcW = 500;
  const arcH = 260;
  const surfaceY = 185;
  const arcCx = 250;
  // Scale chord cleanly to fill diagram
  const chordPx = clamp(cutLengthAtC * 52, 90, 310);
  const depthPx = clamp(effDepth * 140, 18, 66);
  // Visual circle radius matching chordPx & depthPx: R = (c^2 / 4 + d^2) / (2d)
  const visR = (chordPx * chordPx) / (8 * depthPx) + depthPx / 2;
  const circleCy = surfaceY + depthPx - visR;

  // --- SVG 2: Transverse V-Tool Section (V-Angle, A-Tilt Asymmetry & Adjacent Pitch) ---
  const vW = 500;
  const vH = 260;
  const vSurfY = 128;
  const vCx = 250;
  const mmScaleV = clamp(160 / Math.max(wTotal * 1.8, sim.pitchMm * 1.8, 0.5), 40, 260);
  const vDepthPx = clamp(effDepth * mmScaleV, 20, 86);
  const vLeftPx = wLeft * mmScaleV;
  const vRightPx = wRight * mmScaleV;
  const pitchPx = sim.pitchMm * mmScaleV;

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-5 bg-slate-50 space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* 1. Longitudinal Spindle Arc Section */}
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900">
              Longitudinal Section — Spindle Cutting Radius & Cut Length
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              R_S = {params.spindleRadius.toFixed(1)} mm · Z = {effDepth.toFixed(3)} mm
            </span>
          </div>
          <div className="p-3">
            <svg viewBox={`0 0 ${arcW} ${arcH}`} className="w-full h-auto block">
              <defs>
                <clipPath id="arc-viewport">
                  <rect x={0} y={0} width={arcW} height={arcH} />
                </clipPath>
              </defs>
              <g clipPath="url(#arc-viewport)">
                {/* Ring Material Block */}
                <rect
                  x={28}
                  y={surfaceY}
                  width={arcW - 56}
                  height={arcH - surfaceY - 14}
                  fill="#f1f5f9"
                  stroke="#94a3b8"
                  strokeWidth={1}
                />

                {/* Spindle Circle Arc */}
                <circle
                  cx={arcCx}
                  cy={circleCy}
                  r={visR}
                  fill="rgba(37, 99, 235, 0.06)"
                  stroke="#1d4ed8"
                  strokeWidth={1.5}
                  strokeDasharray="5 3"
                />

                {/* Removed Cut Pocket (Lenticular segment below surfaceY) */}
                <path
                  d={`M ${arcCx - chordPx / 2},${surfaceY} A ${visR},${visR} 0 0,0 ${arcCx + chordPx / 2},${surfaceY} Z`}
                  fill="#ffffff"
                  stroke="#0f172a"
                  strokeWidth={1.8}
                />

                {/* Ring Outer Surface Reference Line */}
                <line
                  x1={24}
                  y1={surfaceY}
                  x2={arcW - 24}
                  y2={surfaceY}
                  stroke="#334155"
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                />
                <text x={32} y={surfaceY - 8} className="fill-slate-500 font-mono text-[10px]">
                  Ring Outer Surface (Ø {params.ringOuterDiameter.toFixed(1)} mm)
                </text>

                {/* Cut Length Dimension Callout */}
                <line
                  x1={arcCx - chordPx / 2}
                  y1={surfaceY - 34}
                  x2={arcCx + chordPx / 2}
                  y2={surfaceY - 34}
                  stroke="#1d4ed8"
                  strokeWidth={1.4}
                />
                <line
                  x1={arcCx - chordPx / 2}
                  y1={surfaceY - 40}
                  x2={arcCx - chordPx / 2}
                  y2={surfaceY}
                  stroke="#94a3b8"
                  strokeWidth={1}
                />
                <line
                  x1={arcCx + chordPx / 2}
                  y1={surfaceY - 40}
                  x2={arcCx + chordPx / 2}
                  y2={surfaceY}
                  stroke="#94a3b8"
                  strokeWidth={1}
                />
                <text
                  x={arcCx}
                  y={surfaceY - 42}
                  textAnchor="middle"
                  className="fill-blue-700 font-mono text-[11px] font-semibold"
                >
                  L = {cutLengthAtC.toFixed(3)} mm (at C = {cAngleDeg.toFixed(1)}°)
                </text>

                {/* Z Depth Dimension Callout */}
                <line
                  x1={arcCx}
                  y1={surfaceY}
                  x2={arcCx}
                  y2={surfaceY + depthPx}
                  stroke="#d97706"
                  strokeWidth={1.6}
                />
                <text
                  x={arcCx + 10}
                  y={surfaceY + depthPx / 2 + 4}
                  className="fill-amber-700 font-mono text-[10px] font-medium"
                >
                  d_Z = {effDepth.toFixed(3)} mm
                </text>
              </g>
            </svg>
          </div>
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-600">
            <span>Axial (C = 0°): {sim.nominalFlatCutLengthMm.toFixed(3)} mm</span>
            <span>Circumferential (C = 90°): {cutLength90.toFixed(3)} mm</span>
          </div>
        </div>

        {/* 2. Transverse V-Tool Section & Adjacent Pitch Overlap */}
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900">
              Transverse Section — V-Tool Profile & Cut Pitch
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              α = {params.vToolAngle}° · A = {aAngleDeg.toFixed(1)}°
            </span>
          </div>
          <div className="p-3">
            <svg viewBox={`0 0 ${vW} ${vH}`} className="w-full h-auto block">
              {/* Ring Substrate */}
              <rect
                x={24}
                y={vSurfY}
                width={vW - 48}
                height={vH - vSurfY - 14}
                fill="#f1f5f9"
                stroke="#94a3b8"
                strokeWidth={1}
              />

              {/* Adjacent Ghost Grooves at ±Pitch to visualize ridge overlap vs flat land */}
              {[-1, 1].map((dir) => {
                const gx = vCx + dir * pitchPx;
                if (gx < 36 || gx > vW - 36) return null;
                return (
                  <polygon
                    key={dir}
                    points={`${gx - vLeftPx},${vSurfY} ${gx},${vSurfY + vDepthPx} ${gx + vRightPx},${vSurfY}`}
                    fill="#ffffff"
                    stroke="#94a3b8"
                    strokeWidth={1.1}
                    strokeDasharray="3 2"
                  />
                );
              })}

              {/* Center Active V-Groove */}
              <polygon
                points={`${vCx - vLeftPx},${vSurfY} ${vCx},${vSurfY + vDepthPx} ${vCx + vRightPx},${vSurfY}`}
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth={1.8}
              />

              {/* V-Tool Body above Groove */}
              <polygon
                points={`${vCx - vLeftPx * 1.45},${vSurfY - vDepthPx * 0.45} ${vCx},${vSurfY + vDepthPx} ${vCx + vRightPx * 1.45},${vSurfY - vDepthPx * 0.45} ${vCx + vRightPx * 1.45},${vSurfY - vDepthPx * 0.45 - 24} ${vCx - vLeftPx * 1.45},${vSurfY - vDepthPx * 0.45 - 24}`}
                fill="rgba(217, 119, 6, 0.14)"
                stroke="#b45309"
                strokeWidth={1.3}
              />

              {/* V-Angle label */}
              <text
                x={vCx}
                y={vSurfY - vDepthPx * 0.45 - 8}
                textAnchor="middle"
                className="fill-amber-800 font-mono text-[10px] font-semibold"
              >
                V-Tool Included Angle {params.vToolAngle}°
              </text>

              {/* Surface Width Callout */}
              <line
                x1={vCx - vLeftPx}
                y1={vSurfY + vDepthPx + 22}
                x2={vCx + vRightPx}
                y2={vSurfY + vDepthPx + 22}
                stroke="#1d4ed8"
                strokeWidth={1.4}
              />
              <text
                x={vCx}
                y={vSurfY + vDepthPx + 36}
                textAnchor="middle"
                className="fill-blue-700 font-mono text-[11px] font-semibold"
              >
                W_cut = {wTotal.toFixed(3)} mm (L {wLeft.toFixed(3)} / R {wRight.toFixed(3)})
              </text>

              {/* Pitch Callout */}
              {pitchPx < 210 && (
                <g>
                  <line
                    x1={vCx}
                    y1={vSurfY - 12}
                    x2={vCx + pitchPx}
                    y2={vSurfY - 12}
                    stroke="#0f172a"
                    strokeWidth={1.2}
                  />
                  <text
                    x={vCx + pitchPx / 2}
                    y={vSurfY - 18}
                    textAnchor="middle"
                    className="fill-slate-700 font-mono text-[10px]"
                  >
                    Pitch {sim.pitchMm.toFixed(3)} mm
                  </text>
                </g>
              )}
            </svg>
          </div>
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-600">
            <span>Pitch P = {sim.pitchMm.toFixed(3)} mm ({sim.pitchDeg.toFixed(2)}°)</span>
            <span>
              {landBetweenCuts >= 0
                ? `Flat land: ${landBetweenCuts.toFixed(3)} mm`
                : `Ridge overlap: ${Math.abs(landBetweenCuts).toFixed(3)} mm`}
            </span>
          </div>
        </div>
      </div>

      {/* 3. Live Substituted Engineering Equations */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200">
          <span className="text-xs font-semibold text-slate-900">
            Live Kinematic & Geometric Equations
          </span>
        </div>
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-500">Speed Synchronization</div>
            <div className="text-sm font-mono tabular-nums text-slate-900 font-semibold">
              N_cuts = N_spindle / N_B
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600">
              {params.spindleRpm.toFixed(0)} / {params.bAxisRpm.toFixed(2)} ={' '}
              <span className="text-blue-700 font-semibold">
                {sim.effectiveCutsPerRev.toFixed(1)} cuts/rev
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-500">Circumferential Cut Pitch</div>
            <div className="text-sm font-mono tabular-nums text-slate-900 font-semibold">
              P = (π · D) / N_cuts
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600">
              {sim.circumferenceMm.toFixed(2)} / {sim.effectiveCutsPerRev.toFixed(1)} ={' '}
              <span className="text-blue-700 font-semibold">{sim.pitchMm.toFixed(3)} mm</span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-500">Spindle Chord Cut Length</div>
            <div className="text-sm font-mono tabular-nums text-slate-900 font-semibold">
              L = 2√(2·R_S·d_Z − d_Z²)
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600">
              R_S={params.spindleRadius.toFixed(1)}, d={params.zDepth.toFixed(2)} →{' '}
              <span className="text-blue-700 font-semibold">
                {sim.nominalFlatCutLengthMm.toFixed(3)} mm
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-500">V-Tool Surface Groove Width</div>
            <div className="text-sm font-mono tabular-nums text-slate-900 font-semibold">
              W = 2 · d_Z · tan(α / 2)
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600">
              2 · {params.zDepth.toFixed(2)} · tan({(params.vToolAngle / 2).toFixed(1)}°) ={' '}
              <span className="text-blue-700 font-semibold">
                {sim.nominalVWidthMm.toFixed(3)} mm
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
