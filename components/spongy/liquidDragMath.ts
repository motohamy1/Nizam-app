export type LiquidVariantName =
  | 'portal'
  | 'carousel'
  | 'prism'
  | 'silk'
  | 'ripple'
  | 'pill'
  | 'droplet';

export interface LiquidVariantConfig {
  duration: number;
  dragSensitivity: number;
  distortion: number;
  dispersion: number;
  shine: number;
  rotateContent: boolean;
  edgeThickness: number;
  skewFactor: number;
  scaleDip: number;
  parallaxFactor: number;
  accentA: string;
  accentB: string;
  sheenColor: string;
  highlightOpacity: number;
  bandOpacity: number;
}

export const LIQUID_VARIANTS: Record<LiquidVariantName, LiquidVariantConfig> = {
  portal: {
    duration: 0.46,
    dragSensitivity: 1.08,
    distortion: 0.92,
    dispersion: 0.88,
    shine: 0.92,
    rotateContent: false,
    edgeThickness: 30,
    skewFactor: 0,
    scaleDip: 0,
    parallaxFactor: 0.14,
    accentA: '#00E8DE',
    accentB: '#C084FC',
    sheenColor: '#FFFFFF',
    highlightOpacity: 0.34,
    bandOpacity: 0.16,
  },
  carousel: {
    duration: 0.65,
    dragSensitivity: 1.0,
    distortion: 1.0,
    dispersion: 1.0,
    shine: 1.0,
    rotateContent: false,
    edgeThickness: 28,
    skewFactor: 3.0,
    scaleDip: 0.04,
    parallaxFactor: 0.26,
    accentA: '#00E8DE',
    accentB: '#FB7185',
    sheenColor: '#FFFFFF',
    highlightOpacity: 0.38,
    bandOpacity: 0.16,
  },
  prism: {
    duration: 0.56,
    dragSensitivity: 1.15,
    distortion: 0.92,
    dispersion: 1.25,
    shine: 1.1,
    rotateContent: true,
    edgeThickness: 26,
    skewFactor: 4.2,
    scaleDip: 0.05,
    parallaxFactor: 0.28,
    accentA: '#00E8DE',
    accentB: '#FB7185',
    sheenColor: '#FFFFFF',
    highlightOpacity: 0.44,
    bandOpacity: 0.2,
  },
  silk: {
    duration: 0.68,
    dragSensitivity: 1.0,
    distortion: 0.58,
    dispersion: 0.55,
    shine: 0.78,
    rotateContent: false,
    edgeThickness: 22,
    skewFactor: 1.4,
    scaleDip: 0.02,
    parallaxFactor: 0.2,
    accentA: '#E5F19D',
    accentB: '#DBD4FD',
    sheenColor: '#FAF7EE',
    highlightOpacity: 0.28,
    bandOpacity: 0.11,
  },
  ripple: {
    duration: 0.38,
    dragSensitivity: 1.2,
    distortion: 0.62,
    dispersion: 0.72,
    shine: 1.15,
    rotateContent: false,
    edgeThickness: 20,
    skewFactor: 1.8,
    scaleDip: 0.022,
    parallaxFactor: 0.18,
    accentA: '#DBD4FD',
    accentB: '#00E8DE',
    sheenColor: '#FFFFFF',
    highlightOpacity: 0.36,
    bandOpacity: 0.15,
  },
  pill: {
    duration: 0.34,
    dragSensitivity: 1.15,
    distortion: 0.7,
    dispersion: 0.68,
    shine: 1.05,
    rotateContent: false,
    edgeThickness: 12,
    skewFactor: 0,
    scaleDip: 0.06,
    parallaxFactor: 0,
    accentA: '#00E8DE',
    accentB: '#C084FC',
    sheenColor: '#FFFFFF',
    highlightOpacity: 0.45,
    bandOpacity: 0.18,
  },
  droplet: {
    duration: 0.42,
    dragSensitivity: 1.25,
    distortion: 0.78,
    dispersion: 0.85,
    shine: 1.08,
    rotateContent: true,
    edgeThickness: 18,
    skewFactor: 2.6,
    scaleDip: 0.036,
    parallaxFactor: 0.22,
    accentA: '#E5F19D',
    accentB: '#DEFEF9',
    sheenColor: '#FFFFFF',
    highlightOpacity: 0.34,
    bandOpacity: 0.14,
  },
};

