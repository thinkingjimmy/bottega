import { PermissionChecklist, PermissionContinueButton } from "../permissions/PermissionChecklist";
import { usePermissionStatus } from "../permissions/usePermissionStatus";
import { browserImportFailureMessage } from "@t3tools/client-runtime/contract-labels";
import type {
  BROWSER_IMPORT_FAILURE_COPY,
  BrowserImportSource,
} from "@t3tools/contracts/browserImport";
// bottega: Keep the profile picker separate from the import and permission steps.
import { BrowserImportSetup } from "~/bottega/settings/BrowserImportSetup";
import { HardDriveIcon } from "lucide-react";
import { useRef, useState } from "react";
import { T, useGT, useMessages, Var, plural, part } from "gt-react";
import { useFormattingLocale } from "~/i18n/I18nProvider";

import { randomUUID } from "~/lib/utils";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogAction,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Spinner } from "../ui/spinner";
import {
  initialWizardStep,
  initialTargetSelection,
  canCloseWizard,
  isRetryableReason,
  formatSkippedDomains,
  fullDiskAccessRecheckStep,
  outcomeToStep,
  refreshedSourceProfileDirectory,
  refreshedSourceStep,
  resolveWizardTarget,
  type ImportOutcome,
  type WizardTarget,
  type WizardTargetProfile,
  type WizardTargetSelection,
  type WizardStep,
} from "./browserImportWizard.logic";

export type { WizardTarget } from "./browserImportWizard.logic";

interface BrowserImportWizardProps {
  readonly source: BrowserImportSource;
  readonly destinationEnvironmentName: string;
  readonly targetProfiles: ReadonlyArray<WizardTargetProfile>;
  readonly canCreateProfile: boolean;
  readonly onImport: (input: {
    readonly sourceProfileDirectory: string;
    readonly target: WizardTarget;
  }) => Promise<ImportOutcome>;
  readonly onRefreshSource: () => Promise<BrowserImportSource | undefined>;
  readonly onOpenFullDiskAccessSettings: () => void | Promise<void>;
  readonly onCheckFullDiskAccess?: (() => Promise<boolean>) | undefined;
  readonly onClose: () => void;
}

export function BrowserImportWizard({
  source: initialSource,
  destinationEnvironmentName,
  targetProfiles,
  canCreateProfile,
  onImport,
  onRefreshSource,
  onOpenFullDiskAccessSettings,
  onCheckFullDiskAccess,
  onClose,
}: BrowserImportWizardProps) {
  const gt = useGT();
  const [source, setSource] = useState(initialSource);
  const [step, setStep] = useState<WizardStep>(() => initialWizardStep(initialSource));
  const [sourceProfileDirectory, setSourceProfileDirectory] = useState(
    () => initialSource.profiles[0]?.directory ?? "",
  );
  const [target, setTarget] = useState<WizardTargetSelection>(() =>
    initialTargetSelection(canCreateProfile, targetProfiles),
  );
  const [targetError, setTargetError] = useState<string>();
  // bottega: Use the same stable ID for the new profile option and the import.
  const [newProfileId] = useState(() => `profile-${randomUUID()}`);
  // Guard synchronously so a second click's refusal cannot leave the importing step during the first write.
  const importInFlight = useRef(false);

  const runImport = () => {
    if (importInFlight.current) return;
    // bottega: Resolve the selection against the profiles still available.
    const chosen = resolveWizardTarget(target, newProfileId, targetProfiles);
    if (chosen === undefined) {
      setTargetError(
        gt`That profile is no longer available. Choose where to import these cookies.`,
      );
      setStep({ step: "configure" });
      return;
    }
    setTargetError(undefined);
    importInFlight.current = true;
    setStep({ step: "importing" });
    void onImport({ sourceProfileDirectory, target: chosen })
      .then((outcome) => setStep(outcomeToStep(outcome)))
      .catch(() => setStep({ step: "blocked", reason: "readFailed" }))
      .finally(() => {
        importInFlight.current = false;
      });
  };

  const recheckSource = (
    check: "browser" | "fullDiskAccess",
    nextStep: (refreshed: BrowserImportSource | undefined) => WizardStep,
  ) => {
    setStep({ step: "checking", check });
    void onRefreshSource()
      .then((refreshed) => {
        if (refreshed) {
          setSource(refreshed);
          setSourceProfileDirectory((current) =>
            refreshedSourceProfileDirectory(current, refreshed),
          );
        }
        setStep(nextStep(refreshed));
      })
      .catch(() => setStep({ step: "blocked", reason: "readFailed" }));
  };
  const recheckAfterQuit = () => recheckSource("browser", refreshedSourceStep);
  const recheckFullDiskAccess = () => recheckSource("fullDiskAccess", fullDiskAccessRecheckStep);

  return (
    <Dialog open onOpenChange={(open) => (open || !canCloseWizard(step) ? undefined : onClose())}>
      {/* bottega: Only the single-column picker needs a narrower dialog. */}
      <DialogPopup
        className={
          step.step === "configure"
            ? "sm:max-w-[28.5rem] sm:[&>button]:end-4 sm:[&>button]:top-5"
            : undefined
        }
        showCloseButton={canCloseWizard(step)}
      >
        {step.step === "quit" ? (
          <QuitStep source={source} onCancel={onClose} onRechecked={recheckAfterQuit} />
        ) : step.step === "fullDiskAccess" ? (
          <FullDiskAccessStep
            source={source}
            onCancel={onClose}
            onOpenSettings={onOpenFullDiskAccessSettings}
            onCheck={
              onCheckFullDiskAccess ??
              (async () => {
                const refreshed = await onRefreshSource();
                return refreshed !== undefined && refreshed.unavailable === undefined;
              })
            }
            onGranted={step.resume === "import" ? runImport : recheckFullDiskAccess}
            stillRequired={step.checked === true}
          />
        ) : step.step === "importing" ? (
          <ImportingStep />
        ) : step.step === "checking" ? (
          <CheckingStep sourceName={source.name} check={step.check} />
        ) : step.step === "done" ? (
          <DoneStep
            {...step}
            destinationEnvironmentName={destinationEnvironmentName}
            onClose={onClose}
          />
        ) : step.step === "blocked" ? (
          <BlockedStep
            source={source}
            reason={step.reason}
            message={step.message}
            onClose={onClose}
            onRetry={
              step.message === undefined && isRetryableReason(step.reason) ? runImport : undefined
            }
          />
        ) : (
          // bottega: Use the same setup step for every source browser.
          <BrowserImportSetup
            source={source}
            newProfileId={newProfileId}
            destinationEnvironmentName={destinationEnvironmentName}
            targetProfiles={targetProfiles}
            canCreateProfile={canCreateProfile}
            sourceProfileDirectory={sourceProfileDirectory}
            onSourceProfileChange={setSourceProfileDirectory}
            target={target}
            onTargetChange={(selection) => {
              setTarget(selection);
              setTargetError(undefined);
            }}
            targetError={targetError}
            onCancel={onClose}
            onImport={runImport}
          />
        )}
      </DialogPopup>
    </Dialog>
  );
}

