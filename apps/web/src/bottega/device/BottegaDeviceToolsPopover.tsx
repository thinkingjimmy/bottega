/**
 * [INPUT]: Focused device summary, useDeviceControls result, hub access, axOverlay state, flat-frame preference, and trigger ref.
 * [OUTPUT]: BottegaDeviceToolsPopover — pure-floating 3-tab (Display / App / Debug) card directly under the Tools button.
 * [POS]: Replaces the full-height right sidebar inspector in BottegaDeviceWorkspace with zero layout shift.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DeviceHubAccess } from "@t3tools/client-runtime/state/deviceHubAccess";
import type { DevicePermission, DeviceSummary, DeviceTextSize } from "@t3tools/contracts/device";
import { useAtomValue } from "@effect/atom-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { deviceEventLogAtom } from "~/components/device/deviceHubAtoms";
import type { DeviceControls } from "~/components/device/useDeviceControls";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { isElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";

type ToolsTab = "display" | "app" | "debug";

const TEXT_SIZES: ReadonlyArray<{ readonly value: DeviceTextSize; readonly label: string }> = [
  { value: "small", label: msg("Small") },
  { value: "default", label: msg("Default") },
  { value: "large", label: msg("Large") },
  { value: "extra-large", label: msg("Extra large") },
];

const COLOR_FILTERS = [
  { value: "none", label: msg("None") },
  { value: "grayscale", label: msg("Grayscale") },
  { value: "red-green", label: msg("Red / green (protanopia)") },
  { value: "green-red", label: msg("Green / red (deuteranopia)") },
  { value: "blue-yellow", label: msg("Blue / yellow (tritanopia)") },
] as const;

const ORIENTATIONS = [
  { value: "portrait", label: msg("Portrait") },
  { value: "landscape_left", label: msg("Landscape left") },
  { value: "portrait_upside_down", label: msg("Upside down") },
  { value: "landscape_right", label: msg("Landscape right") },
] as const;

const IOS_PERMISSIONS: ReadonlyArray<{ readonly value: DevicePermission; readonly label: string }> =
  [
    { value: "camera", label: msg("Camera") },
    { value: "microphone", label: msg("Microphone") },
    { value: "photos", label: msg("Photos") },
    { value: "contacts", label: msg("Contacts") },
    { value: "calendar", label: msg("Calendar") },
    { value: "reminders", label: msg("Reminders") },
    { value: "location", label: msg("Location") },
    { value: "notifications", label: msg("Notifications") },
    { value: "motion", label: msg("Motion") },
    { value: "media-library", label: msg("Media library") },
    { value: "faceid", label: msg("Face ID") },
  ];

const ANDROID_PERMISSIONS: ReadonlyArray<{
  readonly value: DevicePermission;
  readonly label: string;
}> = [
  { value: "camera", label: msg("Camera") },
  { value: "microphone", label: msg("Microphone") },
  { value: "photos", label: msg("Photos") },
  { value: "contacts", label: msg("Contacts") },
  { value: "calendar", label: msg("Calendar") },
  { value: "location", label: msg("Location") },
  { value: "notifications", label: msg("Notifications") },
  { value: "motion", label: msg("Physical activity") },
];

const LOCATION_PRESETS = [
  { label: msg({ context: "city name" })`San Francisco`, latitude: 37.7749, longitude: -122.4194 },
  { label: msg({ context: "city name" })`New York`, latitude: 40.7128, longitude: -74.006 },
  { label: msg({ context: "city name" })`London`, latitude: 51.5074, longitude: -0.1278 },
  { label: msg({ context: "city name" })`Stockholm`, latitude: 59.3293, longitude: 18.0686 },
  { label: msg({ context: "city name" })`Tokyo`, latitude: 35.6762, longitude: 139.6503 },
] as const;

export function BottegaDeviceToolsPopover(props: {
  readonly device: DeviceSummary;
  readonly showDeviceHeader?: boolean;
  readonly runsHostCommands: boolean;
  readonly controls: DeviceControls;
  readonly hostDiagnostics: string | undefined;
  readonly access: DeviceHubAccess | null;
  readonly axOverlay: boolean;
  readonly onAxOverlayChange: (enabled: boolean) => void;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly onClose: () => void;
}) {
  const { device, controls, onClose, triggerRef } = props;
  const { detail, pending, error, foregroundApp, disabled, act } = controls;
  const settings = detail?.settings;
  const isIos = device.platform === "ios";
  const gt = useGT();
  const ownerWindow = useOwnerWindow();
  const [tab, setTab] = useState<ToolsTab>("display");
  const cardRef = useRef<HTMLDivElement | null>(null);
  const flatFrame = useClientSettings((clientSettings) => clientSettings.deviceFlatFrame);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dismisses the floating popover on Escape or outside pointer press
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (cardRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      // Ignore clicks inside portaled Select popups opened from this card.
      if (isElementOfAnyWindow(target) && target.closest("[data-slot='select-popup']")) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    ownerWindow.addEventListener("pointerdown", onPointerDown, true);
    ownerWindow.addEventListener("keydown", onKeyDown, true);
    return () => {
      ownerWindow.removeEventListener("pointerdown", onPointerDown, true);
      ownerWindow.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose, ownerWindow, triggerRef]);

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={gt`Device tools`}
      data-testid="device-tools-popover"
      className="absolute top-14 right-4 z-30 flex max-h-[min(36rem,calc(100%-5.5rem))] w-[min(19.5rem,calc(100%-2rem))] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl"
    >
      <div className="flex flex-col gap-2 px-3 pt-2.5 pb-2">
        {props.showDeviceHeader || pending ? (
          <div className="flex items-center justify-between gap-2 px-0.5 text-2xs text-muted-foreground">
            <span className="truncate font-medium text-foreground">{device.name}</span>
            {pending ? <Spinner size="xs" /> : null}
          </div>
        ) : null}

        <div
          role="tablist"
          aria-label={gt`Device tool sections`}
          className="grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5"
        >
          {(
            [
              ["display", gt({ context: "device tools tab" })`Display`],
              ["app", gt({ context: "device tools tab" })`App`],
              ["debug", gt({ context: "device tools tab" })`Debug`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "h-7 cursor-pointer rounded-md text-xs font-medium transition-colors",
                tab === id
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-3">
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-border bg-muted/60 px-2.5 py-2 text-xs text-destructive"
          >
            {error}
          </p>
        ) : null}

        {props.runsHostCommands && detail === null && !error ? (
          <div className="flex items-center gap-2 px-1 py-1.5 text-xs text-muted-foreground">
            <Spinner size="xs" />
            <T>Reading device settings…</T>
          </div>
        ) : null}

        {tab === "display" ? (
          <div className="flex flex-col gap-2.5">
            <CardGroup>
              {props.runsHostCommands ? (
                <>
                  <CardRow label={gt`Appearance`}>
                    <ToggleGroup
                      aria-label={gt`Appearance`}
                      value={settings?.appearance ? [settings.appearance] : []}
                      disabled={disabled}
                      onValueChange={(value) => {
                        const next = value[0];
                        if (next === "light" || next === "dark")
                          void act({ type: "setAppearance", value: next });
                      }}
                    >
                      <Toggle value="light">
                        <T context="appearance mode">Light</T>
                      </Toggle>
                      <Toggle value="dark">
                        <T context="appearance mode">Dark</T>
                      </Toggle>
                    </ToggleGroup>
                  </CardRow>
                  <CardRow label={gt`Text size`}>
                    <ChoiceSelect
                      ariaLabel={gt`Text size`}
                      value={settings?.textSize ?? null}
                      options={TEXT_SIZES}
                      disabled={disabled}
                      onChange={(value) => act({ type: "setTextSize", value })}
                    />
                  </CardRow>
                  {isIos ? (
                    <>
                      <CardRow label="Liquid Glass">
                        <ToggleGroup
                          aria-label="Liquid Glass"
                          value={settings?.liquidGlass ? [settings.liquidGlass] : []}
                          disabled={disabled || settings?.liquidGlass === undefined}
                          onValueChange={(value) => {
                            const next = value[0];
                            if (next === "clear" || next === "tinted") {
                              void act({ type: "setLiquidGlass", value: next });
                            }
                          }}
                        >
                          <Toggle value="clear">
                            <T context="Liquid Glass style">Clear</T>
                          </Toggle>
                          <Toggle value="tinted">
                            <T context="Liquid Glass style">Tinted</T>
                          </Toggle>
                        </ToggleGroup>
                      </CardRow>
                      <CardRow label={gt`Color filter`}>
                        <ChoiceSelect
                          ariaLabel={gt`Color filter`}
                          value={settings?.colorFilter ?? null}
                          options={COLOR_FILTERS}
                          disabled={disabled}
                          onChange={(value) => act({ type: "setColorFilter", value })}
                        />
                      </CardRow>
                    </>
                  ) : (
                    <CardRow label={gt`Orientation`}>
                      <ChoiceSelect
                        ariaLabel={gt`Orientation`}
                        value={null}
                        placeholder={gt`Rotate to…`}
                        options={ORIENTATIONS}
                        disabled={disabled}
                        onChange={(value) => act({ type: "setOrientation", value })}
                      />
                    </CardRow>
                  )}
                </>
              ) : null}

              <CardRow label={gt`Flat view border`}>
                <Switch
                  size="sm"
                  aria-label={gt`Flat view border`}
                  checked={flatFrame}
                  onCheckedChange={(checked) => {
                    void updateClientSettings({ deviceFlatFrame: Boolean(checked) });
                  }}
                />
              </CardRow>
            </CardGroup>

            <CardGroup>
              {props.runsHostCommands ? (
                <>
                  <SwitchRow
                    label={gt`Reduce Motion`}
                    checked={settings?.reduceMotion}
                    disabled={disabled}
                    onChange={(value) => act({ type: "setToggle", setting: "reduceMotion", value })}
                  />
                  {isIos ? (
                    <>
                      <SwitchRow
                        label={gt`Increase Contrast`}
                        checked={settings?.increaseContrast}
                        disabled={disabled}
                        onChange={(value) =>
                          act({ type: "setToggle", setting: "increaseContrast", value })
                        }
                      />
                      <SwitchRow
                        label={gt`Reduce Transparency`}
                        checked={settings?.reduceTransparency}
                        disabled={disabled}
                        onChange={(value) =>
                          act({ type: "setToggle", setting: "reduceTransparency", value })
                        }
                      />
                      <SwitchRow
                        label={gt`Show Borders`}
                        checked={settings?.showBorders}
                        disabled={disabled}
                        onChange={(value) =>
                          act({ type: "setToggle", setting: "showBorders", value })
                        }
                      />
                      <SwitchRow
                        label="VoiceOver"
                        checked={settings?.voiceOver}
                        disabled={disabled}
                        onChange={(value) =>
                          act({ type: "setToggle", setting: "voiceOver", value })
                        }
                      />
                    </>
                  ) : (
                    <SwitchRow
                      label={gt`Network`}
                      checked={settings?.networkEnabled}
                      disabled={disabled}
                      onChange={(value) =>
                        act({ type: "setToggle", setting: "networkEnabled", value })
                      }
                    />
                  )}
                </>
              ) : null}

              <SwitchRow
                label={gt`Overlay element frames`}
                checked={props.axOverlay}
                disabled={props.access === null}
                onChange={(value) => {
                  props.onAxOverlayChange(value);
                  return Promise.resolve();
                }}
              />
            </CardGroup>
          </div>
        ) : null}

        {tab === "app" ? (
          props.runsHostCommands ? (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/35 p-2.5">
                <span className="text-2xs font-medium text-muted-foreground">
                  <T context="the app currently in the foreground">Foreground</T>
                </span>
                <span className="truncate font-mono text-xs text-foreground">
                  {foregroundApp?.id ?? "-"}
                </span>
                {foregroundApp ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={disabled}
                      onClick={() => void act({ type: "terminateApp", appId: foregroundApp.id })}
                    >
                      <T>Terminate</T>
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={disabled}
                      onClick={() => void act({ type: "launchApp", appId: foregroundApp.id })}
                    >
                      <T>Relaunch</T>
                    </Button>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/35 p-2.5">
                <SubmitRow
                  placeholder={gt`https://… or myapp://`}
                  action={gt({ context: "verb, opens a URL" })`Open`}
                  disabled={disabled}
                  onSubmit={(url) => act({ type: "openUrl", url })}
                />
                <SubmitRow
                  placeholder={isIos ? gt`Bundle ID to launch` : gt`Package name to launch`}
                  action={gt({ context: "verb, launches an app" })`Launch`}
                  disabled={disabled}
                  onSubmit={(appId) => act({ type: "launchApp", appId })}
                />
              </div>

              {isIos ? (
                <div className="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-muted/35 p-2.5">
                  <span className="text-2xs font-medium text-muted-foreground">
                    <T>Push notification</T>
                  </span>
                  <SubmitRow
                    placeholder={gt`Alert text`}
                    action={gt({ context: "verb, sends a push notification" })`Send`}
                    disabled={disabled || !foregroundApp}
                    onSubmit={(payload) =>
                      foregroundApp
                        ? act({ type: "sendPush", appId: foregroundApp.id, payload })
                        : Promise.resolve(false)
                    }
                  />
                  {!foregroundApp ? (
                    <p className="text-2xs text-muted-foreground">
                      <T>Open an app first.</T>
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="py-6 text-center text-xs text-muted-foreground">
              <T>App controls are available for local and SSH devices.</T>
            </p>
          )
        ) : null}

        {tab === "debug" ? (
          <div className="flex flex-col gap-2.5">
            {props.runsHostCommands ? (
              <>
                <LocationCard
                  disabled={disabled}
                  canClear={isIos}
                  onSet={(latitude, longitude) => act({ type: "setLocation", latitude, longitude })}
                  onClear={() => act({ type: "clearLocation" })}
                />
                <PermissionsCard
                  permissions={isIos ? IOS_PERMISSIONS : ANDROID_PERMISSIONS}
                  canReset={isIos}
                  defaultAppId={foregroundApp?.id ?? ""}
                  disabled={disabled}
                  onDecide={(appId, permission, decision) =>
                    act({ type: "setPermission", appId, permission, decision })
                  }
                />
              </>
            ) : null}

            {props.hostDiagnostics ? (
              <div className="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-muted/35 p-2.5">
                <span className="text-2xs font-medium text-muted-foreground">
                  <T>Host diagnostics</T>
                </span>
                <p className="whitespace-pre-line font-mono text-2xs leading-relaxed text-muted-foreground">
                  {props.hostDiagnostics}
                </p>
              </div>
            ) : null}

            {isIos && props.access ? <EventLogCard access={props.access} device={device} /> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function CardGroup(props: { readonly children: ReactNode }) {
  return (
    <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/70 bg-muted/35">
      {props.children}
    </div>
  );
}

function CardRow(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 px-2.5 py-1.5">
      <span className="shrink-0 text-xs text-foreground/85">{props.label}</span>
      <div className="flex min-w-0 items-center justify-end">{props.children}</div>
    </div>
  );
}

function SwitchRow(props: {
  readonly label: string;
  readonly checked: boolean | undefined;
  readonly disabled: boolean;
  readonly onChange: (value: boolean) => Promise<unknown>;
}) {
  return (
    <CardRow label={props.label}>
      <Switch
        size="sm"
        aria-label={props.label}
        checked={props.checked ?? false}
        disabled={props.disabled || props.checked === undefined}
        onCheckedChange={(checked) => void props.onChange(checked)}
      />
    </CardRow>
  );
}

function ChoiceSelect<V extends string>(props: {
  readonly ariaLabel: string;
  readonly value: V | null;
  readonly options: ReadonlyArray<{ readonly value: V; readonly label: string }>;
  readonly disabled: boolean;
  readonly placeholder?: string;
  readonly onChange: (value: V) => Promise<unknown>;
}) {
  const gt = useGT();
  const m = useMessages();
  const current = props.options.find((option) => option.value === props.value);
  return (
    <Select
      value={props.value}
      disabled={props.disabled}
      onValueChange={(value) => {
        if (value !== null) void props.onChange(value);
      }}
    >
      <SelectTrigger size="xs" className="w-32" aria-label={props.ariaLabel}>
        <SelectValue>
          {current ? (
            m(current.label)
          ) : (
            <span className="text-muted-foreground">{props.placeholder ?? gt`Choose…`}</span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false}>
        {props.options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {m(option.label)}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

function SubmitRow(props: {
  readonly placeholder: string;
  readonly action: string;
  readonly disabled: boolean;
  readonly onSubmit: (value: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState("");
  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || props.disabled) return;
    void props.onSubmit(trimmed).then((ok) => {
      if (ok) setValue("");
    });
  };
  return (
    <form
      className="flex gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Input
        size="compact"
        value={value}
        placeholder={props.placeholder}
        disabled={props.disabled}
        onChange={(event) => setValue(event.target.value)}
      />
      <Button size="xs" variant="outline" type="submit" disabled={props.disabled || !value.trim()}>
        {props.action}
      </Button>
    </form>
  );
}

function LocationCard(props: {
  readonly disabled: boolean;
  readonly canClear: boolean;
  readonly onSet: (latitude: number, longitude: number) => Promise<unknown>;
  readonly onClear: () => Promise<unknown>;
}) {
  const gt = useGT();
  const m = useMessages();
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const lat = Number(latitude.trim());
  const lng = Number(longitude.trim());
  const valid =
    latitude.trim().length > 0 &&
    longitude.trim().length > 0 &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/35 p-2.5">
      <span className="text-2xs font-medium text-muted-foreground">
        <T>Location</T>
      </span>
      <div className="flex flex-wrap gap-1">
        {LOCATION_PRESETS.map((preset) => (
          <button
            key={preset.latitude}
            type="button"
            disabled={props.disabled}
            onClick={() => {
              setLatitude(String(preset.latitude));
              setLongitude(String(preset.longitude));
              void props.onSet(preset.latitude, preset.longitude);
            }}
            className="cursor-pointer rounded-md border border-border bg-background px-2 py-0.5 text-2xs text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            {m(preset.label)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Input
          size="compact"
          placeholder={gt`Latitude`}
          inputMode="decimal"
          value={latitude}
          disabled={props.disabled}
          onChange={(event) => setLatitude(event.target.value)}
        />
        <Input
          size="compact"
          placeholder={gt`Longitude`}
          inputMode="decimal"
          value={longitude}
          disabled={props.disabled}
          onChange={(event) => setLongitude(event.target.value)}
        />
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          size="xs"
          variant="outline"
          disabled={props.disabled || !valid}
          onClick={() => void props.onSet(lat, lng)}
        >
          <T context="verb, applies the location">Set</T>
        </Button>
        {props.canClear ? (
          <Button
            size="xs"
            variant="ghost"
            disabled={props.disabled}
            onClick={() => {
              setLatitude("");
              setLongitude("");
              void props.onClear();
            }}
          >
            <T context="verb, clears the location">Clear</T>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function PermissionsCard(props: {
  readonly permissions: ReadonlyArray<{ readonly value: DevicePermission; readonly label: string }>;
  readonly canReset: boolean;
  readonly defaultAppId: string;
  readonly disabled: boolean;
  readonly onDecide: (
    appId: string,
    permission: DevicePermission,
    decision: "grant" | "revoke" | "reset",
  ) => Promise<unknown>;
}) {
  const gt = useGT();
  const [appId, setAppId] = useState("");
  const [permission, setPermission] = useState<DevicePermission>("camera");
  const resolvedAppId = appId.trim() || props.defaultAppId;
  const decide = (decision: "grant" | "revoke" | "reset") =>
    void props.onDecide(resolvedAppId, permission, decision);

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/35 p-2.5">
      <span className="text-2xs font-medium text-muted-foreground">
        <T>Permissions</T>
      </span>
      <Input
        size="compact"
        font="mono"
        placeholder={props.defaultAppId || gt`App ID`}
        value={appId}
        disabled={props.disabled}
        onChange={(event) => setAppId(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <ChoiceSelect
          ariaLabel={gt`Permission`}
          value={permission}
          options={props.permissions}
          disabled={props.disabled}
          onChange={(value) => {
            setPermission(value);
            return Promise.resolve();
          }}
        />
        <Button
          size="xs"
          variant="outline"
          disabled={props.disabled || !resolvedAppId}
          onClick={() => decide("grant")}
        >
          <T>Grant</T>
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={props.disabled || !resolvedAppId}
          onClick={() => decide("revoke")}
        >
          <T>Revoke</T>
        </Button>
        {props.canReset ? (
          <Button
            size="xs"
            variant="ghost"
            disabled={props.disabled || !resolvedAppId}
            onClick={() => decide("reset")}
          >
            <T context="verb, resets the permission">Reset</T>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function EventLogCard(props: { readonly access: DeviceHubAccess; readonly device: DeviceSummary }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl border border-border/70 bg-muted/35">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-2.5 py-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground">
          <T>Event log</T>
          <ChevronDownIcon
            className={cn("ml-auto size-3.5 transition-transform", open && "rotate-180")}
          />
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <EventLogEntries access={props.access} device={props.device} />
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}

function EventLogEntries(props: {
  readonly access: DeviceHubAccess;
  readonly device: DeviceSummary;
}) {
  const entries = useAtomValue(
    deviceEventLogAtom({
      access: props.access,
      platform: props.device.platform,
      deviceId: props.device.id,
    }),
  );
  return (
    <ol className="max-h-52 overflow-y-auto border-t border-border/60 px-2.5 py-2 font-mono text-2xs leading-relaxed">
      {entries.length === 0 ? (
        <li className="text-muted-foreground">
          <T>No events yet.</T>
        </li>
      ) : (
        entries.map((entry) => (
          <li key={entry.id} className="flex gap-2">
            <span className="shrink-0 text-muted-foreground">{entry.timestamp.slice(11, 19)}</span>
            <span className="truncate">{entry.summary}</span>
          </li>
        ))
      )}
    </ol>
  );
}
