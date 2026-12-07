export type MachineId = 'white-mc' | 'cb';

export interface MachineProfile {
  id: MachineId;
  name: string;
  subtitle: string;
}

export const MACHINE_PROFILES: MachineProfile[] = [
  {
    id: 'white-mc',
    name: 'White M/C',
    subtitle: 'Horizontal fly-cutter · 5-Axis + Y',
  },
  {
    id: 'cb',
    name: 'CB',
    subtitle: 'CB CNC ring machine',
  },
];

export type SyncMode = 'drive-spindle' | 'drive-b-axis' | 'independent';

export type AxisMotionMode = 'ramp' | 'oscillate';

export type CycleMode = 'single-rev' | 'full-cycle';

export type WhiteMcTab = 'diagram' | 'render3d' | 'axes' | 'geometry' | 'table';
export type CbTab = 'cb-diagram' | 'render3d' | 'cb-axes' | 'cb-table';
export type WorkspaceTab = WhiteMcTab | CbTab;

/** Shared minimal ring specification consumed by the common 3D Gold Render engine */
export interface RingRenderSpec {
  ringOuterDiameter: number; // mm
  ringWidth: number; // mm
  zDepth: number; // mm
}

/** White M/C CNC parameters */
export interface CncParams {
  // Ring geometry
  ringOuterDiameter: number; // mm (D)
  ringWidth: number; // mm (W)

  // Synchronization & Rotary speeds
  syncMode: SyncMode;
  numberOfCuts: number; // cuts per revolution around circumference
  bAxisRpm: number; // B-axis ring clamping rotation (RPM)
  spindleRpm: number; // Horizontal cutting spindle rotation (RPM)

  // Horizontal Spindle Tool & Vertical Z axis
  zDepth: number; // Vertical Z depth of cut (mm)
  spindleRadius: number; // Horizontal cutting spindle radius R_S (mm)
  vToolAngle: number; // V-shape tool included cutting angle (deg)

  // X Axis: left/right movement of head along ring width
  xStart: number; // mm (can be negative or beyond ringWidth)
  xEnd: number; // mm (can be negative or beyond ringWidth)
  xFeed: number; // mm/min

  // Y Axis: perpendicular to X axis (0 = ring center, negative = left, positive = right)
  yOffset: number; // mm

  // C Axis: rotational angle of head (Cycle 1 & optional Cycle 2)
  cStart: number; // deg (-90 to 90)
  cStop: number; // deg (-90 to 90)
  cFeed: number; // deg/min
  enableSecondCycle: boolean; // run a second pass starting again from xStart -> xEnd
  c2Start: number; // Cycle 2 C start angle (deg)
  c2Stop: number; // Cycle 2 C stop angle (deg)

  // A Axis: tilt angle up/down of head where ring is clamped
  aStart: number; // deg (-45 to 45)
  aEnd: number; // deg (-45 to 45)
  aFeed: number; // deg/min

  // Cycle behavior
  cycleMode: CycleMode;
  axisMotionMode: AxisMotionMode;
}

/** CB CNC machine parameters (R-parameter controlled rotary milling machine) */
export interface CbParams {
  // Ring blank geometry
  ringOuterDiameter: number; // mm (D, up to 70 mm)
  ringWidth: number; // mm (W)

  // Round 1 CB R-Parameters (start -> end of ring width)
  rowGapR2: number; // R2: gap between two rows of cutting along ring width (mm)
  depthOfCutR3: number; // R3: Z axis depth of cut (mm)
  feedRateR4: number; // R4: feed rate per revolution of C axis (mm/rev)
  lineAngleR5: number; // R5: angle of the row of cutting along the width (deg)
  lineGapR6: number; // R6: gap between two consecutive cuts along circumference (mm)
  millingSpeedR10: number; // R10: spindle milling speed (RPM)

  // Round 2 CB R-Parameters (optional second round starting again from start -> end of width)
  enableSecondRound: boolean;
  rowGapR2_2: number;
  depthOfCutR3_2: number;
  feedRateR4_2: number;
  lineAngleR5_2: number;
  lineGapR6_2: number;
  millingSpeedR10_2: number;

  // Tool profile (used for exact V-cut width & arc length calculation)
  cutterRadius: number; // mm
  vToolAngle: number; // deg
}

export interface CbPreset {
  id: string;
  name: string;
  summary: string;
  params: CbParams;
}

export interface CbCutMeta {
  rowCount: number;
  cutsPerRow: number;
  effectiveLineGapMm: number;
  cAxisRpm: number;
  surfaceSpeedMpm: number;
  feedPerSpindleRevMm: number;
  cutLengthMm: number;
  vGrooveWidthMm: number;
  rowPositionsMm: number[];
  // Round 2 metadata (populated when enableSecondRound is true)
  round2Enabled: boolean;
  rowCount2: number;
  cutsPerRow2: number;
  rowPositionsMm2: number[];
}

export interface Point2D {
  /** Circumference coordinate in mm (0 .. PI * D) */
  s: number;
  /** Width / X-axis coordinate in mm (can be negative or > ringWidth) */
  x: number;
}

export interface CutRecord {
  index: number; // 1-based cut number across all cycles
  cycle: 1 | 2; // 1st or 2nd machining cycle
  timeSec: number; // seconds from start
  revolution: number; // 1-based revolution index within cycle
  bAngleDeg: number; // 0 .. 360 deg (contact point on ring circumference)
  circumferenceMm: number; // 0 .. PI * D
  xPosMm: number; // head X position along ring width (mm)
  yOffsetMm: number; // head Y offset perpendicular to X (mm)
  cAngleDeg: number; // head C rotational angle (deg)
  aAngleDeg: number; // head A tilt angle up/down (deg)
  effectiveDepthMm: number; // effective normal penetration depth (mm)
  cutLengthMm: number; // calculated cut length from spindle radius & Z depth (mm)
  cutWidthLeftMm: number; // V-groove left half-width (mm)
  cutWidthRightMm: number; // V-groove right half-width (mm)
  cutWidthTotalMm: number; // total surface V-groove width (mm)
  /** Centerline (V-keel) endpoints in unrolled (s, x) space (may extend past 0..circ before wrapping) */
  keelStart: Point2D;
  keelEnd: Point2D;
  /** Exact lenticular V-groove boundary polygon points in unrolled (s, x) space */
  polygon: Point2D[];
  /** Left flank polyline & right flank polyline for crisp line-diagram rendering */
  leftEdge: Point2D[];
  rightEdge: Point2D[];
}

export interface DiagnosticNotice {
  level: 'warning' | 'info';
  code: string;
  message: string;
}

export interface SimulationResult {
  circumferenceMm: number;
  ringRadiusMm: number;
  effectiveCutsPerRev: number;
  pitchMm: number;
  pitchDeg: number;
  nominalFlatCutLengthMm: number;
  nominalVWidthMm: number;
  yContactAngleDeg: number;
  yOutOfRing: boolean;
  cycleCount: 1 | 2;
  cycleDurationSec: number;
  totalRevolutions: number;
  totalCalculatedCuts: number;
  isCapped: boolean;
  cuts: CutRecord[];
  diagnostics: DiagnosticNotice[];
  axisDurationsSec: {
    oneRev: number;
    xTravel: number;
    cTravel: number;
    c2Travel: number;
    aTravel: number;
  };
}

export interface DiagramLayers {
  showKeel: boolean;
  showVEdges: boolean;
  showFacetFill: boolean;
  showToolPath: boolean;
  showGrid: boolean;
}

export interface MachinePreset {
  id: string;
  name: string;
  summary: string;
  params: CncParams;
}