function QuitStep({
  source,
  onCancel,
  onRechecked,
}: {
  readonly source: BrowserImportSource;
  readonly onCancel: () => void;
  readonly onRechecked: () => void;
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>
            Quit <Var>{source.name}</Var> to import
          </T>
        </DialogTitle>
        <DialogDescription>
          <T>
            <Var>{source.name}</Var> is open, so its cookies can&rsquo;t be read yet. Quit it, then
            continue.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          <T>Cancel</T>
        </Button>
        <DialogAction onClick={onRechecked}>
          <T>I&rsquo;ve quit it</T>
        </DialogAction>
      </DialogFooter>
    </>
  );
}

function FullDiskAccessStep({
  source,
  onCancel,
  onOpenSettings,
  onGranted,
  stillRequired,
  onCheck,
}: {
  readonly source: BrowserImportSource;
  readonly onCancel: () => void;
  readonly onOpenSettings: () => void | Promise<void>;
  readonly onCheck: () => Promise<boolean>;
  readonly onGranted: () => void;
  readonly stillRequired: boolean;
}) {
  const gt = useGT();
  const [opening, setOpening] = useState(false);
  const [openingError, setOpeningError] = useState<string | null>(null);
  const permission = usePermissionStatus(async () => ({ fullDiskAccess: await onCheck() }), {
    fullDiskAccess: false,
  });
  const allow = () => {
    if (opening) return;
    setOpening(true);
    setOpeningError(null);
    void Promise.resolve()
      .then(onOpenSettings)
      .catch(() => setOpeningError(gt`Could not open System Settings. Try Allow again.`))
      .finally(() => setOpening(false));
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>
            Let Bottega read <Var>{source.name}</Var>&rsquo;s cookies
          </T>
        </DialogTitle>
        <DialogDescription>
          <T>
            To import cookies from <Var>{source.name}</Var>, Bottega needs Full Disk Access. Turn it
            on in System Settings, then come back to finish the import. You can revoke it again once
            the import is done.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <PermissionChecklist
          busy={opening}
          permissions={[
            {
              id: "fullDiskAccess",
              icon: (
                <HardDriveIcon
                  className="size-8 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              ),
              title: gt`Full Disk Access`,
              description: gt`Read ${{ browser: source.name }}'s cookies for this import.`,
              granted: permission.status.fullDiskAccess,
              onAllow: () => void allow(),
            },
          ]}
        />
        {openingError || permission.error ? (
          <p role="status" className="mt-3 text-xs text-muted-foreground">
            {openingError ?? permission.error}
          </p>
        ) : null}
        {!permission.isReady(["fullDiskAccess"]) ? (
          <p className="mt-3 text-xs text-muted-foreground">
            {stillRequired
              ? gt`Access is still required. Quit and reopen Bottega if you just allowed it, then retry the import.`
              : gt`If access doesn't update after you allow it, quit and reopen Bottega, then retry the import.`}
          </p>
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          <T>Cancel</T>
        </Button>
        <PermissionContinueButton
          ready={permission.isReady(["fullDiskAccess"])}
          busy={opening}
          onClick={onGranted}
        >
          <T>Continue</T>
        </PermissionContinueButton>
      </DialogFooter>
    </>
  );
}

function ImportingStep() {
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Importing cookies</T>
        </DialogTitle>
        <DialogDescription>
          <T>This may take a moment.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex items-center gap-3 py-2">
          <Spinner size="md" tone="muted" />
          <span className="text-sm text-muted-foreground">
            <T>Importing…</T>
          </span>
        </div>
      </DialogPanel>
    </>
  );
}

function CheckingStep({
  sourceName,
  check,
}: {
  readonly sourceName: string;
  readonly check: "browser" | "fullDiskAccess";
}) {
  const gt = useGT();
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>
            Checking <Var>{sourceName}</Var>
          </T>
        </DialogTitle>
        <DialogDescription>
          {check === "fullDiskAccess"
            ? gt`Checking Full Disk Access.`
            : gt`Checking whether the browser has closed.`}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex items-center gap-3 py-2">
          <Spinner size="md" tone="muted" />
          <span className="text-sm text-muted-foreground">
            {check === "fullDiskAccess" ? gt`Checking access…` : gt`Checking…`}
          </span>
        </div>
      </DialogPanel>
    </>
  );
}

function DoneStep({
  imported,
  skipped,
  skippedDomains,
  targetName,
  destinationEnvironmentName,
  onClose,
}: {
  readonly imported: number;
  readonly skipped: number;
  readonly skippedDomains: ReadonlyArray<string>;
  readonly targetName: string;
  readonly destinationEnvironmentName: string;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const formatCount = new Intl.NumberFormat(useFormattingLocale()).format;
  const environment = destinationEnvironmentName;
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {imported > 0
            ? gt`${plural(
                { count: imported },
                {
                  one: part`Imported ${{ formatted: formatCount(imported) }} cookie`,
                  other: part`Imported ${{ formatted: formatCount(imported) }} cookies`,
                },
              )}`
            : skipped > 0
              ? gt`${plural(
                  { count: skipped },
                  {
                    one: part`Skipped ${{ formatted: formatCount(skipped) }} cookie`,
                    other: part`Skipped ${{ formatted: formatCount(skipped) }} cookies`,
                  },
                )}`
              : gt`No cookies found`}
        </DialogTitle>
        <DialogDescription>
          {imported > 0
            ? skipped > 0
              ? gt`${plural(
                  { count: skipped },
                  {
                    one: part`Added to ${{ target: targetName }} for ${{ environment }}. ${{ formatted: formatCount(skipped) }} cookie skipped.`,
                    other: part`Added to ${{ target: targetName }} for ${{ environment }}. ${{ formatted: formatCount(skipped) }} cookies skipped.`,
                  },
                )}`
              : gt`Added to ${{ target: targetName }} for ${{ environment }}.`
            : skipped > 0
              ? gt`No cookies were imported for ${{ environment }}.`
              : gt`There were no cookies to import for ${{ environment }}.`}
        </DialogDescription>
      </DialogHeader>
      {skippedDomains.length > 0 ? (
        <DialogPanel>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {gt({ context: "heading, cookie domains that were skipped" })`Skipped`}
          </p>
          <p className="mt-1 text-sm text-foreground">{formatSkippedDomains(skippedDomains, m)}</p>
        </DialogPanel>
      ) : null}
      <DialogFooter>
        <DialogClose render={<Button />} onClick={onClose}>
          <T>Done</T>
        </DialogClose>
      </DialogFooter>
    </>
  );
}

function BlockedStep({
  source,
  reason,
  message,
  onClose,
  onRetry,
}: {
  readonly source: BrowserImportSource;
  readonly reason: keyof typeof BROWSER_IMPORT_FAILURE_COPY;
  readonly message: string | undefined;
  readonly onClose: () => void;
  readonly onRetry: (() => void) | undefined;
}) {
  const messages = useMessages();
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>
            Couldn&rsquo;t import from <Var>{source.name}</Var>
          </T>
        </DialogTitle>
        <DialogDescription>
          {message ?? browserImportFailureMessage(reason, messages)}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          <T>Close</T>
        </Button>
        {onRetry ? (
          <DialogAction onClick={onRetry}>
            <T>Try again</T>
          </DialogAction>
        ) : null}
      </DialogFooter>
    </>
  );
}
