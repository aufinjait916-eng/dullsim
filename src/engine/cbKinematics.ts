import {
  CbCutMeta,
  CbParams,
  CbPreset,
  CutRecord,
  DiagnosticNotice,
  Point2D,
  SimulationResult,
} from '../types/cnc';
import {
  MAX_RENDERED_CUTS,
  calculateCutLengthMm,
  calculateVFlankFactors,
  clamp,
  degToRad,
  pointsToSvgString,
} from './kinematics';

export const CB_PRESETS: CbPreset[] = [
  {
    id: 'cb-angled-rows',
    name: 'Angled Diamond Rows (R5 = 35°)',
    summary: 'Balanced 35° angled rows across the ring width with 1.1 mm row gap and 1.2 mm line gap.',
    params: {
      ringOuterDiameter: 20.0,
      ringWidth: 6.0,
      rowGapR2: 1.1,
      depthOfCutR3: 0.16,
      feedRateR4: 2.5,
      lineAngleR5: 35,
      lineGapR6: 1.2,
      millingSpeedR10: 6000,
      enableSecondRound: false,
      rowGapR2_2: 1.1,
      depthOfCutR3_2: 0.16,
      feedRateR4_2: 2.5,
      lineAngleR5_2: -35,
      lineGapR6_2: 1.2,
      millingSpeedR10_2: 6000,
      cutterRadius: 10.0,
      vToolAngle: 120,
    },
  },
  {
    id: 'cb-dual-crosshatch',
    name: 'Dual-Round Crosshatch (R5 = +35° / -35°)',
    summary: 'Two full-width rounds with mirrored +35° and -35° line angles creating diamond mesh facets.',
    params: {
      ringOuterDiameter: 20.0,
      ringWidth: 6.0,
      rowGapR2: 1.2,
      depthOfCutR3: 0.15,
      feedRateR4: 2.5,
      lineAngleR5: 35,
      lineGapR6: 1.3,
      millingSpeedR10: 6000,
      enableSecondRound: true,
      rowGapR2_2: 1.2,
      depthOfCutR3_2: 0.15,
      feedRateR4_2: 2.5,
      lineAngleR5_2: -35,
      lineGapR6_2: 1.3,
      millingSpeedR10_2: 6000,
      cutterRadius: 10.0,
      vToolAngle: 120,
    },
  },
  {
    id: 'cb-fine-satin',
    name: 'Fine Micro-Facet Grid (R5 = 20°)',
    summary: 'Tight R2/R6 spacing at high milling speed for crisp sparkling facet texture.',
    params: {
      ringOuterDiameter: 20.5,
      ringWidth: 5.5,
      rowGapR2: 0.75,
      depthOfCutR3: 0.12,
      feedRateR4: 1.4,
      lineAngleR5: 20,
      lineGapR6: 0.7,
      millingSpeedR10: 9000,
      enableSecondRound: false,
      rowGapR2_2: 0.75,
      depthOfCutR3_2: 0.12,
      feedRateR4_2: 1.4,
      lineAngleR5_2: -20,
      lineGapR6_2: 0.7,
      millingSpeedR10_2: 9000,
      cutterRadius: 8.0,
      vToolAngle: 110,
    },
  },
  {
    id: 'cb-bangle-60',
    name: 'Large Band / Bangle (OD 60 mm)',
    summary: 'Wide 60 mm diameter band with bold angled rows across an 8 mm width.',
    params: {
      ringOuterDiameter: 60.0,
      ringWidth: 8.0,
      rowGapR2: 1.6,
      depthOfCutR3: 0.2,
      feedRateR4: 3.5,
      lineAngleR5: 40,
      lineGapR6: 2.0,
      millingSpeedR10: 5400,
      enableSecondRound: true,
      rowGapR2_2: 1.6,
      depthOfCutR3_2: 0.2,
      feedRateR4_2: 3.5,
      lineAngleR5_2: -40,
      lineGapR6_2: 2.0,
      millingSpeedR10_2: 5400,
      cutterRadius: 12.0,
      vToolAngle: 120,
    },
  },
];

