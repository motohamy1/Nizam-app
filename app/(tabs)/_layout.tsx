import { Tabs, useGlobalSearchParams, usePathname } from 'expo-router';
import { FloatingSpongyOrb } from '@/components/spongy/FloatingSpongyOrb';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import useTheme, { UPPER_WIDGET_ACCENT } from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import { useTranslation } from '@/utils/i18n';
import { textOn } from '@/utils/colorUtils';

const ACTIVE_ACCENT = UPPER_WIDGET_ACCENT;
const LIGHT_ACTIVE_ACCENT = UPPER_WIDGET_ACCENT;
const ACTIVE_INK = '#101116';
const DOCK_HEIGHT = 60;
const FAB_SIZE = 48;
const ICON_SIZE = 24;
const HORIZONTAL_PADDING = 6;

const TAB_NAMES = ['index', 'planner', 'notes', 'spaces', 'settings'] as const;

type IconProps = { color: string; knockout: string; filled?: boolean };

const HomeIcon = React.memo(({ color, knockout, filled }: IconProps) => (
  <Svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 24 24" fill="none">
    {filled ? (
      <>
        <Path
          d="M12 3.2L3.5 10.2A1.8 1.8 0 0 0 3 11.4V19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7.6a1.8 1.8 0 0 0-.5-1.2L12 3.2Z"
          fill={color}
        />
        <Rect x={10.8} y={13.8} width={2.4} height={5.2} rx={1.2} fill={knockout} />
      </>
    ) : (
      <Path
        d="M12 3.2L3.5 10.2A1.8 1.8 0 0 0 3 11.4V19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7.6a1.8 1.8 0 0 0-.5-1.2L12 3.2Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
    )}
  </Svg>
));
HomeIcon.displayName = 'HomeIcon';

const PlannerIcon = React.memo(({ color, knockout, filled }: IconProps) => (
  <Svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 24 24" fill="none">
    {filled ? (
      <>
        <Rect x={3.5} y={3.5} width={17} height={17} rx={5.5} fill={color} />
        <Path
          d="M7.8 9.5l1.6 1.6 2.6-2.6M14.2 9.5h2.6M7.8 14.5l1.6 1.6 2.6-2.6M14.2 14.5h2.6"
          stroke={knockout}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ) : (
      <>
        <Rect x={3.5} y={3.5} width={17} height={17} rx={5.5} stroke={color} strokeWidth={1.8} />
        <Path
          d="M7.8 9.5l1.6 1.6 2.6-2.6M14.2 9.5h2.6M7.8 14.5l1.6 1.6 2.6-2.6M14.2 14.5h2.6"
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    )}
  </Svg>
));
PlannerIcon.displayName = 'PlannerIcon';

const AddIcon = React.memo(({ color, filled }: IconProps) => (
  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 5v14M5 12h14"
      stroke={color}
      strokeWidth={filled ? 2.4 : 1.8}
      strokeLinecap="round"
    />
  </Svg>
));
AddIcon.displayName = 'AddIcon';

const ProjectsIcon = React.memo(({ color, knockout, filled }: IconProps) => (
  <Svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 24 24" fill="none">
    {filled ? (
      <>
        <Path
          d="M12 4.2C7.6 4.2 4 7.6 4 11.6c0 1.8.7 3.5 1.9 4.8L4.8 20l4-1.3c1 .5 2.1.8 3.2.8 4.4 0 8-3.4 8-7.5S16.4 4.2 12 4.2Z"
          fill={color}
        />
        <Circle cx={8.8} cy={11.6} r={1.2} fill={knockout} />
        <Circle cx={12} cy={11.6} r={1.2} fill={knockout} />
        <Circle cx={15.2} cy={11.6} r={1.2} fill={knockout} />
      </>
    ) : (
      <>
        <Path
          d="M12 4.2C7.6 4.2 4 7.6 4 11.6c0 1.8.7 3.5 1.9 4.8L4.8 20l4-1.3c1 .5 2.1.8 3.2.8 4.4 0 8-3.4 8-7.5S16.4 4.2 12 4.2Z"
          stroke={color}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <Circle cx={8.8} cy={11.6} r={1.1} fill={color} />
        <Circle cx={12} cy={11.6} r={1.1} fill={color} />
        <Circle cx={15.2} cy={11.6} r={1.1} fill={color} />
      </>
    )}
  </Svg>
));
ProjectsIcon.displayName = 'ProjectsIcon';

