/**
 * [INPUT]: The preview panel's tab bar and a viewer's control action.
 * [OUTPUT]: The shared preview menu trigger and the release menu for streamed artifacts.
 * [POS]: Keeps preview actions in the panel chrome when the artifact fills the body.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { MoreVertical } from "lucide-react";
import { createContext, useContext } from "react";
import { createPortal } from "react-dom";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

export const PreviewMenuTarget = createContext<HTMLDivElement | null>(null);

export function PreviewMenuTrigger() {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <MenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                type="button"
                aria-label={gt("Preview menu")}
              />
            }
          />
        }
      >
        <MoreVertical />
      </TooltipTrigger>
      <TooltipPopup>
        <T context="more actions menu">More</T>
      </TooltipPopup>
    </Tooltip>
  );
}

export function PreviewReleaseMenu({ onRelease }: { readonly onRelease: () => void }) {
  const target = useContext(PreviewMenuTarget);
  if (!target) return null;
  return createPortal(
    <Menu>
      <PreviewMenuTrigger />
      <MenuPopup align="end" sideOffset={6}>
        <MenuItem onClick={onRelease}>
          <T>Release control</T>
        </MenuItem>
      </MenuPopup>
    </Menu>,
    target,
  );
}
