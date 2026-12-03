/**
 * [INPUT]: A developer App entry, the current router history entry, and the shared settings routes.
 * [OUTPUT]: A localized settings shortcut that records the App's return location.
 * [POS]: Settings shortcut in the Pull Requests and Issues title bars.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { SettingsIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import type { DevEntry } from "../directorySettings";
import { developerAppSettingsPaths } from "./paths";

declare module "@tanstack/react-router" {
  interface HistoryState {
    developerAppSettingsOrigin?: { entry: DevEntry; historyIndex: number };
  }
}

export function DeveloperAppSettingsLink({ entry }: { entry: DevEntry }) {
  const gt = useGT();
  const label = entry === "issues" ? gt("Issue settings") : gt("Pull request settings");

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={label}
            render={
              <Link
                to={developerAppSettingsPaths[entry]}
                state={(state) => ({
                  developerAppSettingsOrigin: { entry, historyIndex: state.__TSR_index },
                })}
              />
            }
          >
            <SettingsIcon aria-hidden className="size-4" />
          </Button>
        }
      />
      <TooltipPopup side="bottom">{label}</TooltipPopup>
    </Tooltip>
  );
}