export const DEFAULT_CB_PARAMS: CbParams = { ...CB_PRESETS[0].params };

export interface CbSimulationBundle {
  sim: SimulationResult;
  meta: CbCutMeta;
}

interface RoundSpec {
  cycle: 1 | 2;
  rowGapR2: number;
  depthR3: number;
  feedR4: number;
  lineAngleR5: number;
  lineGapR6: number;
  millingR10: number;
}

function computeRowPositions(ringW: number, rowGapR2: number): number[] {
  const safeGap = Math.max(0.1, rowGapR2);
  // Start to end across ring width spaced cleanly by R2
  const rawCount = Math.max(1, Math.min(80, Math.floor((ringW - 1e-6) / safeGap) + 1));
  const rowCount =
    rawCount > 1 && (rawCount - 1) * safeGap > ringW - 0.12
      ? Math.max(1, rawCount - 1)
      : rawCount;
  const totalSpan = (rowCount - 1) * safeGap;
  const startX = (ringW - totalSpan) / 2;
  const positions: number[] = [];
  for (let r = 0; r < rowCount; r++) {
    positions.push(startX + r * safeGap);
  }
  return positions;
}

/**
 * Simulates the CB CNC ring machine for Round 1 (and optional Round 2),
 * both running cleanly from start to end of the ring width.
 */
