export const CARD_GAP = 6;
export const MIN_CARD_HEIGHT = 40;
export const QUIET_MIN_GAP_MIN = 180;
export const QUIET_BAND_HEIGHT = 52;
export const EMPTY_DAY_HEIGHT = 150;

export interface BentoInput {
  id: string;
  /** Minutes since the user's day started. */
  startOffsetMin: number;
  durationMinutes: number;
}

export interface BentoNode<T extends BentoInput> {
  item: T;
  lane: number;
  lanes: number;
  top: number;
  height: number;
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
  yForMinute: (minute: number) => number;
  minuteForY: (y: number) => number;
}

/**
 * Proportional "bento" layout: a card's height follows its duration, overlapping
 * cards share lanes, and long empty stretches collapse into slim quiet bands.
 * A short card is stretched to MIN_CARD_HEIGHT; the stretch counts as occupied
 * time so neighbours never overlap it.
 */
export function computeBentoLayout<T extends BentoInput>(
  items: T[],
  windowLengthMin: number,
  pxPerHour: number
): BentoLayout<T> {
  const minDuration = (MIN_CARD_HEIGHT / pxPerHour) * 60;

  const prepared = items
    .map((item) => {
      const start = Math.max(0, Math.min(windowLengthMin - 1, item.startOffsetMin));
      const effective = Math.max(item.durationMinutes, minDuration);
      return { item, start, end: start + effective };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  // Lanes: group overlapping cards into clusters, then fill columns greedily.
  const laneOf = new Map<string, { lane: number; lanes: number }>();
  let cluster: typeof prepared = [];
  let clusterEnd = -1;
  const flush = () => {
    if (!cluster.length) return;
    const laneEnds: number[] = [];
    const assigned = cluster.map((node) => {
      let lane = laneEnds.findIndex((end) => node.start >= end);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(node.end);
      } else {
        laneEnds[lane] = node.end;
      }
      return { id: node.item.id, lane };
    });
    assigned.forEach(({ id, lane }) => laneOf.set(id, { lane, lanes: laneEnds.length }));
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
    return {
      item: p.item,
      lane: lane.lane,
      lanes: lane.lanes,
      top: y0 + CARD_GAP / 2,
      height: Math.max(MIN_CARD_HEIGHT - CARD_GAP, y1 - y0 - CARD_GAP),
    };
  });

  return { nodes, segments, totalHeight: top, isEmpty, yForMinute, minuteForY };
}
