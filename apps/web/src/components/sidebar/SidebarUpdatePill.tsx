/**
 * [INPUT]: Desktop updater state, machine policies, and the software update list.
 * [OUTPUT]: The sidebar update entry point, desktop update actions, and the architecture warning.
 * [POS]: Opens known updates from the sidebar and runs checks on explicit request.
 * [PROTOCOL]: Update this header when making changes.
 */

import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { managedUpdatesDenial } from "@t3tools/client-runtime/contract-labels";
import { type DesktopBridge, type DesktopUpdateState } from "@t3tools/contracts";
import { TriangleAlertIcon } from "lucide-react";
import { getMessages, msg, T, useGT, useMessages } from "gt-react";
import { type ComponentProps, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { SoftwareUpdatesDialog } from "~/bottega/sidebar/updates/SoftwareUpdatesDialog";
// bottega: Gate legacy sidebar update control behind BOTTEGA_HIDDEN_FEATURES and route to unified anchor.
import { shouldSuppressDesktopActionErrorToast } from "~/bottega/sidebar/updates/sidebarUpdateSurface";
import { UnifiedSidebarUpdateControl } from "~/bottega/sidebar/updates/UnifiedSidebarUpdateControl";
import { useSoftwareUpdates } from "~/bottega/sidebar/updates/useSoftwareUpdates";
import { isElectron } from "../../env";
import { ensureLocalApi } from "../../localApi";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { cn } from "../../lib/utils";
import { useDesktopUpdateState } from "../../state/desktopUpdate";
import { usePrimaryManagedPolicy } from "../../state/managedPolicy";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  canCheckForUpdate,
  getArm64IntelBuildWarningDescription,
  getDesktopUpdateActionError,
  getDesktopUpdateNewerInstallOffer,
  getDesktopUpdateDisabledReason,
  getDesktopUpdateDownloadedVersion,
  getDesktopUpdateInstallConfirmationMessage,
  installDesktopUpdate,
  resolveDesktopUpdateButtonAction,
  shouldShowArm64IntelBuildWarning,
} from "../desktopUpdate.logic";
import { showDesktopUpdateDownloadedToast } from "../desktopUpdate.toast";
import { useCheckProviderUpdates } from "../ProviderUpdatesAction";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SidebarMenuItem } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  DesktopUpdateStatusIcon,
  type DesktopUpdateStatusIconState,
  shouldContinueDesktopUpdateCheckAnimation,
  shouldShowDesktopUpdateCheckIcon,
} from "./DesktopUpdateStatusIcon";
import { SidebarUpdateReleaseNotes } from "./SidebarUpdateReleaseNotes";
import { SidebarUpdateCapsule } from "./SidebarUpdateCapsule";
import type { UpdateEverythingRun, UpdateRunLocalState } from "./updateEverything.logic";
import {
  clearSavedUpdateEverythingResult,
  saveUpdateEverythingResult,
  useUpdateEverythingRun,
} from "./updateEverythingRun";
import { useUpdateEverything, type ReportLocalUpdateError } from "./useUpdateEverything";

type SidebarUpdatePopoverChangeDetails = Parameters<
  NonNullable<ComponentProps<typeof Popover>["onOpenChange"]>
>[1];
type SidebarUpdatePopoverHandle = ReturnType<typeof PopoverCreateHandle>;

function shouldUseSidebarUpdateReleaseNotesPopover(
  showUpdateDetails: boolean,
  state: DesktopUpdateState | null,
): boolean {
  return showUpdateDetails && (state?.releaseNotes.length ?? 0) > 0;
}

function handleSidebarUpdateReleaseNotesPopoverOpenChange(
  _open: boolean,
  details: Pick<SidebarUpdatePopoverChangeDetails, "reason" | "cancel">,
): void {
  if (details.reason === "trigger-press") details.cancel();
}

function openSidebarUpdateReleaseNotesPopoverOnForwardTab(
  event: { readonly key: string; readonly shiftKey: boolean },
  handle: Pick<SidebarUpdatePopoverHandle, "open">,
  triggerId: string,
): void {
  if (event.key !== "Tab" || event.shiftKey) return;
  // Hover-open popovers do not manage focus. Promote this one before native Tab runs.
  flushSync(() => handle.open(triggerId));
}

