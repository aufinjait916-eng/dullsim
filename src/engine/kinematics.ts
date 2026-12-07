import {
  AxisMotionMode,
  CncParams,
  CutRecord,
  DiagnosticNotice,
  MachinePreset,
  Point2D,
  SimulationResult,
} from '../types/cnc';

export const MAX_RENDERED_CUTS = 8000;

export const MACHINE_PRESETS: MachinePreset[] = [
  {
    id: 'helical-fan',
    name: 'Helical Fan (200 Cuts)',
    summary: 'Synchronized 200-cut sweep across X, C, and A axes in one revolution.',
    params: {
      ringOuterDiameter: 20.0,
      ringWidth: 6.0,
      syncMode: 'drive-spindle',
      numberOfCuts: 200,
      bAxisRpm: 15,
      spindleRpm: 3000,
      zDepth: 0.16,
      spindleRadius: 12.0,
      vToolAngle: 120,
      xStart: 1.4,
      xEnd: 4.6,
      xFeed: 48,
      yOffset: 0,
      cStart: -35,
      cStop: 35,
      cFeed: 1050,
      enableSecondCycle: false,
      c2Start: 35,
      c2Stop: -35,
      aStart: -8,
      aEnd: 8,
      aFeed: 240,
      cycleMode: 'full-cycle',
      axisMotionMode: 'ramp',
    },
  },
  {
    id: 'dual-crosshatch',
    name: 'Dual-Cycle Crosshatch (2 × 140 Cuts)',
    summary: 'Two C-axis diamond passes (+40° and -40°) restarting from X start to X end.',
    params: {
      ringOuterDiameter: 20.5,
      ringWidth: 6.0,
      syncMode: 'drive-spindle',
      numberOfCuts: 140,
      bAxisRpm: 15,
      spindleRpm: 2100,
      zDepth: 0.15,
      spindleRadius: 11.0,
      vToolAngle: 120,
      xStart: 1.2,
      xEnd: 4.8,
      xFeed: 54,
      yOffset: 0,
      cStart: 40,
      cStop: 40,
      cFeed: 0,
      enableSecondCycle: true,
      c2Start: -40,
      c2Stop: -40,
      aStart: 0,
      aEnd: 0,
      aFeed: 0,
      cycleMode: 'full-cycle',
      axisMotionMode: 'ramp',
    },
  },
  {
    id: 'axial-fluted',
    name: 'Axial Fluted Band (120 Cuts)',
    summary: 'Parallel axial V-grooves centered across the band width at C = 0°.',
    params: {
      ringOuterDiameter: 21.0,
      ringWidth: 5.5,
      syncMode: 'drive-spindle',
      numberOfCuts: 120,
      bAxisRpm: 20,
      spindleRpm: 2400,
      zDepth: 0.22,
      spindleRadius: 10.0,
      vToolAngle: 110,
      xStart: 2.75,
      xEnd: 2.75,
      xFeed: 30,
      yOffset: 0,
      cStart: 0,
      cStop: 0,
      cFeed: 0,
      enableSecondCycle: false,
      c2Start: 30,
      c2Stop: -30,
      aStart: 0,
      aEnd: 0,
      aFeed: 0,
      cycleMode: 'full-cycle',
      axisMotionMode: 'ramp',
    },
  },
  {
    id: 'chevron-wave',
    name: 'Chevron Wave (180 Cuts)',
    summary: 'Oscillating X and C axes forming a continuous sinusoidal diamond wave.',
    params: {
      ringOuterDiameter: 19.5,
      ringWidth: 6.5,
      syncMode: 'drive-spindle',
      numberOfCuts: 180,
      bAxisRpm: 12,
      spindleRpm: 2160,
      zDepth: 0.14,
      spindleRadius: 11.0,
      vToolAngle: 130,
      xStart: 1.6,
      xEnd: 4.9,
      xFeed: 158.4,
      yOffset: 0,
      cStart: -42,
      cStop: 42,
      cFeed: 4032,
      enableSecondCycle: false,
      c2Start: 42,
      c2Stop: -42,
      aStart: -10,
      aEnd: 10,
      aFeed: 960,
      cycleMode: 'single-rev',
      axisMotionMode: 'oscillate',
    },
  },
];

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Evaluates an axis value at time tMin (minutes) given start, end, feed (units/min),
 * and motion mode ('ramp' or 'oscillate').
 */
