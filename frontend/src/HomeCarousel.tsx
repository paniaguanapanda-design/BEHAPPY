// Home without an account: four photos that tell what the app does. They move on their own every few seconds
// and can be swiped; the text is the app's (in the phone's language), not part of the image.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, Text, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useReducedMotion } from "react-native-reanimated";
import { useI18n } from "@/src/i18n";
import { fonts, makeStyles } from "@/src/theme";

const SLIDES = [
  { img: require("@/assets/images/carousel/1-foto.jpg"), key: "carousel_1" },
  { img: require("@/assets/images/carousel/2-ia.jpg"), key: "carousel_2" },
  { img: require("@/assets/images/carousel/3-esperto.jpg"), key: "carousel_3" },
  { img: require("@/assets/images/carousel/5-seguimiento.jpg"), key: "carousel_5" },
  { img: require("@/assets/images/carousel/4-gratis.jpg"), key: "carousel_4" },
];
const EVERY_MS = 4500;

export function HomeCarousel() {
  const styles = useStyles();
  const { t } = useI18n();
  const reduceMotion = useReducedMotion();
  const ref = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);

  const go = useCallback(
    (i: number) => {
      if (!width) return;
      ref.current?.scrollTo({ x: i * width, animated: true });
      setIndex(i);
    },
    [width],
  );

  // Moves on after a pause; touching it (a swipe changes the index) starts the pause again.
  useEffect(() => {
    if (!width || reduceMotion) return;
    const h = setTimeout(() => go((index + 1) % SLIDES.length), EVERY_MS);
    return () => clearTimeout(h);
  }, [index, width, go, reduceMotion]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    if (i !== index && i >= 0 && i < SLIDES.length) setIndex(i);
  };

  return (
    <View testID="home-carousel">
      <View style={styles.frame} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
        <ScrollView
          ref={ref}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={32}
        >
          {SLIDES.map((s) => (
            <View key={s.key} style={[styles.slide, { width: width || 1 }]}>
              <Image source={s.img} style={styles.img} contentFit="cover" transition={200} accessible={false} />
              <LinearGradient colors={["rgba(11,40,37,0)", "rgba(11,40,37,0.88)"]} style={styles.shade} />
              <View style={styles.caption}>
                <Text style={styles.title}>{t(`${s.key}_title`)}</Text>
                <Text style={styles.sub}>{t(`${s.key}_sub`)}</Text>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
      <View style={styles.dots}>
        {SLIDES.map((s, i) => (
          <Pressable
            key={s.key}
            testID={`carousel-dot-${i}`}
            accessibilityRole="button"
            accessibilityLabel={t(`${s.key}_title`)}
            hitSlop={8}
            onPress={() => go(i)}
            style={[styles.dot, i === index && styles.dotOn]}
          />
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  frame: { height: 260, borderRadius: 28, overflow: "hidden", backgroundColor: c.surfaceInverse },
  slide: { height: 260 },
  img: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  shade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 150 },
  caption: { position: "absolute", left: 18, right: 18, bottom: 18, gap: 4 },
  title: { color: "#FFFFFF", fontFamily: fonts.displayMedium, fontSize: 24, lineHeight: 28 },
  sub: { color: "rgba(255,255,255,0.88)", fontSize: 14, fontWeight: "600", lineHeight: 19 },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.borderStrong },
  dotOn: { width: 22, backgroundColor: c.brandPrimary },
}));
