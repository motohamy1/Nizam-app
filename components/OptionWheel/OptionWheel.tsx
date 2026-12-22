import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

export const DAYS_OF_WEEK = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export interface OptionWheelProps {
  items?: readonly string[];
  defaultSelected?: number;
  onChange?: (index: number, item: string) => void;
  onDragStateChange?: (dragging: boolean) => void;
  textColor?: string;
  activeColor?: string;
  side?: 'left' | 'right';
  fontSize?: number;
  spacing?: number;
  curve?: number;
  tilt?: number;
  blur?: number;
  fade?: number;
  minOpacity?: number;
  smoothing?: number;
  inset?: number;
  loop?: boolean;
  draggable?: boolean;
  width?: number;
  height?: number;
  showIndicator?: boolean;
  indicatorColor?: string;
  style?: StyleProp<ViewStyle>;
}

const REM_PX = 16;

function parseHexColor(color: string): [number, number, number] | null {
  const clean = color.trim().replace('#', '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function blendColor(from: string, to: string, progress: number): string {
  const clamped = Math.max(0, Math.min(1, progress));
  const a = parseHexColor(from);
  const b = parseHexColor(to);
  if (!a || !b) {
    return clamped >= 0.5 ? to : from;
  }
  const r = Math.round(a[0] + (b[0] - a[0]) * clamped);
  const g = Math.round(a[1] + (b[1] - a[1]) * clamped);
  const bl = Math.round(a[2] + (b[2] - a[2]) * clamped);
  return `rgb(${r}, ${g}, ${bl})`;
}

export const OptionWheel: React.FC<OptionWheelProps> = ({
  items = DAYS_OF_WEEK,
  defaultSelected = 0,
  onChange,
  onDragStateChange,
  textColor = '#949BA8',
  activeColor = '#F3F4F6',
  side = 'left',
  fontSize = 1.125,
  spacing = 1.45,
  curve = 1,
  tilt = 9,
  blur = 1,
  fade = 0.3,
  minOpacity = 0.06,
  smoothing = 200,
  inset = 24,
  loop = false,
  draggable = true,
  width = 144,
  height = 204,
  showIndicator = true,
  indicatorColor = '#3B82F6',
  style,
}) => {
  const count = items.length;
  const clampedDefault = count > 0 ? Math.max(0, Math.min(count - 1, defaultSelected)) : 0;
  const [position, setPosition] = useState(clampedDefault);
  const [selectedIndex, setSelectedIndex] = useState(clampedDefault);

  const rootRef = useRef<ComponentRef<typeof View> | null>(null);
  const posRef = useRef(clampedDefault);
  const targetRef = useRef(clampedDefault);
  const selectedRef = useRef(clampedDefault);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef(0);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStartRef = useRef(clampedDefault);
  const onChangeRef = useRef(onChange);
  const onDragStateChangeRef = useRef(onDragStateChange);

  onChangeRef.current = onChange;
  onDragStateChangeRef.current = onDragStateChange;

  const fontSizePx = Math.max(fontSize * REM_PX, 1);
  const rowH = Math.max(fontSizePx * spacing, 1);
  const tiltRad = (tilt * Math.PI) / 180;
  const radius = tiltRad > 0.0005 ? rowH / tiltRad : 0;
  const mirror = side === 'right' ? -1 : 1;

  const runFrame = useCallback(
    (now: number) => {
      const dt = Math.min((now - lastRef.current) / 1000, 0.05);
      lastRef.current = now;
      const tau = Math.max(smoothing, 1) / 1000;
      const k = 1 - Math.exp(-dt / tau);
      const target = targetRef.current;
      const cur = posRef.current;
      let next = cur + (target - cur) * k;
      const settled = Math.abs(target - next) < 0.001;
      if (settled) next = target;
      posRef.current = next;
      setPosition(next);
      rafRef.current = settled ? null : requestAnimationFrame(runFrame);
    },
    [smoothing]
  );

  const startLoop = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
    }
    lastRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    rafRef.current = requestAnimationFrame(runFrame);
  }, [runFrame]);

  const applyTarget = useCallback(
    (value: number, snap: boolean) => {
      if (count === 0) return;
      let next = value;
      if (!loop) {
        next = Math.min(Math.max(next, 0), Math.max(count - 1, 0));
      }
      if (snap) {
        next = Math.round(next);
      }
      targetRef.current = next;
      const idx = ((Math.round(next) % count) + count) % count;
      if (idx !== selectedRef.current) {
        selectedRef.current = idx;
        setSelectedIndex(idx);
        onChangeRef.current?.(idx, items[idx]);
      }
      startLoop();
    },
    [count, items, loop, startLoop]
  );

  const handleItemPress = useCallback(
    (index: number) => {
      if (count === 0) return;
      const cur = targetRef.current;
      let delta = index - (((cur % count) + count) % count);
      if (loop && count > 1) {
        if (delta > count / 2) delta -= count;
        else if (delta < -count / 2) delta += count;
      }
      applyTarget(cur + delta, true);
    },
    [applyTarget, count, loop]
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          draggable && Math.abs(gesture.dy) > 5,
        onMoveShouldSetPanResponder: (_, gesture) =>
          draggable && Math.abs(gesture.dy) > 5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          dragStartRef.current = targetRef.current;
          onDragStateChangeRef.current?.(true);
        },
        onPanResponderMove: (_, gesture) => {
          applyTarget(dragStartRef.current - gesture.dy / rowH, false);
        },
        onPanResponderRelease: () => {
          applyTarget(targetRef.current, true);
          onDragStateChangeRef.current?.(false);
        },
        onPanResponderTerminate: () => {
          applyTarget(targetRef.current, true);
          onDragStateChangeRef.current?.(false);
        },
      }),
    [applyTarget, draggable, rowH]
  );

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = rootRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 24 : e.deltaY;
      const step = Math.max(-1, Math.min(1, delta / rowH));
      applyTarget(targetRef.current + step, false);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = setTimeout(() => applyTarget(targetRef.current, true), 140);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        applyTarget(Math.round(targetRef.current) - 1, true);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        applyTarget(Math.round(targetRef.current) + 1, true);
      }
    };

    node.addEventListener('wheel', handleWheel, { passive: false });
    node.addEventListener('keydown', handleKeyDown);
    return () => {
      node.removeEventListener('wheel', handleWheel);
      node.removeEventListener('keydown', handleKeyDown);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    };
  }, [applyTarget, rowH]);

  useEffect(
    () => () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    },
    []
  );

  const webRootProps =
    Platform.OS === 'web'
      ? ({
          role: 'listbox',
          tabIndex: 0,
        } as object)
      : {};

  return (
    <View
      ref={rootRef}
      style={[styles.root, { width, height }, style]}
      {...panResponder.panHandlers}
      {...webRootProps}
    >
      {showIndicator && (
        <View
          pointerEvents="none"
          style={[
            styles.indicator,
            side === 'right' ? { right: Math.max(8, inset - 14) } : { left: Math.max(8, inset - 14) },
            { backgroundColor: indicatorColor },
          ]}
        />
      )}
      {items.map((label, index) => {
        let d = index - position;
        if (loop && count > 1) {
          d = ((d % count) + count) % count;
          if (d > count / 2) d -= count;
        }
        const dist = Math.abs(d);
        let x = 0;
        let y = d * rowH;
        let rot = 0;
        if (radius > 0) {
          const ang = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, d * tiltRad));
          y = radius * Math.sin(ang);
          x = -mirror * radius * (1 - Math.cos(ang)) * curve;
          rot = (mirror * ang * 180) / Math.PI;
        }
        const progress = Math.max(0, 1 - Math.min(dist, 1));
        const opacity = Math.max(minOpacity, 1 - dist * fade);
        const isSelected = selectedIndex === index;
        const anchorStyle: ViewStyle = side === 'right' ? { right: inset } : { left: inset };
        const webTextStyle =
          Platform.OS === 'web' && blur > 0
            ? ({ filter: `blur(${(dist * blur).toFixed(2)}px)` } as unknown as TextStyle)
            : undefined;

        return (
          <Pressable
            key={`${label}-${index}`}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            onPress={() => handleItemPress(index)}
            style={[
              styles.item,
              anchorStyle,
              {
                opacity,
                transform: [
                  { translateX: x },
                  { translateY: y - fontSizePx / 2 },
                  { rotate: `${rot.toFixed(3)}deg` },
                ],
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                {
                  fontSize: fontSizePx,
                  lineHeight: fontSizePx,
                  fontWeight: isSelected ? '600' : '300',
                  color: blendColor(textColor, activeColor, progress),
                },
                webTextStyle,
              ]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  indicator: {
    position: 'absolute',
    top: '50%',
    width: 3,
    height: 15,
    borderRadius: 999,
    marginTop: -7.5,
  },
  item: {
    position: 'absolute',
    top: '50%',
  },
  label: {
    letterSpacing: -0.36,
  },
});

export default OptionWheel;
