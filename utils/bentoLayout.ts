export const CARD_GAP = 6;
export const MIN_CARD_HEIGHT = 42;
export const POINT_NODE_HEIGHT = 40;
export const POINT_TO_BLOCK_MIN = 20;
export const QUIET_MIN_GAP_MIN = 180;
export const QUIET_BAND_HEIGHT = 52;
export const EMPTY_DAY_HEIGHT = 150;

export interface BentoInput {
  id: string;
  /** Minutes since the user's day started. */
  startOffsetMin: number;
  durationMinutes: number;
  /** True for untimed point-in-time nodes and early count-up tasks. */
  isPoint?: boolean;
}

export interface BentoNode<T extends BentoInput> {
  item: T;
  lane: number;
  lanes: number;
  top: number;
  height: number;
  isPoint: boolean;
}

export interface RailMark {
  y: number;
  minuteOffset: number;
  minuteOfDay: number;
  kind: 'hour' | 'anchor';
}

export interface BentoSegment {
  startMin: number;
  endMin: number;
  top: number;
  height: number;
  quiet: boolean;
}

export interface BentoLayout<T extends BentoInput> {
  nodes: BentoNode<T>[];
  segments: BentoSegment[];
  totalHeight: number;
  isEmpty: boolean;
  maxLanes: number;
  yForMinute: (minute: number) => number;
  minuteForY: (y: number) => number;
}

/**
 * Proportional "bento" layout: a card's height follows its duration, overlapping
 * cards share lanes, and long empty stretches collapse into slim quiet bands.
 * Point nodes (untimed tasks and early count-up tasks) reserve POINT_NODE_HEIGHT
 * so neighbouring items never collide with them.
 */
