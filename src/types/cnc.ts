export type SyncMode = 'drive-spindle' | 'drive-b-axis' | 'independent';

export type AxisMotionMode = 'ramp' | 'oscillate';

export type CycleMode = 'single-rev' | 'full-cycle';

export type WorkspaceTab = 'diagram' | 'render3d' | 'axes' | 'geometry' | 'table';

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