export function simulateCbRing(rawParams: CbParams): CbSimulationBundle {
  const ringD = clamp(rawParams.ringOuterDiameter, 2, 200);
  const ringW = clamp(rawParams.ringWidth, 0.5, 100);
  const ringR = ringD / 2;
  const circumferenceMm = Math.PI * ringD;

  const cutterR = Math.max(0.5, rawParams.cutterRadius);
  const vAngle = clamp(rawParams.vToolAngle, 15, 175);
  const { leftFactor, rightFactor } = calculateVFlankFactors(vAngle, 0);

  const rounds: RoundSpec[] = [
    {
      cycle: 1,
      rowGapR2: Math.max(0.1, rawParams.rowGapR2),
      depthR3: Math.max(0.005, rawParams.depthOfCutR3),
      feedR4: Math.max(0.05, rawParams.feedRateR4),
      lineAngleR5: clamp(rawParams.lineAngleR5, -89, 89),
      lineGapR6: Math.max(0.1, rawParams.lineGapR6),
      millingR10: Math.max(100, rawParams.millingSpeedR10),
    },
  ];

  if (rawParams.enableSecondRound) {
    rounds.push({
      cycle: 2,
      rowGapR2: Math.max(0.1, rawParams.rowGapR2_2),
      depthR3: Math.max(0.005, rawParams.depthOfCutR3_2),
      feedR4: Math.max(0.05, rawParams.feedRateR4_2),
      lineAngleR5: clamp(rawParams.lineAngleR5_2, -89, 89),
      lineGapR6: Math.max(0.1, rawParams.lineGapR6_2),
      millingR10: Math.max(100, rawParams.millingSpeedR10_2),
    });
  }

  // Precompute per-round geometry and equal render budget per round
  const roundComputed = rounds.map((rd) => {
    const rowPositionsMm = computeRowPositions(ringW, rd.rowGapR2);
    const rowCount = rowPositionsMm.length;
    const cutsPerRow = Math.max(1, Math.round(circumferenceMm / rd.lineGapR6));
    const effectiveLineGapMm = circumferenceMm / cutsPerRow;
    const angleRad = degToRad(rd.lineAngleR5);

    const baseArcLengthMm = calculateCutLengthMm(cutterR, ringR, rd.depthR3, angleRad);
    const feedElongationMm = clamp(
      (rd.feedR4 / Math.max(1, rd.millingR10)) * 180,
      0,
      Math.min(rd.rowGapR2 * 0.75, 1.2)
    );
    const cutLengthMm = Math.max(
      0.05,
      Math.min(baseArcLengthMm + feedElongationMm, Math.max(rd.rowGapR2 * 1.45, baseArcLengthMm))
    );

    const cutWidthLeft = rd.depthR3 * leftFactor;
    const cutWidthRight = rd.depthR3 * rightFactor;
    const cutWidthTotal = cutWidthLeft + cutWidthRight;

    const cAxisRpm = clamp((rd.millingR10 * rd.feedR4) / (circumferenceMm * 12), 0.2, 180);
    const oneRevMin = 1 / cAxisRpm;
    const durationMin = rowCount * oneRevMin;
    const surfaceSpeedMpm = (Math.PI * (2 * cutterR) * rd.millingR10) / 1000;
    const feedPerSpindleRevMm = rd.feedR4 / Math.max(1, rd.millingR10 / cAxisRpm);

    return {
      rd,
      rowPositionsMm,
      rowCount,
      cutsPerRow,
      effectiveLineGapMm,
      angleRad,
      cutLengthMm,
      cutWidthLeft,
      cutWidthRight,
      cutWidthTotal,
      cAxisRpm,
      oneRevMin,
      durationMin,
      surfaceSpeedMpm,
      feedPerSpindleRevMm,
      totalRoundCuts: rowCount * cutsPerRow,
    };
  });

  const totalCalculatedCuts = roundComputed.reduce((acc, r) => acc + r.totalRoundCuts, 0);
  const maxCutsPerRound = Math.floor(MAX_RENDERED_CUTS / roundComputed.length);
  const isCapped = totalCalculatedCuts > MAX_RENDERED_CUTS;

  const halfSamples = 6;
  const totalSamples = halfSamples * 2;
  const cuts: CutRecord[] = [];
  let globalIndex = 0;
  let timeOffsetMin = 0;
  let anyOutOfWidth = false;
  let anyDepthWarning = false;
  let anyOverlap = false;

  for (const rc of roundComputed) {
    const { rd } = rc;
    if (rd.depthR3 >= cutterR * 0.85) anyDepthWarning = true;
    if (rc.cutWidthTotal > rc.effectiveLineGapMm * 1.02) anyOverlap = true;

    const cosAng = Math.cos(rc.angleRad);
    const sinAng = Math.sin(rc.angleRad);
    const clampedTan = clamp(Math.tan(rc.angleRad), -4.5, 4.5);
    const ux = sinAng;
    const uy = cosAng;
    const nx = uy;
    const ny = -ux;
    const halfL = rc.cutLengthMm / 2;
    const firstRowX = rc.rowPositionsMm[0] ?? ringW / 2;

    // Share render budget across every row of this round so all rows (start -> end of width) always complete
    const maxCutsPerRow = Math.max(1, Math.floor(maxCutsPerRound / rc.rowCount));

    for (let r = 0; r < rc.rowCount; r++) {
      const xRow = rc.rowPositionsMm[r];
      const rowShiftS = (xRow - firstRowX) * clampedTan;
      const rowSamples = Math.min(rc.cutsPerRow, maxCutsPerRow);
      const isRowStrided = rc.cutsPerRow > maxCutsPerRow;

      for (let sIdx = 0; sIdx < rowSamples; sIdx++) {
        globalIndex++;
        const k =
          isRowStrided && rowSamples > 1
            ? Math.round((sIdx * (rc.cutsPerRow - 1)) / (rowSamples - 1))
            : sIdx;

        const rawS = k * rc.effectiveLineGapMm + rowShiftS;
        const circumferencePos = ((rawS % circumferenceMm) + circumferenceMm) % circumferenceMm;
        const cAnglePosDeg = (circumferencePos / circumferenceMm) * 360;
        const timeSec = (timeOffsetMin + r * rc.oneRevMin + (k / rc.cutsPerRow) * rc.oneRevMin) * 60;

        const keelStart: Point2D = {
          s: circumferencePos - ux * halfL,
          x: xRow - uy * halfL,
        };
        const keelEnd: Point2D = {
          s: circumferencePos + ux * halfL,
          x: xRow + uy * halfL,
        };

        const cutMinX = Math.min(keelStart.x, keelEnd.x);
        const cutMaxX = Math.max(keelStart.x, keelEnd.x);
        if (cutMinX < -0.001 || cutMaxX > ringW + 0.001) {
          anyOutOfWidth = true;
        }

        const leftEdge: Point2D[] = [];
        const rightEdge: Point2D[] = [];
        for (let i = 0; i <= totalSamples; i++) {
          const tau = -1 + (2 * i) / totalSamples;
          const u = tau * halfL;
          const localDepth = rd.depthR3 * Math.max(0, 1 - tau * tau);
          const wL = localDepth * leftFactor;
          const wR = localDepth * rightFactor;

          const cx = circumferencePos + ux * u;
          const cy = xRow + uy * u;
          leftEdge.push({ s: cx - nx * wL, x: cy - ny * wL });
          rightEdge.push({ s: cx + nx * wR, x: cy + ny * wR });
        }

        const polygon: Point2D[] = [
          ...leftEdge,
          ...rightEdge.slice(1, -1).reverse(),
        ];

        cuts.push({
          index: globalIndex,
          cycle: rd.cycle,
          timeSec,
          revolution: r + 1,
          bAngleDeg: cAnglePosDeg,
          circumferenceMm: circumferencePos,
          xPosMm: xRow,
          yOffsetMm: 0,
          cAngleDeg: rd.lineAngleR5,
          aAngleDeg: 0,
          effectiveDepthMm: rd.depthR3,
          cutLengthMm: rc.cutLengthMm,
          cutWidthLeftMm: rc.cutWidthLeft,
          cutWidthRightMm: rc.cutWidthRight,
          cutWidthTotalMm: rc.cutWidthTotal,
          keelStart,
          keelEnd,
          polygon,
          leftEdge,
          rightEdge,
        });
      }
    }

    timeOffsetMin += rc.durationMin;
  }

  const r1 = roundComputed[0];
  const r2 = roundComputed[1];
  const totalRevolutions = roundComputed.reduce((acc, r) => acc + r.rowCount, 0);
  const nominalVWidthMm = 2 * r1.rd.depthR3 * Math.tan(degToRad(vAngle / 2));

  const diagnostics: DiagnosticNotice[] = [];

  if (anyDepthWarning) {
    diagnostics.push({
      level: 'warning',
      code: 'R3-LIMIT',
      message: `Depth of Cut R3 approaches cutter radius (${cutterR.toFixed(1)} mm).`,
    });
  }

  if (r1.rd.rowGapR2 > ringW) {
    diagnostics.push({
      level: 'info',
      code: 'R2-SINGLE',
      message: `Row Gap R2 (${r1.rd.rowGapR2.toFixed(2)} mm) exceeds ring width (${ringW.toFixed(1)} mm) — placing 1 centered row.`,
    });
  }

  if (anyOverlap) {
    diagnostics.push({
      level: 'info',
      code: 'R6-OVERLAP',
      message: `V-groove width exceeds Line Gap R6 — adjacent cuts intersect into crisp diamond ridges.`,
    });
  }

  if (anyOutOfWidth) {
    diagnostics.push({
      level: 'info',
      code: 'EDGE-RUNOUT',
      message: `Outer row cut tips extend cleanly across the ring edges (0 – ${ringW.toFixed(1)} mm).`,
    });
  }

  if (isCapped) {
    diagnostics.push({
      level: 'info',
      code: 'DISPLAY-SAMPLE',
      message: `Uniformly sampling ${cuts.length.toLocaleString()} of ${totalCalculatedCuts.toLocaleString()} cuts across all rounds & rows for smooth rendering.`,
    });
  }

  const sim: SimulationResult = {
    circumferenceMm,
    ringRadiusMm: ringR,
    effectiveCutsPerRev: r1.cutsPerRow,
    pitchMm: r1.effectiveLineGapMm,
    pitchDeg: 360 / r1.cutsPerRow,
    nominalFlatCutLengthMm: r1.cutLengthMm,
    nominalVWidthMm,
    yContactAngleDeg: 0,
    yOutOfRing: false,
    cycleCount: rawParams.enableSecondRound ? 2 : 1,
    cycleDurationSec: timeOffsetMin * 60,
    totalRevolutions,
    totalCalculatedCuts,
    isCapped,
    cuts,
    diagnostics,
    axisDurationsSec: {
      oneRev: r1.oneRevMin * 60,
      xTravel: timeOffsetMin * 60,
      cTravel: r1.durationMin * 60,
      c2Travel: r2 ? r2.durationMin * 60 : 0,
      aTravel: 0,
    },
  };

  const meta: CbCutMeta = {
    rowCount: r1.rowCount,
    cutsPerRow: r1.cutsPerRow,
    effectiveLineGapMm: r1.effectiveLineGapMm,
    cAxisRpm: r1.cAxisRpm,
    surfaceSpeedMpm: r1.surfaceSpeedMpm,
    feedPerSpindleRevMm: r1.feedPerSpindleRevMm,
    cutLengthMm: r1.cutLengthMm,
    vGrooveWidthMm: r1.cutWidthTotal,
    rowPositionsMm: r1.rowPositionsMm,
    round2Enabled: Boolean(r2),
    rowCount2: r2 ? r2.rowCount : 0,
    cutsPerRow2: r2 ? r2.cutsPerRow : 0,
    rowPositionsMm2: r2 ? r2.rowPositionsMm : [],
  };

  return { sim, meta };
}

