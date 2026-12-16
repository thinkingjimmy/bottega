/**
 * [INPUT]: A mobile SpaceItem, color scheme flag, muted icon tint, and the host's prepared HTTP base URL.
 * [OUTPUT]: A Figma-style 16:10 neutral-canvas thumbnail well with a crisp bottom divider, type-aware framing, and neutral miniature fallbacks.
 * [POS]: Visual preview surface for every card in the mobile Space gallery grid.
 * [PROTOCOL]: Update this header when making changes.
 */

import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import * as Option from "effect/Option";
import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { usePreparedConnection } from "../../../state/session";
import { SpaceCreationIcon } from "./SpaceArtwork";
import { spaceThumbnailImageFit, spaceTilePalette } from "./spaceScreen.logic";
import type { SpaceCreationKind, SpaceItem } from "./spaceTypes";

function fallbackTones(isDark: boolean) {
  return {
    sheetBorder: isDark ? "rgba(255,255,255,0.11)" : "rgba(0,0,0,0.08)",
    divider: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
    headerBg: isDark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.025)",
    barStrongNeutral: isDark ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.18)",
    barMediumNeutral: isDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.13)",
    barLightNeutral: isDark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.09)",
    connector: isDark ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.20)",
    swatchDark: isDark ? "rgba(255,255,255,0.78)" : "rgba(10,10,10,0.80)",
  };
}

