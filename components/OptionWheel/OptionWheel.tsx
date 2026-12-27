import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  type SharedValue,
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';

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
  icons?: readonly (string | undefined)[];
  defaultSelected?: number;
  onChange?: (index: number, item: string) => void;
  onCommit?: (index: number, item: string) => void;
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
const WHEEL_SPRING = { damping: 20, stiffness: 200, mass: 0.85 };

interface WheelItemRowProps {
  label: string;
  icon?: string;
  index: number;
  count: number;
  position: SharedValue<number>;
  rowH: number;
  radius: number;
  tiltRad: number;
  curve: number;
  mirror: number;
  fade: number;
  minOpacity: number;
  fontSizePx: number;
  itemHeightPx: number;
  iconSizePx: number;
  inset: number;
  side: 'left' | 'right';
  loop: boolean;
  isSelected: boolean;
  textColor: string;
  activeColor: string;
  hasIcons: boolean;
  onTap: (index: number) => void;
}

const WheelItemRow: React.FC<WheelItemRowProps> = React.memo(
  ({
    label,
    icon,
    index,
    count,
    position,
    rowH,
    radius,
    tiltRad,
    curve,
    mirror,
    fade,
    minOpacity,
    fontSizePx,
    itemHeightPx,
    iconSizePx,
    inset,
    side,
    loop,
    isSelected,
    textColor,
    activeColor,
    hasIcons,
    onTap,
  }) => {
    const animatedStyle = useAnimatedStyle(() => {
      let d = index - position.value;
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
      const opacity = Math.max(minOpacity, 1 - dist * fade);
      return {
        opacity,
        transform: [
          { translateX: x },
          { translateY: y - itemHeightPx / 2 },
          { rotate: `${rot}deg` },
        ],
      };
    });

    const anchorStyle: ViewStyle = side === 'right' ? { right: inset } : { left: inset };
    const color = isSelected ? activeColor : textColor;

    return (
      <Animated.View style={[styles.item, anchorStyle, animatedStyle]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: isSelected }}
          onPress={() => onTap(index)}
          style={hasIcons ? styles.itemWithIcon : undefined}
          hitSlop={6}
        >
          {hasIcons && icon ? (
            <Ionicons name={icon as any} size={iconSizePx} color={color} />
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              styles.label,
              {
                fontSize: fontSizePx,
                lineHeight: fontSizePx,
                fontWeight: isSelected ? '600' : '300',
                color,
              },
            ]}
          >
            {label}
          </Text>
        </Pressable>
      </Animated.View>
    );
  }
);
WheelItemRow.displayName = 'WheelItemRow';

