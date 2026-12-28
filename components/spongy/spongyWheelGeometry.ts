export interface WheelGeometry {
  width: number;
  height: number;
  insetTop: number;
  insetBottom: number;
  dockHeight: number;
  dockTop: number;
  isArabic: boolean;
  cx: number;
  cy: number;
  rTicks: number;
  rProgressRail: number;
  rActionOrbit: number;
  rLabels: number;
  rTokens: number;
  focalDeg: number;
  stepDeg: number;
  minVisibleDeg: number;
  maxVisibleDeg: number;
  fadeStartLowDeg: number;
  fadeStartHighDeg: number;
  spongySize: number;
  botSize: number;
  botOriginX: number;
  botOriginY: number;
  rBots: number;
  botAnglesDeg: [number, number, number];
  focalTokenPoint: { x: number; y: number };
  focalHudBox: {
    top: number;
    left: number;
    width: number;
  };
  dayWheelTop: number;
  dayWheelWidth: number;
  dayWheelHeight: number;
}

export function polarPoint(
  cx: number,
  cy: number,
  radius: number,
  deg: number,
  isArabic: boolean
): { x: number; y: number } {
  'worklet';
  const rad = (deg * Math.PI) / 180;
  const x = isArabic ? cx + radius * Math.cos(rad) : cx - radius * Math.cos(rad);
  const y = cy - radius * Math.sin(rad);
  return { x, y };
}

/**
 * Builds a single closed SVG annular rounded-rectangle capsule path.
 * - Guarantees zero self-intersection and zero broken triangles even for tiny
 *   live slices (10s - 2m) via minimum arc length guard & clamped corner radii.
 * - Supports flat inner seams (`roundStart=false` or `roundEnd=false`) so
 *   adjacent slices of the same task (`work` -> `pause` -> `planned_remaining`)
 *   join into ONE continuous smooth pill on the Nizamy wheel.
 */
export function buildRoundedArcCapsulePath(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startDeg: number,
  endDeg: number,
  cornerRadius: number,
  roundStart: boolean,
  roundEnd: boolean,
  isArabic: boolean
): string {
  'worklet';
  const spanDeg = startDeg - endDeg;
  if (spanDeg <= 0.005 || rOut <= rIn + 0.5) return 'M 0 0';

  const thick = rOut - rIn;
  const rMid = (rIn + rOut) / 2;
  const midArcPx = (spanDeg * Math.PI / 180) * rMid;
  const innerArcPx = (spanDeg * Math.PI / 180) * rIn;

  // Clamp corner radius safely so Bézier corners never cross or invert.
  // When only one end is rounded, nearly the full inner arc is available for it.
  const maxByThick = thick * 0.46;
  const bothRounded = roundStart && roundEnd;
  const maxBySpan = innerArcPx * (bothRounded ? 0.46 : 0.9);
  const effStartR = roundStart ? Math.max(0, Math.min(cornerRadius, maxByThick, maxBySpan)) : 0;
  const effEndR = roundEnd ? Math.max(0, Math.min(cornerRadius, maxByThick, maxBySpan)) : 0;

  const degPerRad = 180 / Math.PI;
  const startOutDelta = (effStartR / rOut) * degPerRad;
  const startInDelta = (effStartR / rIn) * degPerRad;
  const endOutDelta = (effEndR / rOut) * degPerRad;
  const endInDelta = (effEndR / rIn) * degPerRad;

  const outStartDeg = Math.max(endDeg, startDeg - startOutDelta);
  const outEndDeg = Math.min(outStartDeg, endDeg + endOutDelta);
  const inEndDeg = Math.max(endDeg, Math.min(startDeg, endDeg + endInDelta));
  const inStartDeg = Math.max(inEndDeg, startDeg - startInDelta);

  const sweepOuter = isArabic ? 1 : 0;
  const sweepInner = isArabic ? 0 : 1;
  const largeOuter = outStartDeg - outEndDeg > 180 ? 1 : 0;
  const largeInner = inStartDeg - inEndDeg > 180 ? 1 : 0;

  // Key control & anchor points around the annular rectangle
  const pOutStart = polarPoint(cx, cy, rOut, outStartDeg, isArabic);
  const pOutEnd = polarPoint(cx, cy, rOut, outEndDeg, isArabic);
  const pOutEndCorner = polarPoint(cx, cy, rOut, endDeg, isArabic);
  const pEndCapOut = polarPoint(cx, cy, rOut - effEndR, endDeg, isArabic);
  const pEndCapIn = polarPoint(cx, cy, rIn + effEndR, endDeg, isArabic);
  const pInEndCorner = polarPoint(cx, cy, rIn, endDeg, isArabic);
  const pInEnd = polarPoint(cx, cy, rIn, inEndDeg, isArabic);
  const pInStart = polarPoint(cx, cy, rIn, inStartDeg, isArabic);
  const pInStartCorner = polarPoint(cx, cy, rIn, startDeg, isArabic);
  const pStartCapIn = polarPoint(cx, cy, rIn + effStartR, startDeg, isArabic);
  const pStartCapOut = polarPoint(cx, cy, rOut - effStartR, startDeg, isArabic);
  const pOutStartCorner = polarPoint(cx, cy, rOut, startDeg, isArabic);

  if (midArcPx < 0.01) return 'M 0 0';

  let d = `M ${pOutStart.x.toFixed(2)} ${pOutStart.y.toFixed(2)}`;
  // Outer arc from start -> end
  if (outStartDeg - outEndDeg > 0.005) {
    d += ` A ${rOut.toFixed(2)} ${rOut.toFixed(2)} 0 ${largeOuter} ${sweepOuter} ${pOutEnd.x.toFixed(2)} ${pOutEnd.y.toFixed(2)}`;
  }
  // End outer corner + end radial cap + end inner corner
  if (effEndR > 0.05) {
    d += ` Q ${pOutEndCorner.x.toFixed(2)} ${pOutEndCorner.y.toFixed(2)} ${pEndCapOut.x.toFixed(2)} ${pEndCapOut.y.toFixed(2)}`;
  }
  d += ` L ${pEndCapIn.x.toFixed(2)} ${pEndCapIn.y.toFixed(2)}`;
  if (effEndR > 0.05) {
    d += ` Q ${pInEndCorner.x.toFixed(2)} ${pInEndCorner.y.toFixed(2)} ${pInEnd.x.toFixed(2)} ${pInEnd.y.toFixed(2)}`;
  }
  // Inner arc from end -> start
  if (inStartDeg - inEndDeg > 0.005) {
    d += ` A ${rIn.toFixed(2)} ${rIn.toFixed(2)} 0 ${largeInner} ${sweepInner} ${pInStart.x.toFixed(2)} ${pInStart.y.toFixed(2)}`;
  }
  // Start inner corner + start radial cap + start outer corner
  if (effStartR > 0.05) {
    d += ` Q ${pInStartCorner.x.toFixed(2)} ${pInStartCorner.y.toFixed(2)} ${pStartCapIn.x.toFixed(2)} ${pStartCapIn.y.toFixed(2)}`;
  }
  d += ` L ${pStartCapOut.x.toFixed(2)} ${pStartCapOut.y.toFixed(2)}`;
  if (effStartR > 0.05) {
    d += ` Q ${pOutStartCorner.x.toFixed(2)} ${pOutStartCorner.y.toFixed(2)} ${pOutStart.x.toFixed(2)} ${pOutStart.y.toFixed(2)}`;
  }
  return `${d} Z`;
}

