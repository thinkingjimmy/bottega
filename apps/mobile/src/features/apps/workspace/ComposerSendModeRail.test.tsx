/**
 * [INPUT]: Simulated long-press pan gestures, button taps, hardware back presses, and keyboard transitions.
 * [OUTPUT]: Behavioral React coverage of ComposerSendModeRail gesture lifecycles and press suppression.
 * [POS]: Verifies the cross-platform rail interaction without requiring a native simulator.
 * [PROTOCOL]: Update this header when making changes.
 */

import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { ComposerSendModeRail } from "./ComposerSendModeRail";

interface CapturedPanHandlers {
  onStart?: (event: { y: number; translationY: number }) => void;
  onUpdate?: (event: { translationY: number }) => void;
  onFinalize?: (event: { translationY: number }, success: boolean) => void;
}

const mocks = vi.hoisted(() => ({
  pan: {} as CapturedPanHandlers,
  keyboardVisible: true,
  backHandler: null as (() => boolean) | null,
  triggerPress: null as ((event: { nativeEvent: { identifier?: number } }) => void) | null,
  anchorRect: { x: 328, y: 776, width: 44, height: 44 },
  deferAnchorMeasure: false,
  flushAnchorMeasure: null as (() => void) | null,
  anchorNode: {
    measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => {
      const { x, y, width, height } = mocks.anchorRect;
      if (mocks.deferAnchorMeasure) {
        mocks.flushAnchorMeasure = () => cb(x, y, width, height);
        return;
      }
      cb(x, y, width, height);
    },
  },
  overlayNode: {
    measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => {
      cb(0, 0, 390, 844);
    },
  },
}));

vi.mock("react-native", () => ({
  I18nManager: { isRTL: false },
  Platform: { OS: "ios" },
  StyleSheet: {
    absoluteFill: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
    hairlineWidth: 0.5,
  },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
  View: ({
    children,
    ref,
    onLayout,
  }: {
    children?: ReactNode;
    ref?: ((node: unknown) => void) | { current: unknown };
    onLayout?: () => void;
  }) => {
    const fakeNode = onLayout ? mocks.overlayNode : mocks.anchorNode;
    return (
      <div
        ref={(el) => {
          const target = el ? fakeNode : null;
          if (typeof ref === "function") ref(target);
          else if (ref && "current" in ref) ref.current = target;
        }}
      >
        {children}
      </div>
    );
  },
  Pressable: (props: {
    children?: ReactNode;
    accessibilityLabel?: string;
    onPress?: () => void;
    onPressIn?: () => void;
    onPressOut?: () => void;
    onTouchStart?: () => void;
  }) => (
    <button
      aria-label={props.accessibilityLabel}
      onMouseDown={() => {
        props.onTouchStart?.();
        props.onPressIn?.();
      }}
      onMouseUp={() => props.onPressOut?.()}
      onClick={() => props.onPress?.()}
    >
      {props.children}
    </button>
  ),
}));

vi.mock("react-native-gesture-handler", () => ({
  GestureDetector: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Gesture: {
    Pan: () => {
      const builder = {
        activateAfterLongPress: () => builder,
        maxPointers: () => builder,
        shouldCancelWhenOutside: () => builder,
        runOnJS: () => builder,
        onStart: (fn: CapturedPanHandlers["onStart"]) => {
          mocks.pan.onStart = fn;
          return builder;
        },
        onUpdate: (fn: CapturedPanHandlers["onUpdate"]) => {
          mocks.pan.onUpdate = fn;
          return builder;
        },
        onFinalize: (fn: CapturedPanHandlers["onFinalize"]) => {
          mocks.pan.onFinalize = fn;
          return builder;
        },
      };
      return builder;
    },
  },
}));

vi.mock("react-native-reanimated", () => ({
  default: { View: ({ children }: { children?: ReactNode }) => <div>{children}</div> },
  Easing: { out: () => () => 0, cubic: () => 0 },
  FadeIn: { duration: () => ({ reduceMotion: () => undefined }) },
  FadeOut: { duration: () => ({ reduceMotion: () => undefined }) },
  ReduceMotion: { System: "system" },
  useAnimatedStyle: () => ({}),
  useDerivedValue: () => ({ value: 0 }),
  useReducedMotion: () => false,
  withTiming: (v: number) => v,
}));

vi.mock("react-native-keyboard-controller", () => ({
  useKeyboardState: (selector: (s: { isVisible: boolean }) => boolean) =>
    selector({ isVisible: mocks.keyboardVisible }),
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 54, bottom: 34, left: 0, right: 0 }),
}));

