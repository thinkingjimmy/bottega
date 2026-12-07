/**
 * [INPUT]: Resolved account avatar URL, fallback initial, and pixel dimensions.
 * [OUTPUT]: Circular mobile account avatar showing the OAuth/profile photo with an automatic monochrome initial fallback.
 * [POS]: Shared avatar view for MobileSettingsAccountCard and MobileConnectRouteScreen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Image } from "expo-image";
import { useState } from "react";
import { View } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";

export function MobileAccountAvatar({
  avatarUrl,
  initial,
  size,
  fontSize,
}: {
  readonly avatarUrl: string | null;
  readonly initial: string;
  readonly size: number;
  readonly fontSize: number;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = avatarUrl !== null && failedUrl !== avatarUrl;

  if (showImage) {
    return (
      <Image
        source={{ uri: avatarUrl }}
        recyclingKey={avatarUrl}
        contentFit="cover"
        cachePolicy="memory-disk"
        style={{ width: size, height: size, borderRadius: size / 2 }}
        onError={() => setFailedUrl(avatarUrl)}
      />
    );
  }

  return (
    <View
      className="items-center justify-center rounded-full bg-foreground"
      style={{ width: size, height: size }}
    >
      <Text className="font-t3-semibold text-screen" style={{ fontSize }}>
        {initial}
      </Text>
    </View>
  );
}
