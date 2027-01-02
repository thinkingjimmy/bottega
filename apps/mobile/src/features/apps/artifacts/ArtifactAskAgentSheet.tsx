/**
 * [INPUT]: Settled/archived sheet visibility, owner thread title, and collaboration callbacks.
 * [OUTPUT]: Native two-option BottomSheet for settled/archived threads.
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
