/**
 * [INPUT]: The settings target id of the provider's runtime fields and the managed-install action.
 * [OUTPUT]: A gear menu that offers a Bottega-managed copy or jumps to the program path field.
 * [POS]: Runtime row control for a provider that was found already installed on the device.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { DownloadIcon, FolderIcon, SettingsIcon } from "lucide-react";

import { Button } from "../../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../../components/ui/menu";

export function InstalledRuntimeMenu({
  runtimeTargetId,
  disabled,
  onUseManaged,
}: {
  readonly runtimeTargetId: string;
  readonly disabled: boolean;
  readonly onUseManaged: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            disabled={disabled}
            aria-label={gt`Program settings`}
          />
        }
      >
        <SettingsIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem onClick={onUseManaged}>
          <DownloadIcon />
          <span className="grid">
            <T>Use a Bottega-managed copy</T>
            <span className="text-xs text-muted-foreground">
              <T>Bottega downloads it and keeps it up to date.</T>
            </span>
          </span>
        </MenuItem>
        {/* The hash opens Advanced and scrolls to the runtime fields, as a settings search does. */}
        <MenuItem onClick={() => void navigate({ hash: runtimeTargetId, resetScroll: false })}>
          <FolderIcon />
          <T>Set program path…</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
