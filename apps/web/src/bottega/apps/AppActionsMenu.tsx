/**
 * [INPUT]: An App name, trigger size, popup alignment and menu items.
 * [OUTPUT]: The shared App actions menu.
 * [POS]: Used by directory cards and navigation without importing the App directory.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import type { ComponentProps, ReactNode } from "react";
import { EllipsisIcon } from "~/bottega/icons";
import { Button } from "~/components/ui/button";
import { Menu, MenuPopup, MenuTrigger } from "~/components/ui/menu";

export function AppActionsMenu({
  name,
  compact = false,
  align = "end",
  children,
}: {
  name: string;
  compact?: boolean;
  align?: ComponentProps<typeof MenuPopup>["align"];
  children: ReactNode;
}) {
  const gt = useGT();
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size={compact ? "icon-tiny" : "icon-xs"}
            variant="ghost-muted"
            aria-label={gt`App options for ${{ name }}`}
          />
        }
      >
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align={align}>{children}</MenuPopup>
    </Menu>
  );
}
