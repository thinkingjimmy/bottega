/**
 * [INPUT]: A run target or the open state of the right panel.
 * [OUTPUT]: The machine and panel icons in the thread controls.
 * [POS]: Keeps thread-specific drawings out of the shared machine picker.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import type { EnvironmentOption } from "~/components/BranchToolbar.logic";
import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { useEnvironment } from "~/state/environments";
import {
  CloudIcon,
  LaptopIcon,
  MonitorIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  ServerIcon,
} from "~/bottega/icons";

const detectedIcons: Partial<Record<EnvironmentMachineKind, typeof ServerIcon>> = {
  cloud: CloudIcon,
  desktop: MonitorIcon,
  laptop: LaptopIcon,
  server: ServerIcon,
};

export function RunOnMachineIcon({
  environment,
  className,
}: {
  environment: Pick<EnvironmentOption, "environmentId" | "machine"> | null;
  className: string;
}) {
  const config = useEnvironment(environment?.environmentId ?? null)?.serverConfig;
  const kind = environment?.machine ?? "server";
  const Icon = detectedIcons[kind];
  if (!Icon || config?.settings.environmentIcon) {
    return <EnvironmentMachineIcon kind={kind} className={className} />;
  }
  return <Icon className={className} />;
}

export function RightPanelToggleIcon({ open }: { open: boolean }) {
  const Icon = open ? PanelRightCloseIcon : PanelRightOpenIcon;
  return <Icon className="size-4" />;
}