export function computeBentoLayout<T extends BentoInput>(
  items: T[],
  windowLengthMin: number,
  pxPerHour: number,
  nowMinute?: number | null
): BentoLayout<T> {
  const minDuration = (MIN_CARD_HEIGHT / pxPerHour) * 60;
  const pointDuration = (POINT_NODE_HEIGHT / pxPerHour) * 60;
  const nowSplit =
    typeof nowMinute === 'number' && Number.isFinite(nowMinute)
      ? Math.max(0, Math.min(windowLengthMin, nowMinute))
      : null;

  const prepared = items
    .map((item) => {
      const start = Math.max(0, Math.min(windowLengthMin - 1, item.startOffsetMin));
      const isPoint = Boolean(item.isPoint);
      const effective = isPoint
        ? pointDuration
        : Math.max(item.durationMinutes, minDuration);
      return { item, start, end: start + effective, isPoint };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  // Stack untimed point nodes vertically by default instead of squeezing them side-by-side.
  let prevPointEnd = -Infinity;
  for (const node of prepared) {
    if (!node.isPoint) continue;
    if (node.start < prevPointEnd) {
      const span = node.end - node.start;
      node.start = prevPointEnd;
      node.end = prevPointEnd + span;
    }
    prevPointEnd = node.end;
  }
  prepared.sort((a, b) => a.start - b.start || b.end - a.end);

  // Lanes: group overlapping cards into clusters, then fill columns greedily.
  let maxLanes = 1;
  const laneOf = new Map<string, { lane: number; lanes: number }>();
  let cluster: typeof prepared = [];
  let clusterEnd = -1;
  const flush = () => {
    if (!cluster.length) return;
    const laneEnds: number[] = [];
    const assigned = cluster.map((node) => {
      let lane = laneEnds.findIndex((end) => node.start >= end - 1e-4);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(node.end);
      } else {
        laneEnds[lane] = node.end;
      }
      return { id: node.item.id, lane };
    });
    const clusterLanes = Math.max(1, laneEnds.length);
    if (clusterLanes > maxLanes) maxLanes = clusterLanes;
    assigned.forEach(({ id, lane }) => laneOf.set(id, { lane, lanes: clusterLanes }));
    cluster = [];
  };
  prepared.forEach((node) => {
    if (cluster.length && node.start >= clusterEnd) flush();
    cluster.push(node);
    clusterEnd = cluster.length === 1 ? node.end : Math.max(clusterEnd, node.end);
  });
  flush();

  const totalMin = Math.max(windowLengthMin, ...prepared.map((p) => p.end), 0);

  // Occupied time, merged.
  const occupied: { start: number; end: number }[] = [];
  prepared.forEach((p) => {
    const last = occupied[occupied.length - 1];
    if (last && p.start <= last.end) last.end = Math.max(last.end, p.end);
    else occupied.push({ start: p.start, end: p.end });
  });

  const segments: BentoSegment[] = [];
  let cursor = 0;
  let top = 0;
  const push = (startMin: number, endMin: number, quiet: boolean) => {
    if (endMin <= startMin) return;
    const height = quiet ? QUIET_BAND_HEIGHT : ((endMin - startMin) * pxPerHour) / 60;
    const prev = segments[segments.length - 1];
    if (prev && !prev.quiet && !quiet) {
      prev.endMin = endMin;
      prev.height += height;
    } else {
      segments.push({ startMin, endMin, top, height, quiet });
    }
    top += height;
  };
  const pushGap = (startMin: number, endMin: number) => {
    // A quiet band compresses hours into QUIET_BAND_HEIGHT, so any minute inside
    // it (including "now") has no faithful y. Split the gap at "now" first so
    // the NOW marker always sits on a real chronological boundary.
    if (
      nowSplit !== null &&
      nowSplit > startMin &&
      nowSplit < endMin &&
      endMin - startMin >= QUIET_MIN_GAP_MIN
    ) {
      pushGap(startMin, nowSplit);
      pushGap(nowSplit, endMin);
      return;
    }
    if (endMin - startMin >= QUIET_MIN_GAP_MIN) push(startMin, endMin, true);
    else push(startMin, endMin, false);
  };

  const isEmpty = occupied.length === 0;
  if (isEmpty) {
    segments.push({ startMin: 0, endMin: totalMin, top: 0, height: EMPTY_DAY_HEIGHT, quiet: true });
    top = EMPTY_DAY_HEIGHT;
  } else {
    occupied.forEach((block) => {
      pushGap(cursor, block.start);
      push(block.start, block.end, false);
      cursor = block.end;
    });
    pushGap(cursor, totalMin);
  }

  const yForMinute = (minute: number) => {
    const seg =
      segments.find((s) => minute >= s.startMin && minute <= s.endMin) ??
      (minute < 0 ? segments[0] : segments[segments.length - 1]);
    const span = seg.endMin - seg.startMin || 1;
    const t = Math.max(0, Math.min(1, (minute - seg.startMin) / span));
    return seg.top + t * seg.height;
  };

  const minuteForY = (y: number) => {
    const seg =
      segments.find((s) => y >= s.top && y <= s.top + s.height) ??
      (y < 0 ? segments[0] : segments[segments.length - 1]);
    const t = Math.max(0, Math.min(1, (y - seg.top) / (seg.height || 1)));
    return seg.startMin + t * (seg.endMin - seg.startMin);
  };

  const nodes: BentoNode<T>[] = prepared.map((p) => {
    const lane = laneOf.get(p.item.id) ?? { lane: 0, lanes: 1 };
    const y0 = yForMinute(p.start);
    const y1 = yForMinute(p.end);
    if (p.isPoint) {
      return {
        item: p.item,
        lane: lane.lane,
        lanes: lane.lanes,
        top: y0,
        height: Math.max(32, POINT_NODE_HEIGHT - 4),
        isPoint: true,
      };
    }
    return {
      item: p.item,
      lane: lane.lane,
      lanes: lane.lanes,
      top: y0,
      height: Math.max(MIN_CARD_HEIGHT - CARD_GAP, y1 - y0 - CARD_GAP),
      isPoint: false,
    };
  });

  return { nodes, segments, totalHeight: top, isEmpty, maxLanes, yForMinute, minuteForY };
}

/**
 * Generates collision-free time rail marks combining exact node start anchors
 * (so isolated blocks like 10:02->10:32 never sit next to a blank rail) and
 * whole-hour markers inside non-quiet segments.
 */
export function computeRailMarks<T extends BentoInput>(
  layout: BentoLayout<T>,
  windowStartMinutes: number,
  windowLengthMinutes: number,
  minSpacingPx = 18
): RailMark[] {
  const placed: RailMark[] = [];

  const canPlace = (y: number) => placed.every((m) => Math.abs(m.y - y) >= minSpacingPx);

  // 1. Prioritize exact start anchors for every scheduled node so every card
  //    or point node aligns visually with its real start time.
  const orderedNodes = [...layout.nodes].sort((a, b) => a.item.startOffsetMin - b.item.startOffsetMin);
  for (const node of orderedNodes) {
    const minuteOffset = Math.max(0, node.item.startOffsetMin);
    // Align rail ticks dead-on the card's top border, or the vertical center of a point node.
    const y = node.isPoint ? node.top + node.height / 2 : node.top;
    // Floor consistently with Date.getMinutes() so tick and card labels always match.
    const minuteOfDay = windowStartMinutes + Math.floor(minuteOffset + 1e-6);
    const isExactHour = ((minuteOfDay % 60) + 60) % 60 === 0;
    if (canPlace(y)) {
      placed.push({
        y,
        minuteOffset,
        minuteOfDay,
        kind: isExactHour ? 'hour' : 'anchor',
      });
    }
  }

  // 2. Fill whole-hour labels inside non-quiet segments wherever space permits.
  const firstHourStep = Math.ceil(windowStartMinutes / 60) * 60 - windowStartMinutes;
  for (let m = firstHourStep; m <= windowLengthMinutes; m += 60) {
    if (m < 0) continue;
    const seg = layout.segments.find((s) => m >= s.startMin && m <= s.endMin);
    if (!seg || seg.quiet) continue;
    const y = layout.yForMinute(m);
    if (canPlace(y)) {
      placed.push({
        y,
        minuteOffset: m,
        minuteOfDay: windowStartMinutes + m,
        kind: 'hour',
      });
    }
  }

  return placed.sort((a, b) => a.y - b.y);
}