function SpaceThumbnailFallback(props: {
  readonly kind: SpaceCreationKind;
  readonly isDark: boolean;
}) {
  const { kind, isDark } = props;
  const palette = spaceTilePalette(kind, isDark);
  const tones = fallbackTones(isDark);
  const sheetStyle = {
    borderWidth: 1,
    borderColor: tones.sheetBorder,
  } as const;

  switch (kind) {
    case "base":
    case "sheets":
      return (
        <View className="size-full items-center justify-center p-3.5">
          <View
            className="size-full flex-col overflow-hidden rounded-md bg-surface"
            style={sheetStyle}
          >
            <View
              className="flex-row items-center gap-2 px-2.5 py-2"
              style={{
                backgroundColor: tones.headerBg,
                borderBottomWidth: 1,
                borderBottomColor: tones.divider,
              }}
            >
              <View style={{ flex: 1.2 }}>
                <View
                  style={{
                    height: 6,
                    width: "80%",
                    borderRadius: 999,
                    backgroundColor: palette.barStrong,
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <View
                  style={{
                    height: 6,
                    width: "60%",
                    borderRadius: 999,
                    backgroundColor: tones.barMediumNeutral,
                  }}
                />
              </View>
              <View style={{ flex: 0.8 }}>
                <View
                  style={{
                    height: 6,
                    width: "66%",
                    borderRadius: 999,
                    backgroundColor: tones.barLightNeutral,
                  }}
                />
              </View>
            </View>

            <View className="flex-1 flex-col">
              <View
                className="flex-1 flex-row items-center gap-2 px-2.5"
                style={{ borderBottomWidth: 1, borderBottomColor: tones.divider }}
              >
                <View style={{ flex: 1.2 }}>
                  <View
                    style={{
                      height: 6,
                      width: "75%",
                      borderRadius: 999,
                      backgroundColor: tones.barMediumNeutral,
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <View
                    style={{
                      height: 8,
                      width: 40,
                      borderRadius: 999,
                      backgroundColor: palette.barSoft,
                      opacity: 0.78,
                    }}
                  />
                </View>
                <View style={{ flex: 0.8 }}>
                  <View
                    style={{
                      height: 6,
                      width: "50%",
                      borderRadius: 999,
                      backgroundColor: tones.barLightNeutral,
                    }}
                  />
                </View>
              </View>

              <View
                className="flex-1 flex-row items-center gap-2 px-2.5"
                style={{ borderBottomWidth: 1, borderBottomColor: tones.divider }}
              >
                <View style={{ flex: 1.2 }}>
                  <View
                    style={{
                      height: 6,
                      width: "66%",
                      borderRadius: 999,
                      backgroundColor: tones.barLightNeutral,
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <View
                    style={{
                      height: 6,
                      width: "60%",
                      borderRadius: 999,
                      backgroundColor: tones.barLightNeutral,
                    }}
                  />
                </View>
                <View style={{ flex: 0.8 }}>
                  <View
                    style={{
                      height: 6,
                      width: "66%",
                      borderRadius: 999,
                      backgroundColor: tones.barLightNeutral,
                    }}
                  />
                </View>
              </View>

              <View className="flex-1 flex-row items-center gap-2 px-2.5">
                <View style={{ flex: 1.2 }}>
                  <View
                    style={{
                      height: 6,
                      width: "80%",
                      borderRadius: 999,
                      backgroundColor: tones.barLightNeutral,
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <View
                    style={{
                      height: 8,
                      width: 32,
                      borderRadius: 999,
                      backgroundColor: palette.barSoft,
                      opacity: 0.62,
                    }}
                  />
                </View>
                <View style={{ flex: 0.8 }}>
                  <View
                    style={{
                      height: 6,
                      width: "40%",
                      borderRadius: 999,
                      backgroundColor: tones.barLightNeutral,
                    }}
                  />
                </View>
              </View>
            </View>
          </View>
        </View>
      );

    case "design":
      return (
        <View className="size-full flex-row items-center justify-center gap-3 p-4">
          <View style={{ width: "52%", height: "78%" }} className="flex-col gap-1.5">
            <View
              style={{
                height: 4,
                width: 36,
                borderRadius: 999,
                backgroundColor: tones.barStrongNeutral,
              }}
            />
            <View className="flex-1 flex-col gap-2 rounded-md bg-surface p-2.5" style={sheetStyle}>
              <View
                style={{
                  height: 22,
                  width: "100%",
                  borderRadius: 3,
                  backgroundColor: palette.barSoft,
                  opacity: 0.85,
                }}
              />
              <View
                style={{
                  height: 6,
                  width: "75%",
                  borderRadius: 999,
                  backgroundColor: tones.barMediumNeutral,
                }}
              />
              <View
                style={{
                  height: 6,
                  width: "50%",
                  borderRadius: 999,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
            </View>
          </View>

          <View style={{ width: "32%", height: "78%" }} className="flex-col gap-1.5">
            <View
              style={{
                height: 4,
                width: 24,
                borderRadius: 999,
                backgroundColor: tones.barMediumNeutral,
              }}
            />
            <View className="flex-1 flex-col gap-1.5 rounded-md bg-surface p-2" style={sheetStyle}>
              <View
                style={{
                  height: 8,
                  width: "66%",
                  borderRadius: 999,
                  backgroundColor: palette.barStrong,
                }}
              />
              <View
                style={{
                  height: 6,
                  width: "100%",
                  borderRadius: 999,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
              <View
                className="mt-auto rounded-xs bg-subtle"
                style={{ height: 24, width: "100%" }}
              />
            </View>
          </View>
        </View>
      );

    case "slides":
      return (
        <View className="size-full items-center justify-center p-4">
          <View
            className="flex-row items-center gap-3 rounded-md bg-surface p-3.5"
            style={[sheetStyle, { width: "86%", aspectRatio: 16 / 9 }]}
          >
            <View className="flex-1 flex-col gap-2">
              <View
                style={{
                  height: 8,
                  width: "80%",
                  borderRadius: 999,
                  backgroundColor: palette.barStrong,
                }}
              />
              <View
                style={{
                  height: 6,
                  width: "100%",
                  borderRadius: 999,
                  backgroundColor: tones.barMediumNeutral,
                }}
              />
              <View
                style={{
                  height: 6,
                  width: "66%",
                  borderRadius: 999,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
            </View>
            <View
              style={{
                width: "38%",
                height: "100%",
                borderRadius: 4,
                backgroundColor: palette.barSoft,
                opacity: 0.78,
              }}
            />
          </View>
        </View>
      );

    case "docs":
      return (
        <View className="size-full items-center justify-end px-6 pt-3.5">
          <View
            className="flex-col gap-2 rounded-t-md bg-surface px-3.5 pt-3.5"
            style={{
              width: "70%",
              height: "100%",
              borderWidth: 1,
              borderBottomWidth: 0,
              borderColor: tones.sheetBorder,
            }}
          >
            <View
              style={{
                height: 8,
                width: "60%",
                borderRadius: 999,
                backgroundColor: palette.barStrong,
              }}
            />
            <View className="mt-1 flex-col gap-1.5">
              <View
                style={{
                  height: 6,
                  width: "100%",
                  borderRadius: 999,
                  backgroundColor: tones.barMediumNeutral,
                }}
              />
              <View
                style={{
                  height: 6,
                  width: "92%",
                  borderRadius: 999,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
              <View
                style={{
                  height: 6,
                  width: "80%",
                  borderRadius: 999,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
            </View>
            <View className="mt-1.5 flex-col gap-1.5">
              <View
                style={{
                  height: 6,
                  width: "100%",
                  borderRadius: 999,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
              <View
                style={{
                  height: 6,
                  width: "75%",
                  borderRadius: 999,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
            </View>
          </View>
        </View>
      );

    case "whiteboard":
      return (
        <View className="relative size-full items-center justify-center p-4">
          <Svg width="88%" height="100%" viewBox="0 0 220 120" fill="none">
            <Path
              d="M74 44h28c6 0 10 4 10 10v12c0 6 4 10 10 10h24"
              stroke={tones.connector}
              strokeWidth={1.6}
              strokeLinecap="round"
            />
            <Path
              d="M74 44h28c6 0 10-4 10-10v-2c0-6 4-10 10-10h24"
              stroke={tones.connector}
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeDasharray="3 3"
            />
          </Svg>
          <View
            className="absolute rounded-md bg-surface p-1.5"
            style={[sheetStyle, { left: "14%", top: "28%", width: 68, height: 32 }]}
          >
            <View
              style={{
                height: 6,
                width: 36,
                borderRadius: 999,
                backgroundColor: palette.barStrong,
              }}
            />
            <View
              style={{
                marginTop: 6,
                height: 4,
                width: 24,
                borderRadius: 999,
                backgroundColor: tones.barMediumNeutral,
              }}
            />
          </View>
          <View
            className="absolute rounded-md bg-surface p-1.5"
            style={[sheetStyle, { right: "14%", top: "16%", width: 68, height: 28 }]}
          >
            <View
              style={{
                height: 6,
                width: 40,
                borderRadius: 999,
                backgroundColor: tones.barMediumNeutral,
              }}
            />
          </View>
          <View
            className="absolute rounded-md bg-surface p-1.5"
            style={[sheetStyle, { right: "14%", bottom: "22%", width: 68, height: 32 }]}
          >
            <View
              style={{
                height: 6,
                width: 32,
                borderRadius: 999,
                backgroundColor: palette.barSoft,
                opacity: 0.85,
              }}
            />
            <View
              style={{
                marginTop: 6,
                height: 4,
                width: 40,
                borderRadius: 999,
                backgroundColor: tones.barLightNeutral,
              }}
            />
          </View>
        </View>
      );

    case "data":
      return (
        <View className="size-full items-center justify-center p-3.5">
          <View className="size-full flex-col gap-2.5 rounded-md bg-surface p-3" style={sheetStyle}>
            <View className="flex-row gap-2">
              <View className="flex-1 rounded-sm bg-subtle p-1.5">
                <View
                  style={{
                    height: 4,
                    width: 32,
                    borderRadius: 999,
                    backgroundColor: tones.barMediumNeutral,
                  }}
                />
                <View
                  style={{
                    marginTop: 6,
                    height: 8,
                    width: 48,
                    borderRadius: 999,
                    backgroundColor: palette.barStrong,
                  }}
                />
              </View>
              <View className="flex-1 rounded-sm bg-subtle p-1.5">
                <View
                  style={{
                    height: 4,
                    width: 28,
                    borderRadius: 999,
                    backgroundColor: tones.barMediumNeutral,
                  }}
                />
                <View
                  style={{
                    marginTop: 6,
                    height: 8,
                    width: 40,
                    borderRadius: 999,
                    backgroundColor: tones.barStrongNeutral,
                  }}
                />
              </View>
            </View>
            <View className="mt-auto flex-1 flex-row items-end gap-2 px-1 pt-1">
              <View
                style={{
                  flex: 1,
                  height: "42%",
                  borderTopLeftRadius: 3,
                  borderTopRightRadius: 3,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
              <View
                style={{
                  flex: 1,
                  height: "64%",
                  borderTopLeftRadius: 3,
                  borderTopRightRadius: 3,
                  backgroundColor: tones.barMediumNeutral,
                }}
              />
              <View
                style={{
                  flex: 1,
                  height: "52%",
                  borderTopLeftRadius: 3,
                  borderTopRightRadius: 3,
                  backgroundColor: palette.barSoft,
                  opacity: 0.82,
                }}
              />
              <View
                style={{
                  flex: 1,
                  height: "88%",
                  borderTopLeftRadius: 3,
                  borderTopRightRadius: 3,
                  backgroundColor: palette.barStrong,
                }}
              />
              <View
                style={{
                  flex: 1,
                  height: "70%",
                  borderTopLeftRadius: 3,
                  borderTopRightRadius: 3,
                  backgroundColor: tones.barMediumNeutral,
                }}
              />
            </View>
          </View>
        </View>
      );

    case "design-system":
      return (
        <View className="size-full items-center justify-center p-3.5">
          <View className="size-full flex-col gap-2.5 rounded-md bg-surface p-3" style={sheetStyle}>
            <View className="flex-row gap-1.5">
              <View
                style={{
                  flex: 1,
                  aspectRatio: 1,
                  borderRadius: 4,
                  backgroundColor: palette.barStrong,
                }}
              />
              <View
                style={{
                  flex: 1,
                  aspectRatio: 1,
                  borderRadius: 4,
                  backgroundColor: palette.barSoft,
                }}
              />
              <View
                style={{
                  flex: 1,
                  aspectRatio: 1,
                  borderRadius: 4,
                  backgroundColor: tones.swatchDark,
                }}
              />
              <View
                className="bg-subtle"
                style={{
                  flex: 1,
                  aspectRatio: 1,
                  borderRadius: 4,
                  borderWidth: 1,
                  borderColor: tones.sheetBorder,
                }}
              />
            </View>
            <View className="mt-auto flex-col gap-1.5">
              <View
                style={{
                  height: 8,
                  width: "50%",
                  borderRadius: 999,
                  backgroundColor: tones.barStrongNeutral,
                }}
              />
              <View
                style={{
                  height: 6,
                  width: "80%",
                  borderRadius: 999,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
            </View>
          </View>
        </View>
      );

    case "motion":
      return (
        <View className="size-full items-center justify-center p-4">
          <View
            className="flex-col justify-between rounded-md bg-surface p-2.5"
            style={[sheetStyle, { width: "86%", aspectRatio: 16 / 9 }]}
          >
            <View className="flex-1 items-center justify-center">
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 999,
                  backgroundColor: palette.barSoft,
                  opacity: 0.9,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Svg width={12} height={12} viewBox="0 0 12 12" style={{ marginLeft: 2 }}>
                  <Path d="M3 2l7 4-7 4V2Z" fill={palette.barStrong} />
                </Svg>
              </View>
            </View>
            <View className="flex-row items-center gap-1.5">
              <View
                style={{
                  height: 4,
                  width: "40%",
                  borderRadius: 999,
                  backgroundColor: palette.barStrong,
                }}
              />
              <View
                style={{
                  flex: 1,
                  height: 4,
                  borderRadius: 999,
                  backgroundColor: tones.barLightNeutral,
                }}
              />
            </View>
          </View>
        </View>
      );
  }
}

export function SpaceCardThumbnail(props: {
  readonly item: SpaceItem;
  readonly isDark: boolean;
  readonly mutedIconColor: string;
}) {
  const { item, isDark, mutedIconColor } = props;
  const prepared = usePreparedConnection(item.environmentId);
  const httpBaseUrl = Option.isSome(prepared) ? prepared.value.httpBaseUrl : null;
  const thumbnailUri =
    item.kind === "artifact" && item.thumbnailUrl && httpBaseUrl
      ? resolveAssetUrl(httpBaseUrl, item.thumbnailUrl)
      : null;
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  const [failedUri, setFailedUri] = useState<string | null>(null);

  const ready = thumbnailUri !== null && loadedUri === thumbnailUri;
  const loading = thumbnailUri !== null && failedUri !== thumbnailUri && !ready;
  const fit = item.kind === "artifact" ? spaceThumbnailImageFit(item.artifactType) : null;

  return (
    <View
      className="relative w-full overflow-hidden border-b border-border bg-subtle"
      style={{ aspectRatio: 16 / 10 }}
    >
      {thumbnailUri && fit && failedUri !== thumbnailUri ? (
        <Image
          source={{ uri: thumbnailUri }}
          contentFit={fit.contentFit}
          contentPosition={fit.contentPosition}
          onLoad={() => setLoadedUri(thumbnailUri)}
          onError={() => setFailedUri(thumbnailUri)}
          style={[StyleSheet.absoluteFill, { opacity: ready ? 1 : 0 }]}
        />
      ) : null}

      {loading ? (
        <View className="size-full items-center justify-center" style={{ opacity: 0.35 }}>
          <SpaceCreationIcon kind={item.creationKind} size={24} color={mutedIconColor} />
        </View>
      ) : !ready ? (
        <SpaceThumbnailFallback kind={item.creationKind} isDark={isDark} />
      ) : null}
    </View>
  );
}
