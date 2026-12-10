/**
 * [INPUT]: Electron desktop update state, active router pathname, localized messages, localStorage dismissal state, desktopBridge, and toastManager.
 * [OUTPUT]: DesktopArchitectureToastCoordinator surfacing the Intel-on-Apple-Silicon warning in Bottega's bottom-right universal toast slot.
 * [POS]: Mounted in __root.tsx appHosts so the architecture warning stays out of the sidebar footer and offers direct Download / Restart actions.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useLocation } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { downloadLocalUpdate, installLocalUpdate } from "~/components/sidebar/SidebarUpdatePill";
import { toastManager } from "~/components/ui/toast";
import { stackedThreadToast } from "~/components/ui/toastHelpers";
import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useDesktopUpdateState } from "~/state/desktopUpdate";

import {
  ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY,
  resolveDesktopArchitectureToastModel,
} from "./desktopArchitectureToast.logic";

const ARM64_INTEL_WARNING_DISMISSED_VERSION_SCHEMA = Schema.NullOr(Schema.String);

export function DesktopArchitectureToastCoordinator({
  electron = isElectron,
}: {
  readonly electron?: boolean;
} = {}) {
  return electron ? <DesktopArchitectureToastCoordinatorContent /> : null;
}

function DesktopArchitectureToastCoordinatorContent() {
  const state = useDesktopUpdateState();
  const messages = useMessages();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [dismissedVersion, setDismissedVersion] = useLocalStorage(
    ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY,
    null,
    ARM64_INTEL_WARNING_DISMISSED_VERSION_SCHEMA,
  );

  const hasDesktopBridge = typeof window !== "undefined" && window.desktopBridge !== undefined;
  const model = resolveDesktopArchitectureToastModel({
    state,
    pathname,
    dismissedVersion,
    hasDesktopBridge,
    resolve: messages,
  });

  const shownRef = useRef<{ toastId: string; renderedKey: string } | null>(null);
  const programmaticallyClosedIdsRef = useRef(new Set<string>());

  const handleDownload = useEffectEvent(() => {
    const bridge = typeof window !== "undefined" ? window.desktopBridge : undefined;
    if (!bridge) return;
    void downloadLocalUpdate(bridge, { notifyDownloaded: false });
  });

  const handleInstall = useEffectEvent((expectedVersion: string | null) => {
    const bridge = typeof window !== "undefined" ? window.desktopBridge : undefined;
    if (!bridge) return;
    void installLocalUpdate(bridge, undefined, expectedVersion ?? undefined);
  });

  const handleToastClosed = useEffectEvent((toastId: string, version: string) => {
    if (programmaticallyClosedIdsRef.current.delete(toastId)) {
      return;
    }
    if (shownRef.current?.toastId === toastId) {
      shownRef.current = null;
    }
    setDismissedVersion(version);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens, updates, and closes a single imperative toastManager card for the Apple Silicon Rosetta architecture warning
  useEffect(() => {
    const closeShown = () => {
      const current = shownRef.current;
      if (!current) return;
      programmaticallyClosedIdsRef.current.add(current.toastId);
      shownRef.current = null;
      toastManager.close(current.toastId);
    };

    if (model === null) {
      closeShown();
      return;
    }

    if (shownRef.current?.renderedKey === model.renderedKey) {
      return;
    }

    const actionProps =
      model.actionKind === "download"
        ? {
            children: <T>Download</T>,
            onClick: handleDownload,
          }
        : model.actionKind === "install"
          ? {
              children: <T>Restart to update</T>,
              onClick: () => handleInstall(model.downloadedVersion),
            }
          : undefined;

    const baseOptions = stackedThreadToast({
      type: "warning",
      title: <T>Intel build on Apple Silicon</T>,
      description: model.description,
      timeout: 0,
      ...(actionProps !== undefined ? { actionProps } : {}),
      data: {
        hideCopyButton: true,
        fullDescription: true,
      },
    });

    if (shownRef.current) {
      const existingToastId = shownRef.current.toastId;
      toastManager.update(existingToastId, {
        ...baseOptions,
        // Base UI omits undefined keys on update; clear a removed action with empty children.
        ...(actionProps === undefined ? { actionProps: { children: null } } : {}),
        onClose: () => handleToastClosed(existingToastId, model.version),
      });
      shownRef.current = { toastId: existingToastId, renderedKey: model.renderedKey };
      return;
    }

    let createdToastId = "";
    createdToastId = toastManager.add({
      ...baseOptions,
      onClose: () => handleToastClosed(createdToastId, model.version),
    });
    shownRef.current = { toastId: createdToastId, renderedKey: model.renderedKey };
  }, [model]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the imperative toast without persisting dismissal when the coordinator unmounts
  useEffect(
    () => () => {
      const current = shownRef.current;
      if (!current) return;
      programmaticallyClosedIdsRef.current.add(current.toastId);
      shownRef.current = null;
      toastManager.close(current.toastId);
    },
    [],
  );

  return null;
}