export function clampNum(n: number, min: number, max: number): number {
  'worklet';
  return Math.min(max, Math.max(min, n));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  'worklet';
  const t = clampNum((x - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function bell(x: number): number {
  'worklet';
  return Math.exp(-x * x);
}

export function tanhApprox(x: number): number {
  'worklet';
  const c = clampNum(x, -4, 4);
  const e2 = Math.exp(2 * c);
  return (e2 - 1) / (e2 + 1);
}

export interface LiquidCurveParams {
  width: number;
  height: number;
  progress: number;
  velocity: number;
  pointerY: number;
  distortion: number;
  rtl: boolean;
}

export interface LiquidEdgeMetrics {
  amount: number;
  speed: number;
  glint: number;
  edgeNormX: number;
  bowNorm: number;
  curlTop: number;
  curlMid: number;
  curlBot: number;
  apexX: number;
  apexY: number;
  topX: number;
  bottomX: number;
}

export function computeLiquidEdgeMetrics(params: LiquidCurveParams): LiquidEdgeMetrics {
  'worklet';
  const { width, height, progress, velocity, pointerY, distortion, rtl } = params;
  const p = clampNum(progress, 0, 1);
  const amount = smoothstep(0.0, 0.18, Math.min(p, 1.0 - p));
  const rawSpeed = clampNum(velocity, -3.0, 3.0);
  const speed = rtl ? -rawSpeed : rawSpeed;
  const py = clampNum(pointerY, 0.08, 0.92);

  const bowAt = (uvY: number) => bell((uvY - py) * 3.45);
  const curlAt = (uvY: number) => Math.cos(uvY * 6.28 - 0.45) * 0.017 * distortion;

  const baseNorm = 1.125 - 1.25 * p;
  const velShift = 0.035 * speed * distortion;
  const bowPush = -0.185 * tanhApprox(speed * 0.62) * distortion;

  const normXAt = (uvY: number) =>
    baseNorm + amount * (curlAt(uvY) + velShift + bowPush * bowAt(uvY));

  const toScreenX = (normX: number) => {
    const x = rtl ? 1 - normX : normX;
    return x * width;
  };

  const topNorm = normXAt(0.0);
  const midNorm = normXAt(py);
  const botNorm = normXAt(1.0);

  return {
    amount,
    speed,
    glint: smoothstep(-1.25, 1.25, speed),
    edgeNormX: rtl ? 1 - baseNorm : baseNorm,
    bowNorm: bowPush * amount,
    curlTop: curlAt(0.15) * amount,
    curlMid: curlAt(0.5) * amount,
    curlBot: curlAt(0.85) * amount,
    apexX: toScreenX(midNorm),
    apexY: py * height,
    topX: toScreenX(topNorm),
    bottomX: toScreenX(botNorm),
  };
}

export function buildLiquidMeniscusPath(
  width: number,
  height: number,
  progress: number,
  velocity: number,
  pointerY: number,
  distortion: number,
  rtl: boolean,
  offsetX: number,
  closeSide: 'none' | 'left' | 'right' = 'none'
): string {
  'worklet';
  if (width <= 0 || height <= 0) return '';
  const p = clampNum(progress, 0, 1);
  const amount = smoothstep(0.0, 0.18, Math.min(p, 1.0 - p));
  const rawSpeed = clampNum(velocity, -3.0, 3.0);
  const speed = rtl ? -rawSpeed : rawSpeed;
  const py = clampNum(pointerY, 0.08, 0.92);

  const baseNorm = 1.125 - 1.25 * p;
  const velShift = 0.035 * speed * distortion;
  const bowPush = -0.185 * tanhApprox(speed * 0.62) * distortion;

  const sampleX = (uvY: number) => {
    const bow = bell((uvY - py) * 3.45);
    const curl = Math.cos(uvY * 6.28 - 0.45) * 0.017 * distortion;
    const ridgeWave = Math.sin(uvY * 14.0 - p * 4.0) * 0.008 * distortion;
    const normX = baseNorm + amount * (curl + ridgeWave + velShift + bowPush * bow);
    const sx = (rtl ? 1 - normX : normX) * width + offsetX;
    return sx;
  };

  const steps = 6;
  const ys: number[] = [];
  const xs: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    ys.push(u * height);
    xs.push(sampleX(u));
  }

  let d = `M ${xs[0].toFixed(1)} ${ys[0].toFixed(1)}`;
  for (let i = 0; i < steps; i++) {
    const x0 = xs[i];
    const y0 = ys[i];
    const x1 = xs[i + 1];
    const y1 = ys[i + 1];
    const midY = ((y0 + y1) * 0.5).toFixed(1);
    d += ` C ${x0.toFixed(1)} ${midY}, ${x1.toFixed(1)} ${midY}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }

  if (closeSide === 'right') {
    d += ` L ${width.toFixed(1)} ${height.toFixed(1)} L ${width.toFixed(1)} 0 Z`;
  } else if (closeSide === 'left') {
    d += ` L 0 ${height.toFixed(1)} L 0 0 Z`;
  }

  return d;
}

export function liquidSpringStep(
  position: number,
  velocity: number,
  target: number,
  dt: number,
  omega = 20
): { position: number; velocity: number } {
  'worklet';
  const safeDt = clampNum(dt, 0.001, 0.05);
  const offset = position - target;
  const decay = Math.exp(-omega * safeDt);
  const travel = (velocity + omega * offset) * safeDt;
  let nextPos = target + (offset + travel) * decay;
  let nextVel = (velocity - omega * travel) * decay;
  if (Math.abs(target - nextPos) < 0.0001 && Math.abs(nextVel) < 0.001) {
    nextPos = target;
    nextVel = 0;
  }
  return { position: nextPos, velocity: nextVel };
}

export function momentumReleaseEase(tRaw: number, momentum: number | null): number {
  'worklet';
  const t = clampNum(tRaw, 0, 1);
  if (momentum === null) {
    return t * t * (3 - 2 * t);
  }
  const slope = 1 - clampNum(momentum, 0, 1);
  const denom = 1 - (1 + 7 * slope) * Math.exp(-7);
  if (Math.abs(denom) < 0.0001) return t;
  return (1 - (1 + 7 * t * slope) * Math.exp(-7 * t)) / denom;
}

export function atLoopIndex(index: number, count: number, loop: boolean): number {
  'worklet';
  if (count <= 0) return 0;
  if (loop) {
    return ((index % count) + count) % count;
  }
  return Math.min(count - 1, Math.max(0, index));
}