const ProfileIcon = React.memo(({ color, filled }: IconProps) => (
  <Svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 24 24" fill="none">
    <Circle
      cx={12}
      cy={8.2}
      r={3.6}
      fill={filled ? color : 'none'}
      stroke={filled ? 'none' : color}
      strokeWidth={1.8}
    />
    <Path
      d="M6 19.2c0-2.8 2.7-4.7 6-4.7s6 1.9 6 4.7"
      fill={filled ? color : 'none'}
      stroke={filled ? 'none' : color}
      strokeWidth={1.8}
      strokeLinecap="round"
    />
  </Svg>
));
ProfileIcon.displayName = 'ProfileIcon';

// Static wide cradle scoop centered at cx = span (half-width of the SVG).
// Sliding this pre-built layer via GPU translateX eliminates per-frame SVG
// path rebuilding and Android elevation relayout during tab switches.
function buildStaticNotchPath(span: number, height: number): string {
  const totalW = span * 2;
  const cx = span;
  const notchHalfWidth = 38;
  const depth = 26;
  const shoulderCpX = 27;
  const shoulderCpY = 8;
  const inflectionX = 16;
  const inflectionY = 13.5;
  const cradleCpX = 10.5;
  const cradleCpY = 21;
  const bottomCpX = 5.2;

  return [
    `M 0 ${height}`,
    `L 0 0`,
    `L ${cx - notchHalfWidth} 0`,
    `C ${cx - shoulderCpX} 0, ${cx - (inflectionX + 4)} ${shoulderCpY}, ${cx - inflectionX} ${inflectionY}`,
    `C ${cx - cradleCpX} ${cradleCpY}, ${cx - bottomCpX} ${depth}, ${cx} ${depth}`,
    `C ${cx + bottomCpX} ${depth}, ${cx + cradleCpX} ${cradleCpY}, ${cx + inflectionX} ${inflectionY}`,
    `C ${cx + (inflectionX + 4)} ${shoulderCpY}, ${cx + shoulderCpX} 0, ${cx + notchHalfWidth} 0`,
    `L ${totalW} 0`,
    `L ${totalW} ${height}`,
    `L 0 ${height}`,
    `Z`,
  ].join(' ');
}

const SlidingDockBackground = React.memo(
  ({
    width,
    dockHeight,
    fill,
    stroke,
    notchX,
  }: {
    width: number;
    dockHeight: number;
    fill: string;
    stroke: string;
    notchX: SharedValue<number>;
  }) => {
    const span = Math.max(width, 320);
    const d = useMemo(() => buildStaticNotchPath(span, dockHeight), [span, dockHeight]);

    const animatedStyle = useAnimatedStyle(() => ({
      transform: [{ translateX: notchX.value - span }],
    }));

    return (
      <View style={styles.dockClip} pointerEvents="none">
        {width > 0 && (
          <Animated.View style={[{ width: span * 2, height: dockHeight }, animatedStyle]}>
            <Svg width={span * 2} height={dockHeight} viewBox={`0 0 ${span * 2} ${dockHeight}`}>
              <Path d={d} fill={fill} stroke={stroke} strokeWidth={1} />
            </Svg>
          </Animated.View>
        )}
      </View>
    );
  }
);
SlidingDockBackground.displayName = 'SlidingDockBackground';

interface DockTabButtonProps {
  isActive: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
  bubbleColor: string;
  iconKey: (typeof TAB_NAMES)[number];
  activeInk: string;
  inactiveColor: string;
}

