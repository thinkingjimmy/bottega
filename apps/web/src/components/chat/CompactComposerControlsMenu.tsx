/**
 * [INPUT]: Composer overflow state, supported runtime modes, and the mode shortcut.
 * [OUTPUT]: CompactComposerControlsMenu for the composer's overflow trigger.
 * [POS]: Opens the permission picker from the compact footer layout.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useGT } from "gt-react";
import { memo, useRef } from "react";
// bottega: Use the composer icon set.
import { EllipsisIcon } from "~/bottega/icons";
// bottega: The overflow trigger opens the same permission slider as the main toolbar.
import {
  PermissionSliderPopup,
  type RuntimeModeOption,
} from "~/bottega/composer/sliders/PermissionSlider";
import { Menu, MenuTrigger } from "../ui/menu";
import { ComposerControl, ComposerControlIcon } from "./ComposerControl";
import { focusRequestedPermission } from "./composerEventScope";
import { useComposerMenuState } from "./useComposerMenuState";

export const CompactComposerControlsMenu = memo(function CompactComposerControlsMenu(props: {
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  showPermissions: boolean;
  size?: "sm" | "xs";
  /** Close the portaled popup when its trigger hides. */
  hidden?: boolean;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const size = props.size ?? "sm";
  const [open, setOpen] = useComposerMenuState(props.hidden);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(isOpen) => focusRequestedPermission(isOpen, triggerRef.current)}
    >
      <MenuTrigger
        render={
          <ComposerControl
            ref={triggerRef}
            size={size}
            className="shrink-0"
            aria-label={gt`More composer controls`}
            data-composer-shortcut={props.showPermissions ? "composer.mode" : undefined}
          />
        }
      >
        <ComposerControlIcon icon={EllipsisIcon} size={size} />
      </MenuTrigger>
      {props.showPermissions ? (
        <PermissionSliderPopup
          runtimeMode={props.runtimeMode}
          runtimeModeOptions={props.runtimeModeOptions}
          onRuntimeModeChange={props.onRuntimeModeChange}
        />
      ) : null}
    </Menu>
  );
});