vi.mock("expo-blur", () => ({ BlurView: () => null }));
vi.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: () => Promise.resolve(),
  selectionAsync: () => Promise.resolve(),
}));

vi.mock("../../../components/ComposerToolbar", () => ({
  ComposerActionButton: (props: {
    accessibilityLabel: string;
    onPress: (event: { nativeEvent: { identifier?: number } }) => void;
    onTouchStart?: () => void;
  }) => {
    mocks.triggerPress = props.onPress;
    return (
      <button
        data-testid="send-trigger"
        aria-label={props.accessibilityLabel}
        onMouseDown={() => props.onTouchStart?.()}
        onClick={() => props.onPress({ nativeEvent: { identifier: 1 } })}
      >
        Send
      </button>
    );
  },
}));
vi.mock("../../../components/ui/OverlayPortal", () => ({
  OverlayPortal: ({ children }: { children?: ReactNode }) => (
    <div data-testid="overlay-portal">{children}</div>
  ),
}));
vi.mock("../../../components/ui/GlassSurface", () => ({
  GlassSurface: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../../components/ui/AppText", () => ({
  AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../../components/ui/useAndroidControlSizing", () => ({
  useAndroidControlSizing: () => ({ scale: 1 }),
}));
vi.mock("../../../lib/backHandler", () => ({
  useHardwareBack: (active: boolean, handler: () => boolean) => {
    mocks.backHandler = active ? handler : null;
  },
}));
vi.mock("../../settings/appearance/AppearancePreferencesProvider", () => ({
  useAppearancePreferences: () => ({ themeAppearance: "light" }),
}));

const OPTIONS = [
  {
    id: "steer" as const,
    title: "Steer now",
    subtitle: "Interrupt what the agent is doing",
    isDefault: true,
  },
  {
    id: "queue" as const,
    title: "Queue",
    subtitle: "Run after the current turn",
    isDefault: false,
  },
];

function mountRail() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.pan = {};
  mocks.keyboardVisible = true;
  mocks.backHandler = null;
  mocks.triggerPress = null;
  mocks.anchorRect = { x: 328, y: 776, width: 44, height: 44 };
  mocks.deferAnchorMeasure = false;
  mocks.flushAnchorMeasure = null;

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const onPressPrimary = vi.fn();
  const onSelect = vi.fn();

  const render = () =>
    act(() => {
      root.render(
        <ComposerSendModeRail
          icon="arrow.turn.left.up"
          accessibilityLabel="Steer"
          menuAccessibilityLabel="Choose how to send this message"
          options={OPTIONS}
          onPressPrimary={onPressPrimary}
          onSelect={onSelect}
        />,
      );
    });

  render();

  return {
    host,
    render,
    onPressPrimary,
    onSelect,
    [Symbol.dispose]() {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    },
  };
}

it("sends with primary tap, suppresses stray press after long press, and dispatches slide-to-select", () => {
  using rail = mountRail();
  const trigger = rail.host.querySelector<HTMLButtonElement>('[data-testid="send-trigger"]')!;

  // Regular tap dispatches primary send without opening overlay.
  act(() => {
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    trigger.click();
  });
  expect(rail.onPressPrimary).toHaveBeenCalledTimes(1);
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();

  // Long-press activates overlay and suppresses any stray native click on the trigger.
  act(() => {
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    mocks.pan.onStart?.({ y: 22, translationY: 0 });
  });
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).not.toBeNull();
  act(() => trigger.click());
  expect(rail.onPressPrimary).toHaveBeenCalledTimes(1);

  // Sliding up into the lower stop (queue) and releasing selects queue and closes the rail.
  act(() => {
    mocks.pan.onUpdate?.({ translationY: -80 });
    mocks.pan.onFinalize?.({ translationY: -80 }, true);
  });
  expect(rail.onSelect).toHaveBeenCalledWith("queue");
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();
});

it("hit-tests the final release position when it differs from the last move sample", () => {
  using rail = mountRail();

  // Move highlights queue, but finger snaps back to cancel on finalize: must cancel without sending.
  act(() => {
    mocks.pan.onStart?.({ y: 22, translationY: 0 });
    mocks.pan.onUpdate?.({ translationY: -80 });
    mocks.pan.onFinalize?.({ translationY: 0 }, true);
  });
  expect(rail.onSelect).not.toHaveBeenCalled();
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();

  // Move highlights queue, but finger flicks up to steer on finalize: must select steer.
  act(() => {
    mocks.pan.onStart?.({ y: 22, translationY: 0 });
    mocks.pan.onUpdate?.({ translationY: -80 });
    mocks.pan.onFinalize?.({ translationY: -150 }, true);
  });
  expect(rail.onSelect).toHaveBeenCalledWith("steer");
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();
});

