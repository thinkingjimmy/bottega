/**
 * [INPUT]: Expo SplashScreen, appearance preferences, cached Home rows, and Android launch art.
 * [OUTPUT]: LaunchSplash, which dismisses the splash once the first app screen is ready.
 * [POS]: Mounted above navigation in the app's gesture root on startup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { BOTTEGA_ANDROID_LAUNCH } from "@t3tools/shared/bottega/mark";
import { Image } from "expo-image";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import { Appearance, Platform, StatusBar, StyleSheet } from "react-native";
import Animated, {
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { T3Wordmark } from "../../components/T3Wordmark";
import { markLaunchSettled } from "../../lib/launchSettled";
import { shellCachesReadAtom } from "../../state/shell";
import {
  launchSplashHomeRowsPending,
  settleLaunchSplashHomeRows,
  splashCanHide,
  useLaunchSplashHomeRowsPending,
} from "../home/home-launch-splash";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

const isAndroid = Platform.OS === "android";
const launchAppearance = Appearance.getColorScheme() === "dark" ? "dark" : "light";
const androidColors = BOTTEGA_ANDROID_LAUNCH[launchAppearance];
const androidSky = () =>
  launchAppearance === "dark"
    ? require("../../../assets/android-launch/sky-dark.png")
    : require("../../../assets/android-launch/sky-light.png");
const androidExit = { duration: 160, reduceMotion: ReduceMotion.System };
const SPLASH_WAIT_MS = 1_500;

void SplashScreen.preventAutoHideAsync().catch(() => {});
if (isAndroid) SplashScreen.setOptions({ duration: 0 });

export function LaunchSplash() {
  const { isReady } = useAppearancePreferences();
  const shellCachesRead = useAtomValue(shellCachesReadAtom);
  const homeRowsPending = useLaunchSplashHomeRowsPending();
  const [waitEnded, setWaitEnded] = useState(false);
  const [skySettled, setSkySettled] = useState(false);
  const [showSky, setShowSky] = useState(isAndroid);
  const opacity = useSharedValue(1);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const nativeHidden = useRef(false);
  const finished = useRef(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bounds the wait for the local texture and cached Home rows
  useEffect(() => {
    const timer = setTimeout(() => setWaitEnded(true), SPLASH_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the system window off to Android's launch view and dismisses it when navigation can draw
  useEffect(() => {
    if (finished.current) return;
    const canHide = splashCanHide({
      preferencesReady: isReady,
      shellCachesRead,
      // Home can hold the splash in the layout effect of this same commit.
      homeRowsPending: homeRowsPending || launchSplashHomeRowsPending(),
      waitEnded,
    });
    if (isAndroid ? !skySettled && !waitEnded : !canHide) return;

    if (!nativeHidden.current) {
      nativeHidden.current = true;
      SplashScreen.hide();
    }
    if (!canHide) return;
    finished.current = true;
    settleLaunchSplashHomeRows();
    if (isAndroid) {
      // hide() lets Android draw. Give the first frame a chance to paint before starting speech.
      requestAnimationFrame(() => requestAnimationFrame(markLaunchSettled));
      opacity.set(
        withTiming(0, androidExit, (ended) => {
          if (ended) runOnJS(setShowSky)(false);
        }),
      );
    }
  }, [homeRowsPending, isReady, opacity, shellCachesRead, skySettled, waitEnded]);

  if (!showSky) return null;
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.splash, fadeStyle]}
    >
      <StatusBar barStyle={launchAppearance === "dark" ? "light-content" : "dark-content"} />
      <Image
        accessible={false}
        source={androidSky()}
        contentFit="fill"
        cachePolicy="none"
        onLoadEnd={() => setSkySettled(true)}
        style={StyleSheet.absoluteFill}
      />
      <T3Wordmark color={androidColors.mark} height={BOTTEGA_ANDROID_LAUNCH.markHeight} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  splash: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: androidColors.surface,
  },
});