export function evaluateAxisPosition(
  start: number,
  end: number,
  feedPerMin: number,
  tMin: number,
  mode: AxisMotionMode
): number {
  const delta = end - start;
  const dist = Math.abs(delta);
  if (dist < 1e-9 || feedPerMin <= 0) {
    return start;
  }
  const travelTimeMin = dist / feedPerMin;
  if (mode === 'ramp') {
    const progress = clamp(tMin / travelTimeMin, 0, 1);
    return start + delta * progress;
  }
  // Triangle-wave oscillation: Start -> End -> Start continuously at constant feed rate
  const cycles = tMin / travelTimeMin;
  const phase = cycles % 2;
  const tri = phase <= 1 ? phase : 2 - phase;
  return start + delta * tri;
}

/**
 * Computes exact cut length along the ring surface when a horizontal fly-cutter
 * spindle of radius R_S plunges by depth d into a cylinder of radius R_ring
 * at C-axis orientation angle gammaRad (0 = parallel to ring axis, PI/2 = circumferential).
 */
export function calculateCutLengthMm(
  spindleRadiusMm: number,
  ringRadiusMm: number,
  depthMm: number,
  gammaRad: number
): number {
  const d = clamp(depthMm, 0, spindleRadiusMm * 0.999);
  if (d <= 0 || spindleRadiusMm <= 0) return 0;

  const sinG = Math.sin(gammaRad);
  const sin2G = sinG * sinG;

  // Flat generator limit (C = 0 deg)
  if (sin2G < 1e-6 || ringRadiusMm <= 0) {
    return 2 * Math.sqrt(Math.max(0, 2 * spindleRadiusMm * d - d * d));
  }

  // Euler normal curvature of cylinder along direction gamma: kappa = sin^2(gamma) / R_ring
  const rEff = ringRadiusMm / sin2G;
  const centerDist = spindleRadiusMm + rEff - d;
  if (centerDist <= Math.abs(spindleRadiusMm - rEff) || centerDist <= 0) {
    return 2 * Math.sqrt(Math.max(0, 2 * spindleRadiusMm * d - d * d));
  }

  const xi = (centerDist * centerDist - spindleRadiusMm * spindleRadiusMm + rEff * rEff) / (2 * centerDist);
  const halfChord = Math.sqrt(Math.max(0, rEff * rEff - xi * xi));
  const ratio = clamp(halfChord / rEff, -1, 1);
  return 2 * rEff * Math.asin(ratio);
}

/**
 * Computes left & right V-groove half-width multipliers for a V-tool with included
 * angle vToolAngleDeg plunging into a surface with cross-tilt tiltRad.
 */
export function calculateVFlankFactors(
  vToolAngleDeg: number,
  tiltRad: number
): { leftFactor: number; rightFactor: number; clearanceWarning: boolean } {
  const halfAngleRad = degToRad(clamp(vToolAngleDeg, 10, 175) / 2);
  const cotBeta = 1 / Math.tan(halfAngleRad);
  const tanTilt = Math.tan(clamp(tiltRad, -Math.PI / 2.2, Math.PI / 2.2));

  const clearanceWarning = Math.abs(tanTilt) >= cotBeta * 0.92;
  const denomLeft = Math.max(0.18, cotBeta + tanTilt);
  const denomRight = Math.max(0.18, cotBeta - tanTilt);

  return {
    leftFactor: 1 / denomLeft,
    rightFactor: 1 / denomRight,
    clearanceWarning,
  };
}

/**
 * Synchronizes the triad (numberOfCuts, bAxisRpm, spindleRpm) whenever a parameter changes.
 */
export function synchronizeSpeeds(
  params: CncParams,
  changedField?: 'numberOfCuts' | 'bAxisRpm' | 'spindleRpm' | 'syncMode'
): CncParams {
  const next = { ...params };
  const safeCuts = Math.max(1, next.numberOfCuts);
  const safeB = Math.max(0.1, next.bAxisRpm);
  const safeS = Math.max(1, next.spindleRpm);

  if (next.syncMode === 'drive-spindle') {
    if (changedField === 'spindleRpm') {
      next.numberOfCuts = Math.max(1, Math.round(safeS / safeB));
      next.spindleRpm = Number((next.numberOfCuts * safeB).toFixed(2));
    } else {
      next.spindleRpm = Number((safeCuts * safeB).toFixed(2));
    }
  } else if (next.syncMode === 'drive-b-axis') {
    if (changedField === 'bAxisRpm') {
      next.numberOfCuts = Math.max(1, Math.round(safeS / safeB));
      next.bAxisRpm = Number((safeS / next.numberOfCuts).toFixed(3));
    } else {
      next.bAxisRpm = Number((safeS / safeCuts).toFixed(3));
    }
  } else {
    next.numberOfCuts = Number((safeS / safeB).toFixed(2));
  }

  return next;
}

