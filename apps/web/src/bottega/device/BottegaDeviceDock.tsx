/**
 * [INPUT]: Focused device stream view controls, platform/host metadata, and hardware action callbacks.
 * [OUTPUT]: BottegaDeviceDock — centered bottom floating hardware pill without a duplicate Tools button.
 * [POS]: Bottom floating hardware dock inside BottegaDeviceWorkspace.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DeviceHostSummary, DevicePlatform } from "@t3tools/contracts/device";
import { T, useGT } from "gt-react";
import {
  BoxIcon,
  CameraIcon,
  ChevronLeftIcon,
  HomeIcon,
  KeyboardIcon,
  MaximizeIcon,
  MoonIcon,
  PictureInPicture2Icon,
  PowerIcon,
  RotateCcwIcon,
  SmartphoneIcon,
  SquareIcon,
  SunIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import type { DeviceStreamHandle, DeviceViewControls } from "~/components/device/DeviceStreamView";
import type { DeviceControls } from "~/components/device/useDeviceControls";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from "~/components/ui/tooltip";

export function BottegaDeviceDock(props: {
  readonly platform: DevicePlatform;
  readonly hostKind: DeviceHostSummary["kind"] | undefined;
  readonly focusedDeviceName?: string;
  readonly showFocusBadge?: boolean;
  readonly handle: DeviceStreamHandle | null;
  readonly view: DeviceViewControls;
  readonly controls: DeviceControls;
  readonly screenshotPending: boolean;
  readonly onScreenshot: () => void;
  readonly onFloat: () => void;
  readonly onPowerOff: () => void;
}) {
  const { view, handle, controls } = props;
  const gt = useGT();
  const settings = controls.detail?.settings;
  const inputDisabled = !handle?.inputConnected;
  const runsHostCommands = props.hostKind === "local" || props.hostKind === "ssh";
  const nextAppearance = settings?.appearance === "dark" ? "light" : "dark";

  return (
    <TooltipProvider delay={150} closeDelay={0}>
      <aside
        aria-label={gt`Device controls`}
        data-layout="bottega-dock"
        className="flex max-w-full flex-col items-center gap-2"
      >
        {view.foldingControls ? <div>{view.foldingControls}</div> : null}

        <div className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-border/80 bg-background/95 p-1 shadow-md backdrop-blur-sm [scrollbar-width:none]">
          {props.showFocusBadge && props.focusedDeviceName ? (
            <span className="max-w-36 truncate border-r border-border/70 pr-2.5 pl-2 text-2xs font-medium text-muted-foreground">
              {props.focusedDeviceName}
            </span>
          ) : null}

          <DockButton
            label={gt({ context: "device home button" })`Home`}
            disabled={inputDisabled}
            onClick={() => handle?.pressButton("home")}
          >
            <HomeIcon className="size-4" />
          </DockButton>

          {props.platform === "android" ? (
            <>
              <DockButton
                label={gt({ context: "device back button" })`Back`}
                disabled={inputDisabled}
                onClick={() => handle?.pressButton("back")}
              >
                <ChevronLeftIcon className="size-4" />
              </DockButton>
              <DockButton
                label={gt({ context: "Android recent apps button" })`Recents`}
                disabled={inputDisabled}
                onClick={() => handle?.pressButton("recents")}
              >
                <SquareIcon className="size-3.5" />
              </DockButton>
              {runsHostCommands ? (
                <Menu>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <MenuTrigger
                          render={
                            <Button
                              size="icon-sm-pill"
                              variant="ghost"
                              aria-label={gt`Rotate device`}
                              disabled={controls.disabled}
                            />
                          }
                        />
                      }
                    >
                      <RotateCcwIcon className="size-4" />
                    </TooltipTrigger>
                    <TooltipPopup side="top">{gt`Rotate device`}</TooltipPopup>
                  </Tooltip>
                  <MenuPopup side="top">
                    <MenuItem
                      onClick={() =>
                        void controls.act({ type: "setOrientation", value: "portrait" })
                      }
                    >
                      <T>Portrait</T>
                    </MenuItem>
                    <MenuItem
                      onClick={() =>
                        void controls.act({ type: "setOrientation", value: "landscape_left" })
                      }
                    >
                      <T>Landscape</T>
                    </MenuItem>
                  </MenuPopup>
                </Menu>
              ) : null}
            </>
          ) : props.hostKind === "simlock" ? null : (
            <DockButton
              label={gt`Rotate device`}
              disabled={inputDisabled || Boolean(view.keyboard?.attached)}
              onClick={() => handle?.rotate()}
            >
              <RotateCcwIcon className="size-4" />
            </DockButton>
          )}

          {runsHostCommands ? (
            <DockButton
              label={
                nextAppearance === "light"
                  ? gt`Switch device to light mode`
                  : gt`Switch device to dark mode`
              }
              disabled={controls.disabled || !settings?.appearance}
              onClick={() => void controls.act({ type: "setAppearance", value: nextAppearance })}
            >
              {settings?.appearance === "dark" ? (
                <SunIcon className="size-4" />
              ) : (
                <MoonIcon className="size-4" />
              )}
            </DockButton>
          ) : null}

          {props.hostKind === "simlock" ? null : (
            <DockButton
              label={props.screenshotPending ? gt`Capturing screenshot` : gt`Save screenshot`}
              disabled={!view.streaming || props.screenshotPending}
              onClick={props.onScreenshot}
            >
              <CameraIcon className="size-4" />
            </DockButton>
          )}

          <div aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border/80" />

          <DockButton
            label={view.phone ? gt`Switch to flat view` : gt`Switch to 3D view`}
            description={!view.phone ? (view.phoneUnavailableReason ?? undefined) : undefined}
            pressed={view.phone}
            disabled={!view.streaming || (!view.phone && Boolean(view.phoneUnavailableReason))}
            onClick={() => {
              if (view.phone) view.showFlat();
              else view.showPhone();
            }}
          >
            {view.phone ? <SmartphoneIcon className="size-4" /> : <BoxIcon className="size-4" />}
          </DockButton>

          {view.keyboard ? (
            <DockButton
              label={view.keyboard.attached ? gt`Detach Magic Keyboard` : gt`Attach Magic Keyboard`}
              pressed={view.keyboard.attached}
              onClick={view.keyboard.toggle}
            >
              <KeyboardIcon className="size-4" />
            </DockButton>
          ) : null}

          {view.phone ? (
            <DockButton label={gt`Restore 3D view`} onClick={view.resetView}>
              <MaximizeIcon className="size-4" />
            </DockButton>
          ) : null}

          <DockButton label={gt`Float device over chat`} onClick={props.onFloat}>
            <PictureInPicture2Icon className="size-4" />
          </DockButton>

          <DockButton
            label={
              props.hostKind === "simlock" ? gt`Return device to the pool` : gt`Power off device`
            }
            destructive
            onClick={props.onPowerOff}
          >
            <PowerIcon className="size-4" />
          </DockButton>
        </div>
      </aside>
    </TooltipProvider>
  );
}

function DockButton(props: {
  readonly label: string;
  readonly description?: string | undefined;
  readonly disabled?: boolean;
  readonly pressed?: boolean;
  readonly destructive?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  const button = (
    <Button
      size="icon-sm-pill"
      variant={props.destructive ? "ghost-destructive" : props.pressed ? "secondary" : "ghost"}
      aria-label={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </Button>
  );

  return (
    <Tooltip>
      {props.disabled ? (
        <TooltipTrigger render={<span className="inline-flex" />}>{button}</TooltipTrigger>
      ) : (
        <TooltipTrigger render={button} />
      )}
      <TooltipPopup side="top" className={props.description ? "max-w-56" : undefined}>
        <p>{props.label}</p>
        {props.description ? (
          <p className="mt-0.5 text-muted-foreground">{props.description}</p>
        ) : null}
      </TooltipPopup>
    </Tooltip>
  );
}
