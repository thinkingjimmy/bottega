/**
 * [INPUT]: Optional usage-access toggle state from WelcomePage's useProjectHistoryFind, Switch primitive, Lucide icons, gt-react.
 * [OUTPUT]: OnboardingProjectsAsk — Scheme A Bring your projects body with airy read list and an optional Settings-style Switch card for agent usage limits.
 * [POS]: apps/web/src/bottega/onboarding's body for WelcomePage's projects-ask step.
 * [PROTOCOL]: Update this header when making changes.
 */
import { FolderIcon, GaugeIcon, GitBranchIcon, MessageSquareIcon } from "lucide-react";
import { useGT } from "gt-react";

import { Switch } from "../../components/ui/switch";

export interface OnboardingUsageToggle {
  readonly usageCheckboxId: string;
  readonly includeUsage: boolean;
  readonly setIncludeUsage: (include: boolean) => void;
}

export function OnboardingProjectsAsk({
  usage,
  disabled,
}: {
  readonly usage: OnboardingUsageToggle | null;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const reads = [
    {
      icon: FolderIcon,
      title: gt`Folders you worked in`,
      detail: gt`Each becomes a project in the sidebar.`,
    },
    {
      icon: GitBranchIcon,
      title: gt`Their git remotes`,
      detail: gt`So checkouts of one repository stay together.`,
    },
    {
      icon: MessageSquareIcon,
      title: gt`Past conversations`,
      detail: gt`They come along as threads you can continue.`,
    },
  ];

  return (
    <div className="px-2.5">
      <ul>
        {reads.map(({ icon: Icon, title, detail }) => (
          <li key={title} className="flex items-start gap-3 py-2">
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span>
              <span className="block text-sm font-medium text-foreground">{title}</span>
              <span className="block text-xs text-muted-foreground">{detail}</span>
            </span>
          </li>
        ))}
      </ul>
      {usage ? (
        <label
          htmlFor={usage.usageCheckboxId}
          className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 bg-muted/35 px-3.5 py-3 transition-colors hover:border-foreground/20"
        >
          <span
            aria-hidden
            className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background text-muted-foreground"
          >
            <GaugeIcon className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-2xs font-medium text-muted-foreground">{gt`Optional`}</span>
            <span className="block text-sm font-medium text-foreground">
              {gt`Show agent usage limits`}
            </span>
            <span className="mt-0.5 block text-xs leading-normal text-muted-foreground">
              {gt`Reads each agent's sign-in to check remaining limits.`}
            </span>
          </span>
          <span className="mt-1 shrink-0">
            <Switch
              id={usage.usageCheckboxId}
              size="sm"
              checked={usage.includeUsage}
              disabled={disabled}
              onCheckedChange={(checked) => usage.setIncludeUsage(Boolean(checked))}
            />
          </span>
        </label>
      ) : null}
    </div>
  );
}