const DockTabButton = React.memo(
  ({
    isActive,
    onPress,
    accessibilityLabel,
    bubbleColor,
    iconKey,
    activeInk,
    inactiveColor,
  }: DockTabButtonProps) => {
    const progress = useSharedValue(isActive ? 1 : 0);

    useEffect(() => {
      progress.value = withSpring(isActive ? 1 : 0, {
        damping: 16,
        stiffness: 240,
        mass: 0.8,
      });
    }, [isActive, progress]);

    const activeAnimatedStyle = useAnimatedStyle(() => ({
      opacity: interpolate(progress.value, [0, 0.25, 1], [0, 0.5, 1], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(progress.value, [0, 1], [0.4, 1], Extrapolation.CLAMP) },
        { translateY: interpolate(progress.value, [0, 1], [14, 0], Extrapolation.CLAMP) },
      ],
    }));

    const inactiveAnimatedStyle = useAnimatedStyle(() => ({
      opacity: interpolate(progress.value, [0, 0.35, 1], [1, 0.3, 0], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(progress.value, [0, 1], [1, 0.75], Extrapolation.CLAMP) }],
    }));

    const renderIcon = (isElevated: boolean) => {
      const color = isElevated ? activeInk : inactiveColor;
      switch (iconKey) {
        case 'index':
          return <HomeIcon color={color} knockout={bubbleColor} filled={isElevated} />;
        case 'planner':
          return <PlannerIcon color={color} knockout={bubbleColor} filled={isElevated} />;
        case 'notes':
          return <AddIcon color={color} knockout={bubbleColor} filled={isElevated} />;
        case 'spaces':
          return <ProjectsIcon color={color} knockout={bubbleColor} filled={isElevated} />;
        case 'settings':
          return <ProfileIcon color={color} knockout={bubbleColor} filled={isElevated} />;
      }
    };

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={accessibilityLabel}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          onPress();
        }}
        style={styles.slot}
      >
        <Animated.View
          style={[styles.activeBubble, { backgroundColor: bubbleColor }, activeAnimatedStyle]}
          pointerEvents="none"
        >
          {renderIcon(true)}
        </Animated.View>

        <Animated.View style={[styles.inactiveIconWrapper, inactiveAnimatedStyle]} pointerEvents="none">
          {renderIcon(false)}
        </Animated.View>
      </Pressable>
    );
  }
);
DockTabButton.displayName = 'DockTabButton';

const CustomDockTabBar = React.memo(
  ({
    state,
    emitter,
    navigateToTab,
    navigation,
    dockFill,
    dockStroke,
    activeAccent,
    activeInk,
    inactiveColor,
    labels,
    paddingBottom,
  }: {
    state: any;
    emitter?: {
      emit: (event: {
        type: 'tabPress';
        target: string;
        canPreventDefault: true;
      }) => { defaultPrevented?: boolean };
    };
    navigateToTab?: (routeKey: string) => void;
    navigation?: any;
    dockFill: string;
    dockStroke: string;
    activeAccent: string;
    activeInk: string;
    inactiveColor: string;
    labels: Record<(typeof TAB_NAMES)[number], string>;
    paddingBottom: number;
  }) => {
    const [containerWidth, setContainerWidth] = useState(0);
    const notchX = useSharedValue(-100);
    const activeRouteName = state.routes[state.index]?.name;
    const activeIndex = Math.max(0, TAB_NAMES.indexOf(activeRouteName));

    useEffect(() => {
      if (containerWidth > 0) {
        const innerWidth = containerWidth - HORIZONTAL_PADDING * 2;
        const tabWidth = innerWidth / 5;
        const targetX = HORIZONTAL_PADDING + tabWidth * (activeIndex + 0.5);
        if (notchX.value < 0) {
          notchX.value = targetX;
        } else {
          notchX.value = withSpring(targetX, {
            damping: 18,
            stiffness: 220,
            mass: 0.8,
          });
        }
      }
    }, [activeIndex, containerWidth, notchX]);

    const dockHeight = DOCK_HEIGHT + paddingBottom;

    const handlePress = useCallback(
      (name: (typeof TAB_NAMES)[number]) => {
        const route = state.routes.find((r: any) => r.name === name);
        if (!route) return;
        const event = emitter
          ? emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            })
          : navigation?.emit?.({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
        if (activeRouteName !== name && !event?.defaultPrevented) {
          if (navigateToTab) {
            navigateToTab(route.key);
          } else {
            navigation?.navigate?.(route.name);
          }
        }
      },
      [state.routes, emitter, navigateToTab, navigation, activeRouteName]
    );

    return (
      <View
        style={[
          styles.dockOuter,
          { height: dockHeight },
        ]}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0 && w !== containerWidth) setContainerWidth(w);
        }}
      >
        <SlidingDockBackground
          width={containerWidth}
          dockHeight={dockHeight}
          fill={dockFill}
          stroke={dockStroke}
          notchX={notchX}
        />
        <View
          style={[
            styles.dockRow,
            {
              height: DOCK_HEIGHT,
              paddingBottom: paddingBottom > 0 ? Math.min(paddingBottom / 2, 8) : 0,
            },
          ]}
        >
          {TAB_NAMES.map((name, idx) => (
            <DockTabButton
              key={name}
              iconKey={name}
              isActive={activeIndex === idx}
              onPress={() => handlePress(name)}
              accessibilityLabel={labels[name]}
              bubbleColor={activeAccent}
              activeInk={activeInk}
              inactiveColor={inactiveColor}
            />
          ))}
        </View>
      </View>
    );
  }
);
CustomDockTabBar.displayName = 'CustomDockTabBar';