/**
 * Generates a standalone CAD SVG of the CB unrolled ring outer surface cut diagram.
 */
export function generateCbExportSvg(
  cbParams: CbParams,
  sim: SimulationResult,
  meta: CbCutMeta
): string {
  const marginL = 68;
  const marginR = 40;
  const marginT = 56;
  const marginB = 72;
  const drawW = 1120;
  const aspect = clamp(cbParams.ringWidth / sim.circumferenceMm, 0.08, 0.55);
  const drawH = Math.max(240, Math.min(460, Math.round(drawW * Math.max(aspect, 0.22))));
  const totalW = marginL + drawW + marginR;
  const totalH = marginT + drawH + marginB;

  const scaleX = drawW / sim.circumferenceMm;
  const scaleY = drawH / cbParams.ringWidth;

  const gridLines: string[] = [];
  for (let deg = 0; deg <= 360; deg += 30) {
    const gx = marginL + (deg / 360) * drawW;
    gridLines.push(
      `<line x1="${gx.toFixed(2)}" y1="${marginT}" x2="${gx.toFixed(2)}" y2="${marginT + drawH}" stroke="#e2e8f0" stroke-width="1" />`
    );
    gridLines.push(
      `<text x="${gx.toFixed(2)}" y="${marginT - 12}" text-anchor="middle" font-family="monospace" font-size="11" fill="#475569">${deg}°</text>`
    );
    const mm = ((deg / 360) * sim.circumferenceMm).toFixed(1);
    gridLines.push(
      `<text x="${gx.toFixed(2)}" y="${marginT + drawH + 20}" text-anchor="middle" font-family="monospace" font-size="11" fill="#475569">${mm} mm</text>`
    );
  }

  for (const rowX of meta.rowPositionsMm) {
    const gy = marginT + rowX * scaleY;
    gridLines.push(
      `<line x1="${marginL}" y1="${gy.toFixed(2)}" x2="${marginL + drawW}" y2="${gy.toFixed(2)}" stroke="#cbd5e1" stroke-width="0.75" stroke-dasharray="4 3" />`
    );
  }

  const cutPaths: string[] = [];
  for (const cut of sim.cuts) {
    const isR2 = cut.cycle === 2;
    const shifts = [0];
    if (cut.circumferenceMm < cut.cutLengthMm) shifts.push(sim.circumferenceMm);
    if (cut.circumferenceMm > sim.circumferenceMm - cut.cutLengthMm) shifts.push(-sim.circumferenceMm);

    for (const shift of shifts) {
      const polyPts = pointsToSvgString(cut.polygon, scaleX, scaleY, marginL, marginT, shift);
      cutPaths.push(
        `<polygon points="${polyPts}" fill="${isR2 ? 'rgba(13, 148, 136, 0.09)' : 'rgba(37, 99, 235, 0.09)'}" stroke="${isR2 ? '#0f766e' : '#334155'}" stroke-width="0.7" />`
      );
      const x1 = (marginL + (cut.keelStart.s + shift) * scaleX).toFixed(2);
      const y1 = (marginT + cut.keelStart.x * scaleY).toFixed(2);
      const x2 = (marginL + (cut.keelEnd.s + shift) * scaleX).toFixed(2);
      const y2 = (marginT + cut.keelEnd.x * scaleY).toFixed(2);
      cutPaths.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${isR2 ? '#0f766e' : '#0f172a'}" stroke-width="1.05" />`
      );
    }
  }

  const round2Footer = cbParams.enableSecondRound
    ? ` | Rd2 R2:${cbParams.rowGapR2_2} R3:${cbParams.depthOfCutR3_2} R5:${cbParams.lineAngleR5_2}° R6:${cbParams.lineGapR6_2}`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">
  <defs>
    <clipPath id="cb-band-clip">
      <rect x="${marginL}" y="${marginT}" width="${drawW}" height="${drawH}" />
    </clipPath>
  </defs>
  <rect width="${totalW}" height="${totalH}" fill="#ffffff" />
  <text x="${marginL}" y="24" font-family="sans-serif" font-size="14" font-weight="600" fill="#0f172a">
    RingCut 2D [CB Machine] — Unrolled Ring Cut Diagram (OD ${cbParams.ringOuterDiameter.toFixed(2)} mm · Width ${cbParams.ringWidth.toFixed(2)} mm · ${sim.cuts.length} Cuts${cbParams.enableSecondRound ? ' · 2 Rounds' : ''})
  </text>
  ${gridLines.join('\n  ')}
  <rect x="${marginL}" y="${marginT}" width="${drawW}" height="${drawH}" fill="none" stroke="#0f172a" stroke-width="1.5" />
  <g clip-path="url(#cb-band-clip)">
    ${cutPaths.join('\n    ')}
  </g>
  <text x="${marginL}" y="${totalH - 18}" font-family="monospace" font-size="11" fill="#64748b">
    Rd1 R2:${cbParams.rowGapR2.toFixed(2)} R3:${cbParams.depthOfCutR3.toFixed(3)} R4:${cbParams.feedRateR4.toFixed(2)} R5:${cbParams.lineAngleR5.toFixed(1)}° R6:${cbParams.lineGapR6.toFixed(2)} R10:${cbParams.millingSpeedR10}${round2Footer}
  </text>