function resolveSidebarUpdatePresentation({
  action,
  hasUpdates,
  run,
  isDownloading,
  showCheckIcon,
}: {
  readonly action: ReturnType<typeof resolveDesktopUpdateButtonAction>;
  readonly hasUpdates: boolean;
  readonly run: UpdateEverythingRun | null;
  readonly isDownloading: boolean;
  readonly showCheckIcon: boolean;
}) {
  const showUpdateDetails = hasUpdates || run !== null;
  const iconStatus: DesktopUpdateStatusIconState = showCheckIcon
    ? "checking"
    : isDownloading
      ? "downloading"
      : run !== null
        ? run.localVersion !== null && action === "install"
          ? "downloaded"
          : "everything"
        : action === "install"
          ? "downloaded"
          : action === "download"
            ? "available"
            : hasUpdates
              ? "everything"
              : "idle";

  return {
    iconStatus,
    showUpdateDetails,
    showUpdateIconState: showUpdateDetails && !showCheckIcon,
  } as const;
}

export function SidebarUpdateArchitectureWarning() {
  return isElectron ? <SidebarUpdateArchitectureWarningContent /> : null;
}

function SidebarUpdateArchitectureWarningContent() {
  const state = useDesktopUpdateState();
  const messages = useMessages();
  const visible = shouldShowArm64IntelBuildWarning(state);
  const description =
    state && visible ? getArm64IntelBuildWarningDescription(state, messages) : null;

  if (!visible || !description) return null;

  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>
        <T>Intel build on Apple Silicon</T>
      </AlertTitle>
      <AlertDescription>{description}</AlertDescription>
    </Alert>
  );
}

const toastUpdateError: ReportLocalUpdateError = (title, description) => {
  toastManager.add(stackedThreadToast({ type: "error", title, description }));
};

export async function downloadLocalUpdate(
  bridge: DesktopBridge,
  {
    notifyDownloaded,
    reportError = toastUpdateError,
  }: { readonly notifyDownloaded: boolean; readonly reportError?: ReportLocalUpdateError },
): Promise<string | null> {
  try {
    const result = await bridge.downloadUpdate();
    if (result.completed && notifyDownloaded) {
      showDesktopUpdateDownloadedToast(bridge, result.state, await getMessages());
    }
    const actionError = getDesktopUpdateActionError(result);
    if (actionError)
      reportError((await getMessages())(msg("Could not download update")), actionError);
    return result.completed ? getDesktopUpdateDownloadedVersion(result.state) : null;
  } catch (error) {
    const m = await getMessages();
    reportError(
      m(msg("Could not start update download")),
      thrownErrorMessage(error, m) ?? m(msg("An unexpected error occurred.")),
    );
    return null;
  }
}

export async function installLocalUpdate(
  bridge: DesktopBridge,
  expectedVersion: string,
  reportError: ReportLocalUpdateError = toastUpdateError,
): Promise<boolean> {
  try {
    const result = await installDesktopUpdate(bridge, expectedVersion);
    if (result.completed && result.accepted) return true;
    const m = await getMessages();
    // bottega: A newer release replaces the install: it downloads now and is not an error.
    const newerOffer = getDesktopUpdateNewerInstallOffer(result, expectedVersion);
    if (newerOffer !== null) {
      toastManager.add(
        stackedThreadToast({
          type: "info",
          title: m(msg`Bottega ${{ version: newerOffer }} is available`),
          description: m(msg("It downloads now. Install it when the download is done.")),
        }),
      );
      return false;
    }
    const actionError = getDesktopUpdateActionError(result, expectedVersion, m);
    if (actionError) {
      reportError(m(msg("Could not install update")), actionError);
      return false;
    }
    return result.accepted;
  } catch (error) {
    const m = await getMessages();
    reportError(
      m(msg("Could not install update")),
      thrownErrorMessage(error, m) ?? m(msg("Install failed.")),
    );
    return false;
  }
}

// bottega: Suppress standalone desktop error toasts only when the expanded sidebar anchor displays the exact updater error.
const reportLocalUpdateErrorIfUnhandled: ReportLocalUpdateError = (title, description) => {
  if (shouldSuppressDesktopActionErrorToast(description)) return;
  toastUpdateError(title, description);
};

async function downloadSidebarLocalUpdate(): Promise<boolean> {
  const bridge = window.desktopBridge;
  return bridge
    ? Boolean(
        await downloadLocalUpdate(bridge, {
          notifyDownloaded: false,
          reportError: reportLocalUpdateErrorIfUnhandled,
        }),
      )
    : false;
}

