/**
 * [INPUT]: Ask agent pill state, settled/archived sheet visibility, owner thread title, and collaboration callbacks.
 * [OUTPUT]: Uniform "Ask agent" glass pill button for BrowserBar and native two-option BottomSheet for settled/archived threads.
 * [POS]: Mobile collaboration UI paired with useLocalPreviewArtifact for Space/Dock Open Artifact previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Sheet } from "../../../components/ui/Sheet";
import { SheetScrollView } from "../../../components/ui/SheetScrollView";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { BrowserBarGlass } from "../workspace/BrowserBarButton";

/**
 * Uniform "Ask agent" pill button rendered in LocalPreview's BrowserBar when opened from Space/Sidebar/Dock.
 * Copy always stays "Ask agent" regardless of whether the bound thread is active, settled, archived, or none.
 */
export function BrowserBarAskAgentButton(props: {
  readonly loading?: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const ink = colorScheme === "dark" ? "light" : "dark";
  const fgColor = ink === "light" ? "#ffffff" : "#000000";

  return (
    <Pressable
      testID="artifact-preview-ask-agent"
      accessibilityRole="button"
      accessibilityLabel={gt`Ask agent`}
      accessibilityState={{ busy: Boolean(props.loading) }}
      disabled={props.loading}
      onPress={props.onPress}
      className="h-11 justify-center active:opacity-75"
    >
      <BrowserBarGlass ink={ink} className="h-10 flex-row items-center gap-1.5 rounded-full px-3">
        {props.loading ? (
          <AppActivityIndicator color={fgColor} />
        ) : (
          <SymbolView name="text.bubble" size={15} tintColor={fgColor} type="monochrome" />
        )}
        <AppText
          numberOfLines={1}
          style={{ color: fgColor }}
          className="text-[13px] font-t3-semibold"
        >
          {gt`Ask agent`}
        </AppText>
      </BrowserBarGlass>
    </Pressable>
  );
}

/**
 * Native two-option bottom sheet presented when tapping Ask agent / Send to agent on an artifact
 * whose owning thread is settled or archived.
 */
export function ArtifactAskAgentSheet(props: {
  readonly open: boolean;
  readonly threadState: "settled" | "archived";
  readonly threadTitle: string | null;
  readonly busyAction: "adopt" | "reopen" | null;
  readonly onAdoptNewThread: () => void;
  readonly onReopenOriginalThread: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const busy = props.busyAction !== null;

  if (!props.open) return null;

  const reopenLabel = props.threadTitle
    ? gt`Reopen original thread "${{ title: props.threadTitle }}"`
    : gt`Reopen original thread`;

  const description =
    props.threadState === "archived"
      ? gt`The original thread is archived. Start a new thread or reopen the original thread to continue editing.`
      : gt`The original thread is settled. Start a new thread or reopen the original thread to continue editing.`;

  return (
    <Sheet
      title={gt`Ask agent`}
      headerStyle="centered-close"
      initialDetent={0.38}
      dismissDisabled={busy}
      onClose={props.onClose}
    >
      <SheetScrollView className="flex-1" contentContainerClassName="gap-3 px-4 pt-2">
        <AppText className="px-1 text-[13px] leading-5 text-foreground-muted">
          {description}
        </AppText>

        <View className="overflow-hidden rounded-2xl border border-border bg-surface">
          <Pressable
            testID="artifact-ask-agent-new-thread"
            accessibilityRole="button"
            accessibilityLabel={gt`Start a new thread to continue editing`}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={props.onAdoptNewThread}
            className="min-h-[54px] flex-row items-center gap-3 px-4 py-3 active:bg-subtle"
          >
            <View className="size-8 shrink-0 items-center justify-center rounded-lg bg-subtle">
              {props.busyAction === "adopt" ? (
                <AppActivityIndicator />
              ) : (
                <SymbolView
                  name="square.and.pencil"
                  size={17}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              )}
            </View>
            <AppText className="min-w-0 flex-1 text-[15px] font-t3-medium text-foreground">
              {gt`Start a new thread to continue editing`}
            </AppText>
            <SymbolView
              name="chevron.right"
              size={13}
              tintColorClassName="accent-foreground-muted"
            />
          </Pressable>

          <Pressable
            testID="artifact-ask-agent-reopen-thread"
            accessibilityRole="button"
            accessibilityLabel={reopenLabel}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={props.onReopenOriginalThread}
            className="min-h-[54px] flex-row items-center gap-3 border-t border-border px-4 py-3 active:bg-subtle"
          >
            <View className="size-8 shrink-0 items-center justify-center rounded-lg bg-subtle">
              {props.busyAction === "reopen" ? (
                <AppActivityIndicator />
              ) : (
                <SymbolView
                  name="arrow.uturn.backward"
                  size={17}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              )}
            </View>
            <AppText
              numberOfLines={2}
              className="min-w-0 flex-1 text-[15px] font-t3-medium text-foreground"
            >
              {reopenLabel}
            </AppText>
            <SymbolView
              name="chevron.right"
              size={13}
              tintColorClassName="accent-foreground-muted"
            />
          </Pressable>
        </View>
      </SheetScrollView>
    </Sheet>
  );
}
