/**
 * [INPUT]: The bundled WebView editor, localized controls, native Back and draft callbacks.
 * [OUTPUT]: An offline modal with acknowledged saves on iOS and Android.
 * [POS]: Translates native file storage and modal lifecycle into editor actions.
 * [PROTOCOL]: Update this header when making changes.
 */
import { sketchLabels } from "@t3tools/shared/bottega/sketch-labels";
import { useMessages } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { AppText } from "../../../components/ui/AppText";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";

type SketchSheetProps = {
  read: (() => Promise<string>) | null;
  save(name: string, base64: string): Promise<void>;
  close(): void;
};

async function saveReply(save: SketchSheetProps["save"], name: string, base64: string) {
  try {
    await save(name, base64);
    return "window.bottegaSketch.saved(true); true;";
  } catch (error) {
    const code =
      error instanceof Error && error.message.startsWith("SKETCH_")
        ? error.message
        : "SKETCH_EXPORT_FAILED";
    return `window.bottegaSketch.saved(false,${JSON.stringify(code)}); true;`;
  }
}

export function SketchSheet(props: SketchSheetProps) {
  const [source] = useState(() => ({
    html: require("@t3tools/mobile-sketch") as string,
    baseUrl: "https://sketch.invalid/",
  }));
  const view = useRef<WebView<object>>(null);
  const mounted = useRef(false);
  const saving = useRef(false);
  const [failed, setFailed] = useState(false);
  const m = useMessages();
  const { themeAppearance } = useAppearancePreferences();
  const labels = sketchLabels(m);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- discard asynchronous WebView responses after their native modal unmounts
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const close = () =>
    failed
      ? props.close()
      : view.current?.injectJavaScript(
          'window.dispatchEvent(new Event("bottega-sketch-close")); true;',
        );
  const handleMessage = async (raw: string) => {
    const data = JSON.parse(raw);
    if (data.type === "ready") {
      const initial = props.read ? await props.read() : null;
      if (mounted.current)
        view.current?.injectJavaScript(
          `window.bottegaSketch.open(${JSON.stringify(labels)},${JSON.stringify(initial)},${themeAppearance === "dark"}); true;`,
        );
    } else if (data.type === "close" && !saving.current) {
      props.close();
    } else if (
      data.type === "save" &&
      !saving.current &&
      typeof data.name === "string" &&
      typeof data.base64 === "string"
    ) {
      saving.current = true;
      const reply = await saveReply(props.save, data.name, data.base64);
      saving.current = false;
      if (mounted.current) view.current?.injectJavaScript(reply);
    }
  };
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: themeAppearance === "dark" ? "#202020" : "#fff" }}
      >
        {failed ? (
          <View className="flex-1 items-center justify-center gap-4">
            <AppText>{labels["sketch.sourceMissing"]}</AppText>
            <Pressable accessibilityRole="button" onPress={props.close}>
              <AppText>{labels["common.close"]}</AppText>
            </Pressable>
          </View>
        ) : (
          <WebView
            ref={view}
            source={source}
            originWhitelist={["*"]}
            scrollEnabled={false}
            allowFileAccess={false}
            setSupportMultipleWindows={false}
            onShouldStartLoadWithRequest={(request) =>
              request.url === "about:blank" || request.url === source.baseUrl
            }
            onError={() => setFailed(true)}
            onContentProcessDidTerminate={() => setFailed(true)}
            onRenderProcessGone={() => setFailed(true)}
            onMessage={(event) => {
              void handleMessage(event.nativeEvent.data).catch(() => {
                if (mounted.current) setFailed(true);
              });
            }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}
