/**
 * [INPUT]: Browser profile metadata, the destination device and the import wizard's selection.
 * [OUTPUT]: A source radio list, destination selector and localized import action.
 * [POS]: The configuration step in Settings > Browser.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { BrowserImportSource } from "@t3tools/contracts/browserImport";
import { part, plural, T, useGT } from "gt-react";
import { AppWindowIcon, CheckIcon, ChevronsUpDownIcon, LaptopIcon, PlusIcon } from "lucide-react";
import { useId } from "react";

import { T3AppIcon } from "~/components/T3AppIcon";
import { BrowserMockup } from "~/components/preview/BrowserMockup";
import type {
  WizardTargetProfile,
  WizardTargetSelection,
} from "~/components/settings/browserImportWizard.logic";
import { Button } from "~/components/ui/button";
import { DialogFooter, DialogHeader, DialogPanel, DialogTitle } from "~/components/ui/dialog";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { cn } from "~/lib/utils";

import { nextBrowserProfileName } from "./browserProfileName.logic";
import chromeLogo from "./chrome.svg";

interface BrowserImportSetupProps {
  readonly source: BrowserImportSource;
  readonly newProfileId: string;
  readonly destinationEnvironmentName: string;
  readonly targetProfiles: ReadonlyArray<WizardTargetProfile>;
  readonly canCreateProfile: boolean;
  readonly sourceProfileDirectory: string;
  readonly onSourceProfileChange: (directory: string) => void;
  readonly target: WizardTargetSelection;
  readonly targetError: string | undefined;
  readonly onTargetChange: (target: WizardTargetSelection) => void;
  readonly onCancel: () => void;
  readonly onImport: () => void;
}

const avatarColors = [
  "bg-info/12 text-info-foreground",
  "bg-warning/15 text-warning-foreground",
  "bg-success/15 text-success-foreground",
];

function TargetLabel({ name, hint }: { name: string; hint: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-left whitespace-normal">
      <span className="wrap-anywhere text-sm font-medium">{name}</span>
      <span className="wrap-anywhere text-xs text-muted-foreground">{hint}</span>
    </span>
  );
}

export function BrowserImportSetup({
  source,
  newProfileId,
  destinationEnvironmentName,
  targetProfiles,
  canCreateProfile,
  sourceProfileDirectory,
  onSourceProfileChange,
  target,
  targetError,
  onTargetChange,
  onCancel,
  onImport,
}: BrowserImportSetupProps) {
  const gt = useGT();
  const formatCount = new Intl.NumberFormat(useFormattingLocale()).format;
  const countId = useId();
  const deviceId = useId();
  const feedbackId = useId();
  const selection = source.profiles.find((profile) => profile.directory === sourceProfileDirectory);
  const count = selection?.cookieCount;
  const hasCounts = source.profiles.some((profile) => profile.cookieCount !== undefined);
  const newName = nextBrowserProfileName(source.name, targetProfiles);
  const selectedTarget =
    target.kind === "existing"
      ? targetProfiles.find((profile) => profile.id === target.profileId)
      : undefined;
  const missing = target.kind === "existing" && !selectedTarget;
  const atLimit = target.kind === "new" && !canCreateProfile;
  const targetId = missing || atLimit ? null : (selectedTarget?.id ?? newProfileId);
  const feedback =
    targetError ??
    (missing
      ? gt`That profile is no longer available. Choose where to import these cookies.`
      : atLimit
        ? gt`You've reached the profile limit. Choose an existing profile to import into.`
        : undefined);
  const sourceLabel = gt`Choose a profile`;
  const targetLabel = gt`Import into Bottega`;
  const existingLabel = gt`Existing profile`;
  const action =
    count === undefined
      ? gt({ context: "verb" })`Import`
      : gt`${plural(
          { count },
          {
            one: part`Import ${{ formatted: formatCount(count) }} cookie`,
            other: part`Import ${{ formatted: formatCount(count) }} cookies`,
          },
        )}`;

  return (
    <>
      <DialogHeader className="me-9 mb-1.5">
        <DialogTitle>
          <span className="flex items-center gap-2.5">
            {source.id === "chrome" ? (
              <img
                src={chromeLogo}
                alt=""
                className="size-7 shrink-0 rounded-lg bg-white p-0.5 shadow-sm ring-1 ring-black/5"
              />
            ) : (
              <BrowserMockup className="size-7 shrink-0" />
            )}
            {gt`Import cookies from ${{ browser: source.name }}`}
          </span>
        </DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2 text-sm font-medium">
            <span>{sourceLabel}</span>
            {hasCounts && (
              <span id={countId} className="pe-10 text-xs font-normal text-muted-foreground">
                {gt({ context: "browser profile cookie count column" })`Cookies`}
              </span>
            )}
          </div>
          <RadioGroup
            aria-label={sourceLabel}
            value={sourceProfileDirectory}
            onValueChange={onSourceProfileChange}
            className="flex max-h-56 flex-col gap-0.5 overflow-y-auto rounded-xl border p-1"
          >
            {source.profiles.map((profile, index) => (
              <Radio.Root
                key={profile.directory}
                value={profile.directory}
                aria-describedby={hasCounts ? countId : undefined}
                className="group flex min-h-11 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm font-medium outline-none transition-colors hover:bg-foreground/3 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset data-checked:bg-foreground/5 data-checked:font-semibold"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold",
                    avatarColors[index % avatarColors.length],
                  )}
                >
                  {Array.from(profile.name)[0]?.toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 wrap-anywhere">{profile.name}</span>
                {hasCounts && (
                  <span className="shrink-0 text-sm font-normal text-muted-foreground tabular-nums group-data-checked:text-foreground/85">
                    {profile.cookieCount === undefined ? "–" : formatCount(profile.cookieCount)}
                  </span>
                )}
                <span className="size-4 shrink-0" aria-hidden="true">
                  <Radio.Indicator>
                    <CheckIcon className="size-4" />
                  </Radio.Indicator>
                </span>
              </Radio.Root>
            ))}
          </RadioGroup>
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm font-medium">
            <span>{targetLabel}</span>
            <span
              id={deviceId}
              className="flex min-w-0 items-center gap-1.5 text-xs font-normal text-muted-foreground"
            >
              <LaptopIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="wrap-anywhere">{destinationEnvironmentName}</span>
            </span>
          </div>
          <Select
            value={targetId}
            onValueChange={(id, details) => {
              // Base UI can restore the initial value when a profile disappears. Require a user choice.
              if (id === null || details.reason !== "item-press") return;
              onTargetChange(
                id === newProfileId ? { kind: "new" } : { kind: "existing", profileId: id },
              );
            }}
          >
            <SelectTrigger
              aria-label={targetLabel}
              aria-describedby={feedback ? `${deviceId} ${feedbackId}` : deviceId}
              aria-invalid={targetId === null}
              className="min-h-12 min-w-0 sm:min-h-12"
              icon={<ChevronsUpDownIcon className="size-4 text-muted-foreground" />}
            >
              <T3AppIcon className="mx-0.5 size-6 shrink-0" />
              <SelectValue className="my-1.5">
                {targetId === null ? (
                  sourceLabel
                ) : (
                  <TargetLabel
                    name={selectedTarget?.name ?? newName}
                    hint={
                      selectedTarget
                        ? existingLabel
                        : gt({ context: "new browser profile status" })`New profile`
                    }
                  />
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false} className="w-(--anchor-width)">
              {targetProfiles.map((profile) => (
                <SelectItem key={profile.id} value={profile.id} className="min-h-10 sm:min-h-10">
                  <span className="flex items-center gap-2.5">
                    <AppWindowIcon aria-hidden="true" className="size-4.5" />
                    <TargetLabel name={profile.name} hint={existingLabel} />
                    {selectedTarget?.id === profile.id && <CheckIcon aria-hidden="true" />}
                  </span>
                </SelectItem>
              ))}
              {canCreateProfile && (
                <SelectItem value={newProfileId} className="min-h-10 sm:min-h-10">
                  <span className="flex items-center gap-2.5">
                    <PlusIcon aria-hidden="true" className="size-4.5" />
                    <TargetLabel name={gt`Create profile`} hint={gt`Named ${{ name: newName }}`} />
                    {target.kind === "new" && <CheckIcon aria-hidden="true" />}
                  </span>
                </SelectItem>
              )}
            </SelectPopup>
          </Select>
          {feedback && (
            <p id={feedbackId} role="alert" className="text-sm text-destructive">
              {feedback}
            </p>
          )}
        </div>
      </DialogPanel>
      <DialogFooter className="mt-1 flex-row flex-wrap justify-end">
        <Button variant="ghost" size="lg" onClick={onCancel}>
          <T>Cancel</T>
        </Button>
        <Button
          size="lg"
          className="h-auto min-h-10 min-w-42.5 max-w-full whitespace-normal sm:h-auto sm:min-h-9"
          disabled={!selection || targetId === null}
          onClick={onImport}
        >
          <span className="tabular-nums">{action}</span>
        </Button>
      </DialogFooter>
    </>
  );
}