/**
 * Generates the complete 2D cut geometry & kinematic dataset for Cycle 1 (and optional Cycle 2),
 * incorporating Y-axis lateral offset perpendicular to X.
 */
export function simulateRingCuts(rawParams: CncParams): SimulationResult {
  const ringD = Math.max(2, rawParams.ringOuterDiameter);
  const ringW = Math.max(0.5, rawParams.ringWidth);
  const ringR = ringD / 2;
  const circumferenceMm = Math.PI * ringD;

  const bRpm = Math.max(0.1, rawParams.bAxisRpm);
  const sRpm = Math.max(1, rawParams.spindleRpm);
  const effectiveCutsPerRev =
    rawParams.syncMode === 'independent'
      ? sRpm / bRpm
      : Math.max(1, rawParams.numberOfCuts);

  const effectiveSpindleRpm =
    rawParams.syncMode === 'drive-spindle'
      ? effectiveCutsPerRev * bRpm
      : sRpm;

  const effectiveBRpm =
    rawParams.syncMode === 'drive-b-axis'
      ? sRpm / effectiveCutsPerRev
      : bRpm;

  const pitchMm = circumferenceMm / effectiveCutsPerRev;
  const pitchDeg = 360 / effectiveCutsPerRev;

  const zDepth = Math.max(0.005, rawParams.zDepth);
  const rSpindle = Math.max(0.5, rawParams.spindleRadius);
  const vAngle = clamp(rawParams.vToolAngle, 15, 175);

  // Y-axis lateral offset perpendicular to X:
  // Y = 0 sits at top dead center; negative moves left, positive moves right.
  const yOffset = rawParams.yOffset;
  const yOutOfRing = Math.abs(yOffset) >= ringR * 0.985;
  const yRatio = clamp(yOffset / ringR, -0.96, 0.96);
  const thetaYRad = Math.asin(yRatio);
  const yContactAngleDeg = radToDeg(thetaYRad);

  const nominalFlatCutLengthMm = calculateCutLengthMm(rSpindle, ringR, zDepth, 0);
  const nominalVWidthMm = 2 * zDepth * Math.tan(degToRad(vAngle / 2));

  // Compute axis travel durations (minutes)
  const oneRevMin = 1 / effectiveBRpm;
  const xDist = Math.abs(rawParams.xEnd - rawParams.xStart);
  const c1Dist = Math.abs(rawParams.cStop - rawParams.cStart);
  const c2Dist = Math.abs(rawParams.c2Stop - rawParams.c2Start);
  const aDist = Math.abs(rawParams.aEnd - rawParams.aStart);

  const xTravelMin = xDist > 1e-6 && rawParams.xFeed > 0 ? xDist / rawParams.xFeed : 0;
  const c1TravelMin = c1Dist > 1e-6 && rawParams.cFeed > 0 ? c1Dist / rawParams.cFeed : 0;
  const c2TravelMin = c2Dist > 1e-6 && rawParams.cFeed > 0 ? c2Dist / rawParams.cFeed : 0;
  const aTravelMin = aDist > 1e-6 && rawParams.aFeed > 0 ? aDist / rawParams.aFeed : 0;

  const cycle1DurationMin =
    rawParams.cycleMode === 'single-rev'
      ? oneRevMin
      : Math.max(oneRevMin, xTravelMin, c1TravelMin, aTravelMin);

  const cycle2DurationMin = rawParams.enableSecondCycle
    ? rawParams.cycleMode === 'single-rev'
      ? oneRevMin
      : Math.max(oneRevMin, xTravelMin, c2TravelMin, aTravelMin)
    : 0;

  const dtCutMin = 1 / effectiveSpindleRpm;
  const computeCycleCutCount = (durationMin: number): number => {
    if (rawParams.cycleMode === 'single-rev') {
      return Math.max(1, Math.round(effectiveCutsPerRev));
    }
    if (durationMin <= oneRevMin + 1e-9) {
      return Math.max(1, Math.round(effectiveCutsPerRev));
    }
    // Include endpoint cut so X/C/A axes land cleanly on their target end position
    return Math.max(2, Math.ceil(durationMin / dtCutMin) + 1);
  };

  const cycle1CutCount = computeCycleCutCount(cycle1DurationMin);
  const cycle2CutCount = rawParams.enableSecondCycle
    ? computeCycleCutCount(cycle2DurationMin)
    : 0;

  const totalCalculatedCuts = cycle1CutCount + cycle2CutCount;
  const isCapped = totalCalculatedCuts > MAX_RENDERED_CUTS;
  const totalCycleDurationMin = cycle1DurationMin + cycle2DurationMin;
  const totalRevolutions = totalCycleDurationMin / oneRevMin;

  const cuts: CutRecord[] = [];
  let anyOutOfWidth = false;
  let airCutCount = 0;
  let anyFlankWarning = false;
  let maxCutWidth = 0;

  const halfSamples = 6;
  const cycleSpecs: Array<{
    cycle: 1 | 2;
    count: number;
    cStart: number;
    cStop: number;
    timeOffsetMin: number;
  }> = [
    {
      cycle: 1,
      count: cycle1CutCount,
      cStart: rawParams.cStart,
      cStop: rawParams.cStop,
      timeOffsetMin: 0,
    },
  ];

  if (rawParams.enableSecondCycle) {
    cycleSpecs.push({
      cycle: 2,
      count: cycle2CutCount,
      cStart: rawParams.c2Start,
      cStop: rawParams.c2Stop,
      timeOffsetMin: cycle1DurationMin,
    });
  }

  let globalIndex = 0;
  // Share render budget equally across active cycles and stride across full X travel if capped
  const maxCutsPerCycle = Math.floor(MAX_RENDERED_CUTS / cycleSpecs.length);
  let anyCycleSampled = false;

  for (const spec of cycleSpecs) {
    const cycleSamples = Math.min(spec.count, maxCutsPerCycle);
    const isStrided = spec.count > maxCutsPerCycle;
    if (isStrided) anyCycleSampled = true;

    for (let sIdx = 0; sIdx < cycleSamples; sIdx++) {
      globalIndex++;

      // When striding large cut counts, span the entire [0 .. spec.count - 1] range
      // so X always completes 100% of its travel from xStart to xEnd in BOTH cycles.
      const k =
        isStrided && cycleSamples > 1
          ? Math.round((sIdx * (spec.count - 1)) / (cycleSamples - 1))
          : sIdx;

      const tLocalMin = k * dtCutMin;
      const tGlobalMin = spec.timeOffsetMin + tLocalMin;
      const revProgress = effectiveBRpm * tLocalMin;
      const revolution = Math.floor(revProgress) + 1;

      // B-axis rotation plus circumferential contact shift from Y-axis offset
      const rawBAngle = ((revProgress % 1) + 1) % 1 * 360;
      const bAngleDeg = (((rawBAngle + yContactAngleDeg) % 360) + 360) % 360;
      const circumferencePos = (bAngleDeg / 360) * circumferenceMm;

      // X always restarts cleanly from xStart -> xEnd for Cycle 2 as well
      const xPos = evaluateAxisPosition(
        rawParams.xStart,
        rawParams.xEnd,
        rawParams.xFeed,
        tLocalMin,
        rawParams.axisMotionMode
      );
      const cAngleDeg = evaluateAxisPosition(
        spec.cStart,
        spec.cStop,
        rawParams.cFeed,
        tLocalMin,
        rawParams.axisMotionMode
      );
      const aAngleDeg = evaluateAxisPosition(
        rawParams.aStart,
        rawParams.aEnd,
        rawParams.aFeed,
        tLocalMin,
        rawParams.axisMotionMode
      );

      const gammaRad = degToRad(cAngleDeg);
      const aRad = degToRad(aAngleDeg);

      // Effective normal depth considering both A-axis tilt and Y-axis tangent angle on the ring
      const effectiveDepth = yOutOfRing
        ? 0.001
        : Math.max(0.002, zDepth * Math.cos(aRad) * Math.cos(thetaYRad));
      const cutLength = yOutOfRing
        ? 0
        : calculateCutLengthMm(rSpindle, ringR, effectiveDepth, gammaRad);

      // Combined cross-flank tilt: A-axis head pitch + cylinder tangent slope from Y-axis offset
      const combinedFlankTiltRad = aRad + thetaYRad * Math.cos(gammaRad);
      const { leftFactor, rightFactor, clearanceWarning } = calculateVFlankFactors(
        vAngle,
        combinedFlankTiltRad
      );
      if (clearanceWarning) anyFlankWarning = true;

      const cutWidthLeft = yOutOfRing ? 0 : effectiveDepth * leftFactor;
      const cutWidthRight = yOutOfRing ? 0 : effectiveDepth * rightFactor;
      const cutWidthTotal = cutWidthLeft + cutWidthRight;
      if (cutWidthTotal > maxCutWidth) maxCutWidth = cutWidthTotal;

      const cosA = Math.max(0.25, Math.cos(aRad));
      const projectedGammaRad = Math.atan2(Math.sin(gammaRad), Math.cos(gammaRad) * cosA);
      const ux = Math.sin(projectedGammaRad);
      const uy = Math.cos(projectedGammaRad);
      const nx = uy;
      const ny = -ux;

      // Longitudinal teardrop skew combining A-axis pitch & Y-axis tangential slope along cut arc
      const skewFactor = clamp(
        Math.sin(aRad) * 0.55 + Math.sin(thetaYRad) * Math.sin(gammaRad) * 0.65,
        -0.55,
        0.55
      );
      const halfL = cutLength / 2;

      const keelStart: Point2D = {
        s: circumferencePos - ux * halfL,
        x: xPos - uy * halfL,
      };
      const keelEnd: Point2D = {
        s: circumferencePos + ux * halfL,
        x: xPos + uy * halfL,
      };

      const cutMinX = Math.min(keelStart.x, keelEnd.x);
      const cutMaxX = Math.max(keelStart.x, keelEnd.x);
      if (cutMinX < -0.001 || cutMaxX > ringW + 0.001) {
        anyOutOfWidth = true;
      }
      if (cutMaxX < -0.001 || cutMinX > ringW + 0.001) {
        airCutCount++;
      }

      const leftEdge: Point2D[] = [];
      const rightEdge: Point2D[] = [];
      const totalSamples = halfSamples * 2;

      for (let i = 0; i <= totalSamples; i++) {
        const tau = -1 + (2 * i) / totalSamples;
        const u = tau * halfL;
        const baseDepthProfile = Math.max(0, 1 - tau * tau);
        const skewWeight = clamp(1 + skewFactor * tau, 0.35, 1.65);
        const localDepth =
          effectiveDepth *
          baseDepthProfile *
          (tau === -1 || tau === 1 ? 0 : skewWeight);

        const wL = yOutOfRing ? 0 : localDepth * leftFactor;
        const wR = yOutOfRing ? 0 : localDepth * rightFactor;

        const cx = circumferencePos + ux * u;
        const cy = xPos + uy * u;

        leftEdge.push({
          s: cx - nx * wL,
          x: cy - ny * wL,
        });
        rightEdge.push({
          s: cx + nx * wR,
          x: cy + ny * wR,
        });
      }

      const polygon: Point2D[] = [
        ...leftEdge,
        ...rightEdge.slice(1, -1).reverse(),
      ];

      cuts.push({
        index: globalIndex,
        cycle: spec.cycle,
        timeSec: tGlobalMin * 60,
        revolution,
        bAngleDeg,
        circumferenceMm: circumferencePos,
        xPosMm: xPos,
        yOffsetMm: yOffset,
        cAngleDeg,
        aAngleDeg,
        effectiveDepthMm: effectiveDepth,
        cutLengthMm: cutLength,
        cutWidthLeftMm: cutWidthLeft,
        cutWidthRightMm: cutWidthRight,
        cutWidthTotalMm: cutWidthTotal,
        keelStart,
        keelEnd,
        polygon,
        leftEdge,
        rightEdge,
      });
    }
  }

  // Build geometric diagnostics
  const diagnostics: DiagnosticNotice[] = [];

  if (yOutOfRing) {
    diagnostics.push({
      level: 'warning',
      code: 'Y-CLEARANCE',
      message: `Y offset (${yOffset.toFixed(2)} mm) exceeds ring outer radius (±${ringR.toFixed(2)} mm) — tool does not contact ring.`,
    });
  }

  if (zDepth >= rSpindle * 0.85) {
    diagnostics.push({
      level: 'warning',
      code: 'Z-LIMIT',
      message: `Z depth (${zDepth.toFixed(2)} mm) approaches spindle radius (${rSpindle.toFixed(1)} mm).`,
    });
  }

  if (anyFlankWarning && !yOutOfRing) {
    diagnostics.push({
      level: 'warning',
      code: 'FLANK-CLEAR',
      message: `Combined A-tilt / Y-offset angle approaches V-tool flank clearance (${(90 - vAngle / 2).toFixed(1)}°).`,
    });
  }

  if (airCutCount > 0 && !yOutOfRing) {
    diagnostics.push({
      level: 'info',
      code: 'X-OVERTRAVEL',
      message: `${airCutCount} of ${cuts.length} cuts clear the ring edges (0 – ${ringW.toFixed(1)} mm) as lead-in / air-cuts.`,
    });
  } else if (anyOutOfWidth && !yOutOfRing) {
    diagnostics.push({
      level: 'info',
      code: 'EDGE-RUNOUT',
      message: `Cut tips extend beyond ring width boundaries (0 – ${ringW.toFixed(1)} mm).`,
    });
  }

  if (maxCutWidth > pitchMm * 1.02 && !yOutOfRing) {
    diagnostics.push({
      level: 'info',
      code: 'FACET-OVERLAP',
      message: `V-groove width (${maxCutWidth.toFixed(2)} mm) exceeds circumferential pitch (${pitchMm.toFixed(2)} mm) — adjacent facets intersect into diamond ridges.`,
    });
  }

  if (isCapped || anyCycleSampled) {
    diagnostics.push({
      level: 'info',
      code: 'DISPLAY-SAMPLE',
      message: `Uniformly sampling ${cuts.length.toLocaleString()} of ${totalCalculatedCuts.toLocaleString()} cuts across full X travel (${rawParams.xStart.toFixed(1)} → ${rawParams.xEnd.toFixed(1)} mm) for smooth rendering.`,
    });
  }

  return {
    circumferenceMm,
    ringRadiusMm: ringR,
    effectiveCutsPerRev,
    pitchMm,
    pitchDeg,
    nominalFlatCutLengthMm,
    nominalVWidthMm,
    yContactAngleDeg,
    yOutOfRing,
    cycleCount: rawParams.enableSecondCycle ? 2 : 1,
    cycleDurationSec: totalCycleDurationMin * 60,
    totalRevolutions,
    totalCalculatedCuts,
    isCapped,
    cuts,
    diagnostics,
    axisDurationsSec: {
      oneRev: oneRevMin * 60,
      xTravel: xTravelMin * 60,
      cTravel: c1TravelMin * 60,
      c2Travel: c2TravelMin * 60,
      aTravel: aTravelMin * 60,
    },
  };
}

