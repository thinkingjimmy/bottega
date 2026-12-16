/**
 * [INPUT]: GT React Native localization hook and Space domain enum values.
 * [OUTPUT]: Localized creation kind, sort, and opened-window labels shared across Space UI surfaces.
 * [POS]: Centralizes Space copy so SpaceScreen, SpaceCreateSheet, and SpaceFilterSheet stay in sync.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";

import type { SpaceCreationKind, SpaceOpenedWindow, SpaceSortId } from "./spaceTypes";

export function useSpaceLabels() {
  const gt = useGT();

  const kindLabel = (kind: SpaceCreationKind): string => {
    switch (kind) {
      case "base":
        return gt`Base`;
      case "docs":
        return gt`Docs`;
      case "slides":
        return gt`Slides`;
      case "sheets":
        return gt`Sheets`;
      case "design":
        return gt`Design`;
      case "data":
        return gt`Data`;
      case "whiteboard":
        return gt`Whiteboard`;
      case "motion":
        return gt`Motion`;
      case "design-system":
        return gt`Design System`;
    }
  };

  const sortLabel = (sortId: SpaceSortId): string => {
    switch (sortId) {
      case "opened":
        return gt`Recently opened`;
      case "updated":
        return gt`Recently modified`;
      case "created":
        return gt`Date created`;
      case "name":
        return gt`Name`;
    }
  };

  const openedWindowLabel = (window: SpaceOpenedWindow): string => {
    switch (window) {
      case "all":
        return gt`Any time`;
      case "today":
        return gt`Today`;
      case "week":
        return gt`Past 7 days`;
      case "month":
        return gt`Past 30 days`;
    }
  };

  return {
    kindLabel,
    sortLabel,
    openedWindowLabel,
  };
}