// bottega: Retain the local result through a renderer restart.
async function restartLocalUpdate(version: string): Promise<boolean> {
  const bridge = window.desktopBridge;
  if (!bridge) return false;
  saveUpdateEverythingResult({
    localVersion: version,
    updatedServers: 0,
    updatedProviders: 0,
    failures: [],
    restarting: [],
  });
  if (await installLocalUpdate(bridge, version, reportLocalUpdateErrorIfUnhandled)) return true;
  clearSavedUpdateEverythingResult();
  return false;
}

export async function confirmAndInstallLocalUpdate(
  bridge: DesktopBridge,
  state: DesktopUpdateState,
) {
  const version = state.downloadedVersion;
  if (!version) return;
  const m = await getMessages();
  try {
    const confirmed = await ensureLocalApi().dialogs.confirm(
      getDesktopUpdateInstallConfirmationMessage(state, m),
      { initialFocus: "confirm" },
    );
    if (!confirmed) return;
  } catch (error) {
    toastUpdateError(
      m(msg("Could not confirm update")),
      thrownErrorMessage(error, m) ?? m(msg("Update confirmation failed.")),
    );
    return;
  }
  await installLocalUpdate(bridge, version);
}

// bottega: Allow TopTabBar to place the update button at the far right with top-bar sizing and downward popups.
export function SidebarUpdatePill({
  placement = "sidebar",
}: {
  readonly placement?: "sidebar" | "top-bar";
} = {}) {
  // bottega: Render the unified fixed-size anchor and popover hub while preserving the inherited control behind BOTTEGA_HIDDEN_FEATURES.
  if (isHidden("sidebar-legacy-update-pill")) {
    return (
      <UnifiedSidebarUpdateControl
        placement={placement}
        downloadLocal={downloadSidebarLocalUpdate}
        restartLocal={restartLocalUpdate}
      />
    );
  }
  return <SidebarUpdateControl placement={placement} />;
}