export const OptionWheel: React.FC<OptionWheelProps> = ({
  items = DAYS_OF_WEEK,
  icons,
  defaultSelected = 0,
  onChange,
  onCommit,
  onDragStateChange,
  textColor = '#949BA8',
  activeColor = '#F3F4F6',
  side = 'left',
  fontSize = 1.125,
  spacing = 1.45,
  curve = 1,
  tilt = 9,
  fade = 0.3,
  minOpacity = 0.06,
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
  const [selectedIndex, setSelectedIndex] = useState(clampedDefault);

  const rootRef = useRef<ComponentRef<typeof View> | null>(null);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const position = useSharedValue(clampedDefault);
  const dragStart = useSharedValue(clampedDefault);
  const lastReportedIdx = useSharedValue(clampedDefault);

  const onChangeRef = useRef(onChange);
  const onCommitRef = useRef(onCommit);
  const onDragStateChangeRef = useRef(onDragStateChange);
  const itemsRef = useRef(items);
  const lastTapAtRef = useRef(0);

  useEffect(() => {
    onChangeRef.current = onChange;
    onCommitRef.current = onCommit;
    onDragStateChangeRef.current = onDragStateChange;
    itemsRef.current = items;
  });

  const fontSizePx = Math.max(fontSize * REM_PX, 1);
  const hasIcons = Boolean(icons && icons.length > 0);
  const itemHeightPx = hasIcons ? fontSizePx * 1.16 : fontSizePx;
  const iconSizePx = Math.round(fontSizePx * 1.08);
  const rowH = Math.max(fontSizePx * spacing, 1);
  const tiltRad = (tilt * Math.PI) / 180;
  const radius = tiltRad > 0.0005 ? rowH / tiltRad : 0;
  const mirror = side === 'right' ? -1 : 1;

  const notifyChange = useCallback((idx: number) => {
    setSelectedIndex(idx);
    const list = itemsRef.current;
    if (idx >= 0 && idx < list.length) {
      onChangeRef.current?.(idx, list[idx]);
    }
  }, []);

  const notifyDrag = useCallback((dragging: boolean) => {
    onDragStateChangeRef.current?.(dragging);
  }, []);

  useAnimatedReaction(
    () => {
      if (count === 0) return 0;
      const rounded = Math.round(position.value);
      return loop ? ((rounded % count) + count) % count : Math.max(0, Math.min(count - 1, rounded));
    },
    (idx, prev) => {
      if (prev !== null && idx !== prev && idx !== lastReportedIdx.value) {
        lastReportedIdx.value = idx;
        runOnJS(notifyChange)(idx);
      }
    },
    [count, loop]
  );

  const selectItem = useCallback(
    (index: number) => {
      if (count === 0) return;
      const cur = position.value;
      let delta = index - (((cur % count) + count) % count);
      if (loop && count > 1) {
        if (delta > count / 2) delta -= count;
        else if (delta < -count / 2) delta += count;
      }
      const next = loop ? cur + delta : Math.max(0, Math.min(count - 1, cur + delta));
      position.value = withSpring(Math.round(next), WHEEL_SPRING);
    },
    [count, loop, position]
  );

  const handleWheelTap = useCallback(
    (index: number) => {
      if (index < 0 || index >= count) return;
      const now = Date.now();
      if (now - lastTapAtRef.current < 240) return;
      lastTapAtRef.current = now;
      if (index === selectedIndex) {
        onCommitRef.current?.(index, itemsRef.current[index]);
        return;
      }
      selectItem(index);
    },
    [count, selectedIndex, selectItem]
  );

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(draggable && count > 0)
        .activeOffsetY([-6, 6])
        .failOffsetX([-20, 20])
        .onBegin(() => {
          'worklet';
          cancelAnimation(position);
          dragStart.value = position.value;
          runOnJS(notifyDrag)(true);
        })
        .onUpdate((e) => {
          'worklet';
          const next = dragStart.value - e.translationY / rowH;
          position.value = loop ? next : Math.max(0, Math.min(Math.max(0, count - 1), next));
        })
        .onEnd((e) => {
          'worklet';
          const projected = position.value - (e.velocityY / rowH) * 0.08;
          const snapped = Math.round(projected);
          const target = loop ? snapped : Math.max(0, Math.min(Math.max(0, count - 1), snapped));
          position.value = withSpring(target, WHEEL_SPRING);
        })
        .onFinalize(() => {
          'worklet';
          runOnJS(notifyDrag)(false);
        }),
    [count, draggable, dragStart, loop, notifyDrag, position, rowH]
  );

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = rootRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 24 : e.deltaY;
      const step = Math.max(-1, Math.min(1, delta / rowH));
      const next = position.value + step;
      position.value = loop ? next : Math.max(0, Math.min(Math.max(0, count - 1), next));
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = setTimeout(() => {
        const snapped = Math.round(position.value);
        position.value = withSpring(
          loop ? snapped : Math.max(0, Math.min(Math.max(0, count - 1), snapped)),
          WHEEL_SPRING
        );
      }, 140);
    };

    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      node.removeEventListener('wheel', handleWheel);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    };
  }, [count, loop, position, rowH]);

  return (
    <GestureDetector gesture={panGesture}>
      <View ref={rootRef} style={[styles.root, { width, height }, style]}>
        {showIndicator && (
          <View
            pointerEvents="none"
            style={[
              styles.indicator,
              side === 'right'
                ? { right: Math.max(8, inset - 14) }
                : { left: Math.max(8, inset - 14) },
              { backgroundColor: indicatorColor },
            ]}
          />
        )}
        {items.map((label, index) => (
          <WheelItemRow
            key={`${label}-${index}`}
            label={label}
            icon={icons?.[index]}
            index={index}
            count={count}
            position={position}
            rowH={rowH}
            radius={radius}
            tiltRad={tiltRad}
            curve={curve}
            mirror={mirror}
            fade={fade}
            minOpacity={minOpacity}
            fontSizePx={fontSizePx}
            itemHeightPx={itemHeightPx}
            iconSizePx={iconSizePx}
            inset={inset}
            side={side}
            loop={loop}
            isSelected={selectedIndex === index}
            textColor={textColor}
            activeColor={activeColor}
            hasIcons={hasIcons}
            onTap={handleWheelTap}
          />
        ))}
      </View>
    </GestureDetector>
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
  itemWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    letterSpacing: -0.36,
  },
});

export default OptionWheel;
