/**
 * [INPUT]: The active route and its eligibility to handle Android Back.
 * [OUTPUT]: Workspace navigation and the Back listener for a top-level detail.
 * [POS]: Routes Android workspace screens back to their list.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StackActions, useFocusEffect, useNavigation } from "@react-navigation/native";
import { useCallback } from "react";
import { BackHandler, Keyboard, Platform } from "react-native";
import { returnToAndroidWorkspaceList } from "../../../lib/android-workspace-navigation";
import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";

export function useWorkspaceBackNavigation() {
  const navigation = useNavigation();
  // bottega: Keep the thread's Back listener below transient overlays across renders.
  return useCallback(() => {
    if (Platform.OS === "android") returnToAndroidWorkspaceList(navigation);
    else if (navigation.canGoBack()) navigation.goBack();
    else navigation.dispatch(StackActions.replace("Home"));
  }, [navigation]);
}

export function useAndroidWorkspaceBack(enabled = true) {
  const goBack = useWorkspaceBackNavigation();
  const { dismissVisibleInspector } = useAdaptiveWorkspaceLayout();
  useFocusEffect(
    useCallback(() => {
      // bottega: An embedded child thread doesn't own the workspace Back button.
      if (Platform.OS !== "android" || !enabled) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (Keyboard.isVisible()) Keyboard.dismiss();
        else if (!dismissVisibleInspector()) goBack();
        return true;
      });
      return () => subscription.remove();
    }, [dismissVisibleInspector, enabled, goBack]),
  );
  return goBack;
}
