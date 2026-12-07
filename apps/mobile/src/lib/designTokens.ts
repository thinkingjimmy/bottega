/**
 * [INPUT]: The mobile workspace's geometry and timing values.
 * [OUTPUT]: Shared mobile shape, motion, workspace, and user message bubble tokens.
 * [POS]: Provides values used across native screen and toolbar layouts.
 * [PROTOCOL]: Update this header when making changes.
 */

export const THREAD_SIDEBAR_INSET = 10.5;
export const ANDROID_WORKSPACE_HEADER_ICON_SIZE = 19;
export const WORKSPACE_PANEL_GUTTER = 4;

export const MOBILE_SHAPE = {
  group: { ios: 24, android: 28 },
  workspacePanel: 15,
  toast: 26,
  glass: 32,
} as const;

const USER_MESSAGE_WIDTH_PERCENT = 80;

// bottega: Match the desktop timeline's bubble radius, padding, and width cap.
export const USER_MESSAGE_BUBBLE = {
  radius: 14,
  padding: 12,
  maxWidth: `${USER_MESSAGE_WIDTH_PERCENT}%`,
  widthRatio: USER_MESSAGE_WIDTH_PERCENT / 100,
} as const;

export const MOBILE_MOTION = {
  adjust: 120,
  enter: 200,
  exit: 150,
} as const;