/**
 * Converts a polyline or polygon into an SVG points string with an optional horizontal circumference offset.
 */
export function pointsToSvgString(
  pts: Point2D[],
  scaleX: number,
  scaleY: number,
  offsetX: number,
  offsetY: number,
  sShiftMm = 0
): string {
  return pts
    .map(
      (p) =>
        `${(offsetX + (p.s + sShiftMm) * scaleX).toFixed(2)},${(offsetY + p.x * scaleY).toFixed(2)}`
    )
    .join(' ');
}

/**
 * Generates a standalone, print-ready precision CAD SVG file of the 2D unrolled ring line diagram.
 */
export function generateExportSvg(
  params: CncParams,
  sim: SimulationResult
): string {
  const marginL = 68;
  const marginR = 40;
  const marginT = 56;
  const marginB = 72;
  const drawW = 1120;
  const aspect = clamp(params.ringWidth / sim.circumferenceMm, 0.08, 0.55);
  const drawH = Math.max(240, Math.min(460, Math.round(drawW * Math.max(aspect, 0.22))));
  const totalW = marginL + drawW + marginR;
  const totalH = marginT + drawH + marginB;

  const scaleX = drawW / sim.circumferenceMm;
  const scaleY = drawH / params.ringWidth;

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

  const cutPaths: string[] = [];
  for (const cut of sim.cuts) {
    const isC2 = cut.cycle === 2;
    const shifts = [0];
    if (cut.circumferenceMm < cut.cutLengthMm) shifts.push(sim.circumferenceMm);
    if (cut.circumferenceMm > sim.circumferenceMm - cut.cutLengthMm) shifts.push(-sim.circumferenceMm);

    for (const shift of shifts) {
      const polyPts = pointsToSvgString(cut.polygon, scaleX, scaleY, marginL, marginT, shift);
      cutPaths.push(
        `<polygon points="${polyPts}" fill="${isC2 ? 'rgba(13, 148, 136, 0.09)' : 'rgba(37, 99, 235, 0.08)'}" stroke="${isC2 ? '#0f766e' : '#334155'}" stroke-width="0.75" />`
      );
      const x1 = (marginL + (cut.keelStart.s + shift) * scaleX).toFixed(2);
      const y1 = (marginT + cut.keelStart.x * scaleY).toFixed(2);
      const x2 = (marginL + (cut.keelEnd.s + shift) * scaleX).toFixed(2);
      const y2 = (marginT + cut.keelEnd.x * scaleY).toFixed(2);
      cutPaths.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${isC2 ? '#0f766e' : '#0f172a'}" stroke-width="1.1" />`
      );
    }
  }

  const c2Meta = params.enableSecondCycle
    ? ` | C2: ${params.c2Start}°→${params.c2Stop}°`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">
  <defs>
    <clipPath id="ring-band-clip">
      <rect x="${marginL}" y="${marginT}" width="${drawW}" height="${drawH}" />
    </clipPath>
  </defs>
  <rect width="${totalW}" height="${totalH}" fill="#ffffff" />
  <text x="${marginL}" y="24" font-family="sans-serif" font-size="14" font-weight="600" fill="#0f172a">
    RingCut 2D [White M/C] — Unrolled Ring Outer Surface Cut Diagram (OD ${params.ringOuterDiameter.toFixed(2)} mm · Width ${params.ringWidth.toFixed(2)} mm · ${sim.cuts.length} Cuts)
  </text>
  ${gridLines.join('\n  ')}
  <rect x="${marginL}" y="${marginT}" width="${drawW}" height="${drawH}" fill="none" stroke="#0f172a" stroke-width="1.5" />
  <g clip-path="url(#ring-band-clip)">
    ${cutPaths.join('\n    ')}
  </g>
  <text x="${marginL}" y="${totalH - 18}" font-family="monospace" font-size="11" fill="#64748b">
    Z: ${params.zDepth.toFixed(3)} mm | R_S: ${params.spindleRadius.toFixed(1)} mm | V: ${params.vToolAngle}° | B: ${params.bAxisRpm} RPM | S: ${params.spindleRpm} RPM | X: ${params.xStart}→${params.xEnd} mm | Y: ${params.yOffset} mm | C1: ${params.cStart}°→${params.cStop}°${c2Meta} | A: ${params.aStart}°→${params.aEnd}°
  </text>
