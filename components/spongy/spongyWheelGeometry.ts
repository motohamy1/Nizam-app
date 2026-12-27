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