function SidebarUpdateControl({ placement }: { readonly placement: "sidebar" | "top-bar" }) {
  const isTopBar = placement === "top-bar";
  const popupSide = isTopBar ? "bottom" : "top";
  const popupAlign = isTopBar ? "end" : "center";
  const updateState = useDesktopUpdateState();
  const gt = useGT();
  const messages = useMessages();
  // The desktop updates this machine, whose policy the primary environment reports.
  const updatesDenial = managedUpdatesDenial(usePrimaryManagedPolicy(), messages);
  // bottega: Keep an unavailable desktop updater out of sidebar actions.
  const state =
    isElectron && getDesktopUpdateDisabledReason(updateState, updatesDenial, messages) === null
      ? updateState
      : null;
  const [isManualCheckPending, setIsManualCheckPending] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [checkAnimationKey, setCheckAnimationKey] = useState(0);
  const [releaseNotesPopoverHandle] = useState(() => PopoverCreateHandle());
  const suppressReleaseNotesFocusOpen = useRef(false);
  const releaseNotesPopupRef = useRef<HTMLDivElement>(null);
  const releaseNotesTriggerId = useId();
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const updateStatus = state?.status;
  const [isCheckAnimationLatched, setIsCheckAnimationLatched] = useState(
    () => !prefersReducedMotion && updateStatus === "checking",
  );
  const [latchInputs, setLatchInputs] = useState({ prefersReducedMotion, updateStatus });
  if (
    latchInputs.prefersReducedMotion !== prefersReducedMotion ||
    latchInputs.updateStatus !== updateStatus
  ) {
    setLatchInputs({ prefersReducedMotion, updateStatus });
    if (prefersReducedMotion) {
      setIsCheckAnimationLatched(false);
    } else if (updateStatus === "checking") {
      setIsCheckAnimationLatched(true);
    }
  }

  const action = state ? resolveDesktopUpdateButtonAction(state) : "none";
  const isDownloading = state?.status === "downloading";
  const localUpdateVersion =
    state && action !== "none" ? getDesktopUpdateDownloadedVersion(state) : null;
  const checkProviderUpdates = useCheckProviderUpdates();
  const run = useUpdateEverythingRun();
  // bottega: The capsule's retry state reads the fleet machines as upstream does; the per-software list below stays Bottega's.
  const everything = useUpdateEverything(localUpdateVersion, undefined, updatesOpen);
  // bottega: Open the same per-software list for desktop, server, and provider updates.
  const updates = useSoftwareUpdates(
    state,
    {
      download: async () => {
        const bridge = window.desktopBridge;
        return bridge
          ? Boolean(await downloadLocalUpdate(bridge, { notifyDownloaded: false }))
          : false;
      },
      upgrade: restartLocalUpdate,
    },
    run !== null,
  );
  const isChecking = isManualCheckPending || state?.status === "checking";
  const showCheckIcon = shouldShowDesktopUpdateCheckIcon({
    isAnimationLatched: isCheckAnimationLatched,
    isChecking,
    prefersReducedMotion,
  });
  const { iconStatus, showUpdateDetails, showUpdateIconState } = resolveSidebarUpdatePresentation({
    action,
    hasUpdates: updates.available,
    run,
    isDownloading,
    showCheckIcon,
  });
  const tooltip = updates.available
    ? gt`Software updates`
    : showCheckIcon
      ? gt`Checking for updates…`
      : gt`Check for updates`;
  const isInteractionDisabled = !updates.available && (showCheckIcon || !canCheckForUpdate(state));
  const showReleaseNotesPopover =
    run === null &&
    !updatesOpen &&
    shouldUseSidebarUpdateReleaseNotesPopover(showUpdateDetails, state);

  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);
  const [releaseNotesTriggerFocusVisible, setReleaseNotesTriggerFocusVisible] = useState(false);
  // Release notes close when they stop applying, and open when they start
  // applying while the trigger already holds keyboard focus.
  const [releaseNotesShownBefore, setReleaseNotesShownBefore] = useState(showReleaseNotesPopover);
  if (releaseNotesShownBefore !== showReleaseNotesPopover) {
    setReleaseNotesShownBefore(showReleaseNotesPopover);
    setReleaseNotesOpen(showReleaseNotesPopover && releaseNotesTriggerFocusVisible);
  }

  const handleAction = () => {
    const bridge = window.desktopBridge;
    if (isInteractionDisabled) return;

    // bottega: The subscribed inventory already contains the updates shown in the dialog.
    if (updates.available) {
      setUpdatesOpen(true);
      setReleaseNotesOpen(false);
      // With no app update on offer, a newer build found now adds this app's row too.
      if (bridge && action === "none" && canCheckForUpdate(state)) {
        void bridge.checkForUpdate().catch(() => undefined);
      }
      return;
    }

    if (!bridge || !state) return;
    setIsManualCheckPending(true);

    if (!prefersReducedMotion) {
      setIsCheckAnimationLatched(true);
      setCheckAnimationKey((key) => key + 1);
    }
    const appCheck = bridge
      .checkForUpdate()
      .then((result) => {
        if (result.checked) return;
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not check for updates`,
            description:
              result.state.message ?? gt`Automatic updates are not available in this build.`,
          }),
        );
      })
      .catch((error) => {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not check for updates`,
            description: thrownErrorMessage(error, messages) ?? gt`Update check failed.`,
          }),
        );
      });
    void Promise.allSettled([appCheck, checkProviderUpdates()]).then(() =>
      setIsManualCheckPending(false),
    );
  };

  const handleCheckAnimationIteration = () => {
    setIsCheckAnimationLatched(
      shouldContinueDesktopUpdateCheckAnimation({
        isChecking,
        prefersReducedMotion,
      }),
    );
  };

  if (!state && !updates.available && !updatesOpen && run === null) return null;

  const statusIcon = (
    <DesktopUpdateStatusIcon
      key={showCheckIcon ? checkAnimationKey : iconStatus}
      downloadPercent={state?.downloadPercent ?? null}
      isCheckAnimating={showCheckIcon && !prefersReducedMotion}
      onCheckAnimationIteration={handleCheckAnimationIteration}
      status={iconStatus}
    />
  );
  const updatesDialog = (
    <SoftwareUpdatesDialog
      open={updatesOpen}
      onOpenChange={(open) => {
        setUpdatesOpen(open);
        if (!open) updates.clearFinished();
      }}
      groups={updates.groups}
      checking={isChecking}
      onAction={(id) => void updates.run(id)}
    />
  );

  if (run !== null) {
    const local: UpdateRunLocalState =
      run.localVersion === null
        ? null
        : state?.status === "downloading"
          ? { status: "downloading", percent: state.downloadPercent }
          : { status: "waiting" };
    return (
      <SidebarMenuItem
        className={isTopBar ? "shrink-0" : "@container/sidebar-update ml-auto flex min-w-8 flex-1"}
      >
        <SidebarUpdateCapsule
          run={run}
          current={everything.machines}
          local={local}
          icon={statusIcon}
          compact={isTopBar}
          popupSide={popupSide}
          {...(run.localVersion === null && action === "install" && localUpdateVersion !== null
            ? {
                onRestart: async () => {
                  await restartLocalUpdate(localUpdateVersion);
                },
              }
            : {})}
        />
        {updatesDialog}
      </SidebarMenuItem>
    );
  }

  const updateButton = (
    <button
      type="button"
      aria-label={tooltip}
      aria-disabled={isInteractionDisabled || undefined}
      className={cn(
        // bottega: Match sibling sidebar footer icon buttons with --control-radius (or compact size-7 in TopTabBar).
        "inline-flex items-center justify-center outline-hidden ring-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset",
        isTopBar ? "size-7 rounded-md" : "size-8 rounded-(--control-radius)",
        isInteractionDisabled ? "cursor-not-allowed" : "cursor-pointer",
        showUpdateIconState
          ? cn(
              "bg-sidebar-control-surface text-sidebar-foreground",
              !isInteractionDisabled && "hover:bg-sidebar-row-hover",
            )
          : isTopBar
            ? cn(
                "text-muted-foreground",
                !isInteractionDisabled && "hover:bg-foreground/[0.06] hover:text-foreground",
              )
            : cn(
                "text-(--sidebar-icon-color)",
                !isInteractionDisabled &&
                  "hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
              ),
        isInteractionDisabled && !showUpdateIconState && "opacity-60",
      )}
      onClick={handleAction}
      onBlur={() => {
        suppressReleaseNotesFocusOpen.current = false;
        setReleaseNotesTriggerFocusVisible(false);
      }}
      onFocus={(event) => {
        const focusVisible = event.currentTarget.matches(":focus-visible");
        setReleaseNotesTriggerFocusVisible(focusVisible);
        if (!showReleaseNotesPopover || !focusVisible) return;
        if (suppressReleaseNotesFocusOpen.current) {
          suppressReleaseNotesFocusOpen.current = false;
          return;
        }
        flushSync(() => releaseNotesPopoverHandle.open(releaseNotesTriggerId));
      }}
      onKeyDown={(event) => {
        if (!showReleaseNotesPopover) return;
        openSidebarUpdateReleaseNotesPopoverOnForwardTab(
          event,
          releaseNotesPopoverHandle,
          releaseNotesTriggerId,
        );
      }}
    >
      {statusIcon}
    </button>
  );

  return (
    <SidebarMenuItem className={isTopBar ? "shrink-0" : "ml-auto shrink-0"}>
      <Popover
        handle={releaseNotesPopoverHandle}
        open={releaseNotesOpen && showReleaseNotesPopover}
        triggerId={releaseNotesTriggerId}
        onOpenChange={(open, details) => {
          if (open && !showReleaseNotesPopover) {
            details.cancel();
            return;
          }
          handleSidebarUpdateReleaseNotesPopoverOpenChange(open, details);
          if (!details.isCanceled) setReleaseNotesOpen(open);
        }}
      >
        <Tooltip disabled={showReleaseNotesPopover}>
          <TooltipTrigger
            id={releaseNotesTriggerId}
            render={
              <PopoverTrigger
                {...(!showReleaseNotesPopover
                  ? {
                      "aria-controls": undefined,
                      "aria-expanded": undefined,
                      "aria-haspopup": undefined,
                    }
                  : {})}
                closeDelay={150}
                handle={releaseNotesPopoverHandle}
                id={releaseNotesTriggerId}
                openOnHover={showReleaseNotesPopover}
                render={updateButton}
              />
            }
          />
          {!showReleaseNotesPopover ? (
            <TooltipPopup
              align={popupAlign}
              side={popupSide}
              variant={showUpdateDetails ? "glass" : "default"}
            >
              <span className="whitespace-pre-line">{tooltip}</span>
            </TooltipPopup>
          ) : null}
        </Tooltip>
        {showReleaseNotesPopover && state ? (
          <PopoverPopup
            align={popupAlign}
            aria-label={gt`Update release notes`}
            initialFocus={false}
            onKeyDownCapture={(event) => {
              if (
                event.key === "Escape" &&
                releaseNotesPopupRef.current?.contains(document.activeElement)
              ) {
                suppressReleaseNotesFocusOpen.current = true;
              }
            }}
            ref={releaseNotesPopupRef}
            side={popupSide}
            tooltipStyle
          >
            <SidebarUpdateReleaseNotes shell={window.desktopBridge} state={state} />
          </PopoverPopup>
        ) : null}
      </Popover>
      {updatesDialog}
    </SidebarMenuItem>
  );
}
