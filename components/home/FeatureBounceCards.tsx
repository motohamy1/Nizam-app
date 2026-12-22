import React from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { BounceCards } from '@/components/BounceCards';
import type { CardSwapItem } from '@/components/CardSwap';
import { useLiquidPageLock } from '@/components/spongy/LiquidTabPager';
import { getAppFont } from '@/utils/globalFont';

const CREAM = '#FAF7EE';
const LIME = '#AFE607';
const VIOLET = '#6D28D9';
const INK = '#2E1065';
const INK_SOFT = 'rgba(46, 16, 101, 0.72)';

interface FeatureBounceCardsProps {
  items: CardSwapItem[];
  isArabic: boolean;
  activeIndex?: number;
  onActiveIndexChange?: (index: number) => void;
  onSelect: (id: string) => void;
}

/** Features & Tools: swipeable fanned pile of cream cards; active card is remembered across sessions. */
export const FeatureBounceCards: React.FC<FeatureBounceCardsProps> = ({
  items,
  isArabic,
  activeIndex,
  onActiveIndexChange,
  onSelect,
}) => {
  const { width } = useWindowDimensions();
  const lockPage = useLiquidPageLock('feature-bounce-cards');
  const containerWidth = Math.min(width, 520) - 32;
  const cardSize = Math.min(168, Math.round(containerWidth * 0.46));
  const count = items.length;
  const spread = count > 1 ? Math.max(30, (containerWidth - cardSize - 28) / (count - 1)) : 0;

  return (
    <View
      onTouchStart={() => lockPage(true)}
      onTouchEnd={() => lockPage(false)}
      onTouchCancel={() => lockPage(false)}
    >
    <BounceCards
      count={count}
      rtl={isArabic}
      containerWidth={containerWidth}
      containerHeight={cardSize + 44}
      cardSize={cardSize}
      spread={spread}
      rotation={9}
      arc={10}
      pushDistance={cardSize * 0.62}
      hoverScale={1.06}
      bounciness={0.6}
      animationDelay={0.25}
      animationStagger={0.07}
      borderWidth={4}
      borderColor="#FFFFFF"
      radius={24}
      shadow
      activeIndex={activeIndex}
      onActiveIndexChange={(idx) => {
        Haptics.selectionAsync();
        onActiveIndexChange?.(idx);
      }}
      onCardClick={(i) => onSelect(items[i].id)}
      renderCard={(i) => {
        const item = items[i];
        return (
          <View style={styles.face}>
            {item.textureSource ? (
              <Image source={item.textureSource} style={styles.grain} resizeMode="cover" />
            ) : null}
            <View style={[styles.top, isArabic && styles.rtl]}>
              <View style={styles.iconChip}>
                <Ionicons name={item.icon} size={19} color={INK} />
              </View>
              {item.badge ? (
                <View style={styles.badge}>
                  <Text style={[styles.badgeText, { fontFamily: getAppFont('black', isArabic) }]}>{item.badge}</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.bottom}>
              <Text
                numberOfLines={2}
                style={[styles.title, { textAlign: isArabic ? 'right' : 'left', fontFamily: getAppFont('black', isArabic) }]}
              >
                {item.title}
              </Text>
              {item.subtitle ? (
                <Text
                  numberOfLines={2}
                  style={[styles.subtitle, { textAlign: isArabic ? 'right' : 'left', fontFamily: getAppFont('bold', isArabic) }]}
                >
                  {item.subtitle}
                </Text>
              ) : null}
              <View style={[styles.accentBar, isArabic && { alignSelf: 'flex-end' }]} />
            </View>
          </View>
        );
      }}
    />
    </View>
  );
};

const styles = StyleSheet.create({
  face: {
    flex: 1,
    backgroundColor: CREAM,
    padding: 11,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(109, 40, 217, 0.16)',
    borderRadius: 18,
    overflow: 'hidden',
  },
  grain: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
    opacity: 0.4,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rtl: { flexDirection: 'row-reverse' },
  iconChip: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: LIME,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 10,
    backgroundColor: VIOLET,
  },
  badgeText: { color: LIME, fontSize: 10, fontWeight: '800' },
  bottom: { gap: 3 },
  title: { color: INK, fontSize: 13.5, fontWeight: '800', letterSpacing: -0.2, lineHeight: 17 },
  subtitle: { color: INK_SOFT, fontSize: 10.5, fontWeight: '600', lineHeight: 14 },
  accentBar: { width: 26, height: 3, borderRadius: 2, backgroundColor: LIME, marginTop: 4 },
});

export default FeatureBounceCards;