const TabLayout = () => {
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const { language } = useAuth();
  const { t } = useTranslation(language);
  const pathname = usePathname();
  const globalParams = useGlobalSearchParams<{ homeMode?: string }>();

  const paddingBottom = Math.max(insets.bottom, 0);
  const dockFill = isDarkMode ? '#111510' : '#FFFFFF';
  const dockStroke = isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)';
  const activeAccent = isDarkMode ? ACTIVE_ACCENT : LIGHT_ACTIVE_ACCENT;
  const activeInk = useMemo(() => textOn(activeAccent, ACTIVE_INK), [activeAccent]);
  const inactiveColor = colors.textMuted;

  const labels = useMemo(
    () => ({
      index: t.tabTodo,
      planner: t.tabPlanner,
      notes: t.tabAdd,
      spaces: t.tabProjects,
      settings: t.tabSettings,
    }),
    [t.tabTodo, t.tabPlanner, t.tabAdd, t.tabProjects, t.tabSettings]
  );

  const renderTabBar = useCallback(
    (props: any) => (
      <CustomDockTabBar
        {...props}
        dockFill={dockFill}
        dockStroke={dockStroke}
        activeAccent={activeAccent}
        activeInk={activeInk}
        inactiveColor={inactiveColor}
        labels={labels}
        paddingBottom={paddingBottom}
      />
    ),
    [dockFill, dockStroke, activeAccent, activeInk, inactiveColor, labels, paddingBottom]
  );

  const isHomeTab = pathname === '/' || pathname === '/index';
  const hideFloatingOrb = isHomeTab && globalParams.homeMode !== 'normal';

  return (
    <View style={styles.root}>
      <Tabs
        tabBar={renderTabBar}
        screenOptions={{
          headerShown: false,
          lazy: true,
          freezeOnBlur: true,
          sceneStyle: { backgroundColor: 'transparent' },
          tabBarShowLabel: false,
        }}
      >
        <Tabs.Screen name="index" options={{ title: t.tabTodo }} />
        <Tabs.Screen name="planner" options={{ title: t.tabPlanner }} />
        <Tabs.Screen name="notes" options={{ title: t.tabAdd }} />
        <Tabs.Screen name="spaces" options={{ title: t.tabProjects }} />
        <Tabs.Screen name="settings" options={{ title: t.tabSettings }} />
        <Tabs.Screen name="insights" options={{ href: null }} />
      </Tabs>
      <FloatingSpongyOrb visible={!hideFloatingOrb} />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  dockOuter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'visible',
    justifyContent: 'flex-start',
  },
  dockClip: {
    ...StyleSheet.absoluteFill,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 8,
  },
  dockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: HORIZONTAL_PADDING,
    overflow: 'visible',
  },
  slot: {
    flex: 1,
    height: DOCK_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  inactiveIconWrapper: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeBubble: {
    position: 'absolute',
    top: -18,
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
});

export default TabLayout;
