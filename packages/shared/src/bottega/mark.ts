/**
 * [INPUT]: Bottega's app icon artwork.
 * [OUTPUT]: The monochrome mark, its proportions and Android launch appearance.
 * [POS]: Shared by the web and native shell and the Android asset exporter.
 * [PROTOCOL]: Update this header when making changes.
 */

export const BOTTEGA_MARK_ASPECT_RATIO = 74 / 124;
export const BOTTEGA_MARK_VIEWBOX = "-1 -27 74 124";

// bottega: Match Android's system mark to its first app frame.
export const BOTTEGA_ANDROID_LAUNCH = {
  markHeight: 84,
  light: { surface: "#ffffff", mark: "#0a0a0a" },
  dark: { surface: "#0a0a0a", mark: "#fafafa" },
} as const;

// The handle meets the bowl along one contour, including under even-odd fill.
export const BOTTEGA_MARK_PATH =
  "M33.6642 4.41632L39.10592 -18.13113Q41.83134 -22.44067 46.49924 -20.64883L48.3664 -19.93209L46.86673 -7.65402L53.0343 -18.14025L60.50295 -15.27331Q66.10443 -13.1231 62.66227 -6.94641L52.3358 11.58368Z M0 4L21 0V33C22.56422 30.65366 24.58722 28.7661 26.94939 27.33731L31.87236 9.08422L50.54396 16.25158L46.30885 24.59723C61.1676 27.47913 72 40.58803 72 59.5C72 81.7 57.2 96 36 96S0 82 0 60Z M36 42C26.6 42 21 49 21 60S26.6 78 36 78S51 71 51 60S45.4 42 36 42Z";