</svg>`;
}

/**
 * Generates a CSV schedule of all simulated cuts.
 */
export function generateCutCsv(sim: SimulationResult): string {
  const headers = [
    'Cut_Index',
    'Cycle',
    'Time_sec',
    'Revolution',
    'B_Angle_deg',
    'Circumference_mm',
    'X_Pos_mm',
    'Y_Offset_mm',
    'C_Angle_deg',
    'A_Angle_deg',
    'Eff_Z_Depth_mm',
    'Cut_Length_mm',
    'V_Width_Total_mm',
    'V_Width_Left_mm',
    'V_Width_Right_mm',
  ];
  const rows = sim.cuts.map((c) =>
    [
      c.index,
      c.cycle,
      c.timeSec.toFixed(4),
      c.revolution,
      c.bAngleDeg.toFixed(3),
      c.circumferenceMm.toFixed(4),
      c.xPosMm.toFixed(4),
      c.yOffsetMm.toFixed(4),
      c.cAngleDeg.toFixed(3),
      c.aAngleDeg.toFixed(3),
      c.effectiveDepthMm.toFixed(4),
      c.cutLengthMm.toFixed(4),
      c.cutWidthTotalMm.toFixed(4),
      c.cutWidthLeftMm.toFixed(4),
      c.cutWidthRightMm.toFixed(4),
    ].join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

export interface ExportedParameterFile {
  format: 'ringcut-2d-params';
  machine: 'white-mc';
  version: 2;
  exportedAt: string;
  params: CncParams;
}

/**
 * Serializes the current White M/C CNC parameters to a formatted JSON string for saving/reloading.
 */
export function serializeParamsJson(params: CncParams): string {
  const payload: ExportedParameterFile = {
    format: 'ringcut-2d-params',
    machine: 'white-mc',
    version: 2,
    exportedAt: new Date().toISOString(),
    params,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validates and parses an imported JSON parameter file into a safe CncParams object
 * (backwards compatible with v1 parameter files).
 */
export function parseImportedParams(
  rawJson: string
): { ok: true; params: CncParams } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Invalid JSON file format.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'File does not contain a valid parameter object.' };
  }

  const record = parsed as Record<string, unknown>;
  const source =
    record.params && typeof record.params === 'object'
      ? (record.params as Record<string, unknown>)
      : record;

  const fallback = MACHINE_PRESETS[0].params;

  const readNumber = (
    key: keyof CncParams,
    min: number,
    max: number
  ): number | null => {
    const val = source[key];
    if (val === undefined) return fallback[key] as number;
    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
    return clamp(val, min, max);
  };

  const recognizedKeys: (keyof CncParams)[] = [
    'ringOuterDiameter',
    'ringWidth',
    'numberOfCuts',
    'bAxisRpm',
    'spindleRpm',
    'zDepth',
    'spindleRadius',
    'vToolAngle',
    'xStart',
    'xEnd',
    'yOffset',
    'cStart',
    'cStop',
    'c2Start',
    'c2Stop',
    'aStart',
    'aEnd',
  ];
  const hasRecognizedField = recognizedKeys.some((k) => k in source);
  if (!hasRecognizedField) {
    return {
      ok: false,
      error: 'No RingCut CNC parameters found in this JSON file.',
    };
  }

  const ringOuterDiameter = readNumber('ringOuterDiameter', 2, 200);
  const ringWidth = readNumber('ringWidth', 0.5, 100);
  const numberOfCuts = readNumber('numberOfCuts', 1, 5000);
  const bAxisRpm = readNumber('bAxisRpm', 0.1, 1000);
  const spindleRpm = readNumber('spindleRpm', 1, 100000);
  const zDepth = readNumber('zDepth', 0.005, 20);
  const spindleRadius = readNumber('spindleRadius', 0.5, 200);
  const vToolAngle = readNumber('vToolAngle', 15, 175);
  const xStart = readNumber('xStart', -200, 200);
  const xEnd = readNumber('xEnd', -200, 200);
  const xFeed = readNumber('xFeed', 0, 5000);
  const yOffset = readNumber('yOffset', -100, 100);
  const cStart = readNumber('cStart', -180, 180);
  const cStop = readNumber('cStop', -180, 180);
  const cFeed = readNumber('cFeed', 0, 50000);
  const c2Start = readNumber('c2Start', -180, 180);
  const c2Stop = readNumber('c2Stop', -180, 180);
  const aStart = readNumber('aStart', -60, 60);
  const aEnd = readNumber('aEnd', -60, 60);
  const aFeed = readNumber('aFeed', 0, 50000);

  if (
    ringOuterDiameter === null ||
    ringWidth === null ||
    numberOfCuts === null ||
    bAxisRpm === null ||
    spindleRpm === null ||
    zDepth === null ||
    spindleRadius === null ||
    vToolAngle === null ||
    xStart === null ||
    xEnd === null ||
    xFeed === null ||
    yOffset === null ||
    cStart === null ||
    cStop === null ||
    cFeed === null ||
    c2Start === null ||
    c2Stop === null ||
    aStart === null ||
    aEnd === null ||
    aFeed === null
  ) {
    return {
      ok: false,
      error: 'One or more numeric CNC parameter fields are invalid.',
    };
  }

  const enableSecondCycle =
    typeof source.enableSecondCycle === 'boolean'
      ? source.enableSecondCycle
      : fallback.enableSecondCycle;

  const validSyncModes = ['drive-spindle', 'drive-b-axis', 'independent'] as const;
  const syncMode = validSyncModes.includes(source.syncMode as (typeof validSyncModes)[number])
    ? (source.syncMode as CncParams['syncMode'])
    : fallback.syncMode;

  const validCycleModes = ['single-rev', 'full-cycle'] as const;
  const cycleMode = validCycleModes.includes(source.cycleMode as (typeof validCycleModes)[number])
    ? (source.cycleMode as CncParams['cycleMode'])
    : fallback.cycleMode;

  const validMotionModes = ['ramp', 'oscillate'] as const;
  const axisMotionMode = validMotionModes.includes(
    source.axisMotionMode as (typeof validMotionModes)[number]
  )
    ? (source.axisMotionMode as CncParams['axisMotionMode'])
    : fallback.axisMotionMode;

  const candidate: CncParams = {
    ringOuterDiameter,
    ringWidth,
    syncMode,
    numberOfCuts,
    bAxisRpm,
    spindleRpm,
    zDepth,
    spindleRadius,
    vToolAngle,
    xStart,
    xEnd,
    xFeed,
    yOffset,
    cStart,
    cStop,
    cFeed,
    enableSecondCycle,
    c2Start,
    c2Stop,
    aStart,
    aEnd,
    aFeed,
    cycleMode,
    axisMotionMode,
  };

  return { ok: true, params: synchronizeSpeeds(candidate) };
}