export function computeWheelGeometry(
  width: number,
  height: number,
  insetTop: number,
  insetBottom: number,
  isArabic: boolean
): WheelGeometry {
  const safeW = Math.max(width, 320);
  const safeH = Math.max(height, 560);
  const clampedW = Math.min(safeW, 520);
  const scale = clampedW / 390;
  const dockHeight = 60 + Math.max(insetBottom, 0);
  const dockTop = safeH - dockHeight;
  const horizontalShift = (safeW - clampedW) / 2;

  // Layer 1: Spongy corner hub (actual PNG fur reaches ~0.96 * size)
  const spongySize = Math.round(Math.min(Math.max(clampedW * 0.41, 146), 178));
  const spongyFurRadius = Math.round(spongySize * 0.96);

  // Layer 2: 3 Specialist Bots (cleanly outside Spongy's fur + labels above tab dock)
  const botSize = Math.round(Math.min(Math.max(62 * scale, 56), 68));
  const botOriginLocalX = clampedW + 4;
  const botOriginX = isArabic
    ? safeW - (horizontalShift + botOriginLocalX)
    : horizontalShift + botOriginLocalX;
  const botOriginY = dockTop + 4;
  const rBots = spongyFurRadius + Math.round(botSize * 0.5) + Math.round(46 * scale);
  const botAnglesDeg: [number, number, number] = [27, 53, 79];

  // Layer 3: Semicircular Wheel Chron (strict non-overlapping 4-gap radial stack)
  const cxLocal = clampedW + Math.round(210 * scale);
  const cx = isArabic ? safeW - (horizontalShift + cxLocal) : horizontalShift + cxLocal;
  const cy = dockTop - Math.round(185 * scale);

  const rTicks = Math.round(540 * scale);
  const rProgressRail = rTicks + Math.round(25 * scale);
  const rActionOrbit = rProgressRail + Math.round(24 * scale);
  const rLabels = rTicks - Math.round(50 * scale);
  const rTokens = rLabels - Math.round(66 * scale);

  const isCompactH = safeH < 720;
  const focalDeg = isCompactH ? 15 : 19;
  // True continuous chronometer scale: degrees per REAL hour.
  const stepDeg = isCompactH ? 21 : 23;

  const minVisibleDeg = -16;
  const fadeStartLowDeg = 2;
  const fadeStartHighDeg = isCompactH ? 34 : 46;
  const maxVisibleDeg = isCompactH ? 52 : 64;

  const focalTokenPoint = polarPoint(cx, cy, rTokens, focalDeg, isArabic);
  const popoverW = Math.min(264, safeW - 32);
  const popoverLeft = Math.max(
    16,
    Math.min(safeW - popoverW - 16, focalTokenPoint.x - popoverW / 2)
  );
  const popoverTop = Math.max(
    insetTop + 66,
    Math.min(dockTop - 190, focalTokenPoint.y - 134)
  );

  const dayWheelTop = insetTop + 62;
  const dayWheelWidth = 144;
  const dayWheelHeight = isCompactH ? 144 : 164;

  return {
    width: safeW,
    height: safeH,
    insetTop,
    insetBottom,
    dockHeight,
    dockTop,
    isArabic,
    cx,
    cy,
    rTicks,
    rProgressRail,
    rActionOrbit,
    rLabels,
    rTokens,
    focalDeg,
    stepDeg,
    minVisibleDeg,
    maxVisibleDeg,
    fadeStartLowDeg,
    fadeStartHighDeg,
    spongySize,
    botSize,
    botOriginX,
    botOriginY,
    rBots,
    botAnglesDeg,
    focalTokenPoint,
    focalHudBox: {
      top: popoverTop,
      left: popoverLeft,
      width: popoverW,
    },
    dayWheelTop,
    dayWheelWidth,
    dayWheelHeight,
  };
}