</svg>`;
}

/**
 * Generates a CSV schedule of all simulated CB cuts (including Round 1 / Round 2).
 */
export function generateCbCutCsv(sim: SimulationResult): string {
  const headers = [
    'Cut_Index',
    'Round',
    'Row',
    'Time_sec',
    'C_Axis_Angle_deg',
    'Circumference_S_mm',
    'Width_X_mm',
    'Line_Angle_R5_deg',
    'Depth_R3_mm',
    'Cut_Length_mm',
    'V_Width_mm',
  ];
  const rows = sim.cuts.map((c) =>
    [
      c.index,
      c.cycle,
      c.revolution,
      c.timeSec.toFixed(4),
      c.bAngleDeg.toFixed(3),
      c.circumferenceMm.toFixed(4),
      c.xPosMm.toFixed(4),
      c.cAngleDeg.toFixed(2),
      c.effectiveDepthMm.toFixed(4),
      c.cutLengthMm.toFixed(4),
      c.cutWidthTotalMm.toFixed(4),
    ].join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

export interface ExportedCbParameterFile {
  format: 'ringcut-2d-params';
  machine: 'cb';
  version: 2;
  exportedAt: string;
  params: CbParams;
}

export function serializeCbParamsJson(params: CbParams): string {
  const payload: ExportedCbParameterFile = {
    format: 'ringcut-2d-params',
    machine: 'cb',
    version: 2,
    exportedAt: new Date().toISOString(),
    params,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportedCbParams(
  rawJson: string
): { ok: true; params: CbParams } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Invalid JSON file format.' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'File does not contain a valid CB parameter object.' };
  }

  const record = parsed as Record<string, unknown>;
  const source =
    record.params && typeof record.params === 'object'
      ? (record.params as Record<string, unknown>)
      : record;

  const recognizedKeys: (keyof CbParams)[] = [
    'rowGapR2',
    'depthOfCutR3',
    'feedRateR4',
    'lineAngleR5',
    'lineGapR6',
    'millingSpeedR10',
  ];
  if (!recognizedKeys.some((k) => k in source)) {
    return {
      ok: false,
      error: 'No CB machine R-parameters found in this JSON file.',
    };
  }

  const fallback = DEFAULT_CB_PARAMS;
  const readNum = (
    key: keyof CbParams,
    min: number,
    max: number,
    defaultVal?: number
  ): number | null => {
    const val = source[key];
    if (val === undefined) return defaultVal ?? (fallback[key] as number);
    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
    return clamp(val, min, max);
  };

  const ringOuterDiameter = readNum('ringOuterDiameter', 2, 200);
  const ringWidth = readNum('ringWidth', 0.5, 100);
  const rowGapR2 = readNum('rowGapR2', 0.1, 50);
  const depthOfCutR3 = readNum('depthOfCutR3', 0.005, 10);
  const feedRateR4 = readNum('feedRateR4', 0.05, 500);
  const lineAngleR5 = readNum('lineAngleR5', -89, 89);
  const lineGapR6 = readNum('lineGapR6', 0.1, 100);
  const millingSpeedR10 = readNum('millingSpeedR10', 100, 60000);
  const cutterRadius = readNum('cutterRadius', 0.5, 100);
  const vToolAngle = readNum('vToolAngle', 15, 175);

  const enableSecondRound =
    typeof source.enableSecondRound === 'boolean'
      ? source.enableSecondRound
      : false;

  const rowGapR2_2 = readNum('rowGapR2_2', 0.1, 50, rowGapR2 ?? fallback.rowGapR2_2);
  const depthOfCutR3_2 = readNum('depthOfCutR3_2', 0.005, 10, depthOfCutR3 ?? fallback.depthOfCutR3_2);
  const feedRateR4_2 = readNum('feedRateR4_2', 0.05, 500, feedRateR4 ?? fallback.feedRateR4_2);
  const lineAngleR5_2 = readNum(
    'lineAngleR5_2',
    -89,
    89,
    lineAngleR5 !== null ? -lineAngleR5 : fallback.lineAngleR5_2
  );
  const lineGapR6_2 = readNum('lineGapR6_2', 0.1, 100, lineGapR6 ?? fallback.lineGapR6_2);
  const millingSpeedR10_2 = readNum(
    'millingSpeedR10_2',
    100,
    60000,
    millingSpeedR10 ?? fallback.millingSpeedR10_2
  );

  if (
    ringOuterDiameter === null ||
    ringWidth === null ||
    rowGapR2 === null ||
    depthOfCutR3 === null ||
    feedRateR4 === null ||
    lineAngleR5 === null ||
    lineGapR6 === null ||
    millingSpeedR10 === null ||
    cutterRadius === null ||
    vToolAngle === null ||
    rowGapR2_2 === null ||
    depthOfCutR3_2 === null ||
    feedRateR4_2 === null ||
    lineAngleR5_2 === null ||
    lineGapR6_2 === null ||
    millingSpeedR10_2 === null
  ) {
    return { ok: false, error: 'One or more numeric CB parameter fields are invalid.' };
  }

  return {
    ok: true,
    params: {
      ringOuterDiameter,
      ringWidth,
      rowGapR2,
      depthOfCutR3,
      feedRateR4,
      lineAngleR5,
      lineGapR6,
      millingSpeedR10,
      enableSecondRound,
      rowGapR2_2,
      depthOfCutR3_2,
      feedRateR4_2,
      lineAngleR5_2,
      lineGapR6_2,
      millingSpeedR10_2,
      cutterRadius,
      vToolAngle,
    },
  };
}