it("allows an accessibility activation right after a pan-cancelled touch closes the rail", () => {
  using rail = mountRail();
  const trigger = rail.host.querySelector<HTMLButtonElement>('[data-testid="send-trigger"]')!;

  // Pan captures the touch (no trigger onPress fires for the touch) and closes via cancel.
  act(() => {
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    mocks.pan.onStart?.({ y: 22, translationY: 0 });
    mocks.pan.onUpdate?.({ translationY: -80 });
    mocks.pan.onFinalize?.({ translationY: 0 }, true);
  });
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();

  // VoiceOver/TalkBack activation fires onPress without onTouchStart or a numeric touch identifier.
  act(() => {
    mocks.triggerPress?.({ nativeEvent: {} });
  });
  expect(rail.onPressPrimary).toHaveBeenCalledTimes(1);
});

it("pins the rail open on stationary release and dismisses on hardware back or keyboard hide", () => {
  using rail = mountRail();

  act(() => {
    mocks.pan.onStart?.({ y: 22, translationY: 0 });
    mocks.pan.onFinalize?.({ translationY: 0 }, true);
  });
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).not.toBeNull();
  expect(rail.onSelect).not.toHaveBeenCalled();

  // Tapping an option in pinned mode dispatches and closes.
  const steerButton = rail.host.querySelector<HTMLButtonElement>(
    'button[aria-label*="Steer now"]',
  )!;
  act(() => steerButton.click());
  expect(rail.onSelect).toHaveBeenCalledWith("steer");
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();

  // Reopen pinned, then dismiss with Android hardware Back.
  act(() => {
    mocks.pan.onStart?.({ y: 22, translationY: 0 });
    mocks.pan.onFinalize?.({ translationY: 0 }, true);
  });
  expect(mocks.backHandler).not.toBeNull();
  act(() => {
    expect(mocks.backHandler?.()).toBe(true);
  });
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();

  // Reopen pinned above keyboard, then hide keyboard: rail closes instead of stranding mid-screen.
  act(() => {
    mocks.pan.onStart?.({ y: 22, translationY: 0 });
    mocks.pan.onFinalize?.({ translationY: 0 }, true);
  });
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).not.toBeNull();
  mocks.keyboardVisible = false;
  rail.render();
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();
});

it("resolves stationary pin and fast slide-to-select cleanly when release precedes anchor measurement", () => {
  using rail = mountRail();
  const trigger = rail.host.querySelector<HTMLButtonElement>('[data-testid="send-trigger"]')!;
  mocks.deferAnchorMeasure = true;

  act(() => {
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    mocks.pan.onStart?.({ y: 22, translationY: 0 });
    mocks.pan.onFinalize?.({ translationY: 0 }, true);
    trigger.click();
  });
  expect(rail.onPressPrimary).not.toHaveBeenCalled();

  act(() => {
    mocks.flushAnchorMeasure?.();
  });
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).not.toBeNull();

  // Close pinned rail, then perform a fast slide into queue that finishes before measureInWindow resolves.
  act(() => {
    mocks.backHandler?.();
  });
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();

  act(() => {
    mocks.pan.onStart?.({ y: 22, translationY: 0 });
    mocks.pan.onUpdate?.({ translationY: -80 });
    mocks.pan.onFinalize?.({ translationY: -80 }, true);
  });
  act(() => {
    mocks.flushAnchorMeasure?.();
  });
  expect(rail.onSelect).toHaveBeenCalledWith("queue");
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();
});

it("pins a stationary long press at the top edge of Send on short layouts while still letting an upward flick select", () => {
  using rail = mountRail();
  // Short layout where the cancel cutoff sits right near the top edge of the trigger.
  mocks.anchorRect = { x: 328, y: 180, width: 48, height: 48 };

  // Stationary hold on the top pixel (y=0, zero translation) must pin open, never dispatch Queue.
  act(() => {
    mocks.pan.onStart?.({ y: 0, translationY: 0 });
    mocks.pan.onFinalize?.({ translationY: 0 }, true);
  });
  expect(rail.onSelect).not.toHaveBeenCalled();
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).not.toBeNull();

  act(() => {
    mocks.backHandler?.();
  });
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();

  // Starting on the same top pixel and flicking upward into Queue on finalize still selects Queue.
  act(() => {
    mocks.pan.onStart?.({ y: 0, translationY: 0 });
    mocks.pan.onFinalize?.({ translationY: -36 }, true);
  });
  expect(rail.onSelect).toHaveBeenCalledWith("queue");
  expect(rail.host.querySelector('[data-testid="overlay-portal"]')).toBeNull();
});
