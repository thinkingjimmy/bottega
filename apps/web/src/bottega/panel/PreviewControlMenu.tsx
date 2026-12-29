/**
 * [INPUT]: The preview panel's tab bar and viewer or card header control actions.
 * [OUTPUT]: Shared header action portal context/component, preview menu trigger, and release menu for streamed artifacts.
 * [POS]: Keeps preview and side-chat card actions in the panel or Multi-column card chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { MoreVertical } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { createPortal } from "react-dom";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

export const PreviewMenuTarget = createContext<HTMLDivElement | null>(null);
export const CardTitleActionTarget = createContext<HTMLDivElement | null>(null);
export const PreviewReleaseOverflowContext = createContext<Dispatch<
  SetStateAction<{ readonly onRelease: (() => void) | null }>
> | null>(null);

export function PreviewMenuTrigger() {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <MenuTrigger
            render={
              <Button variant="ghost" size="icon-xs" type="button" aria-label={gt`Preview menu`} />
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

function CardTitleActionPortal({ children }: { readonly children: ReactNode }) {
  const target = useContext(CardTitleActionTarget);
  if (!target || !children) return null;
  return createPortal(children, target);
}

export function SideChatCardTitleAction({
  canAddToChat,
  onAddToChat,
}: {
  readonly canAddToChat: boolean;
  readonly onAddToChat: () => void;
}) {
  const gt = useGT();
  if (!canAddToChat) return null;
  return (
    <CardTitleActionPortal>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button variant="ghost" size="xs" onClick={onAddToChat}>
              <T>Add to chat</T>
            </Button>
          }
        />
        <TooltipPopup side="bottom">
          {gt`Adds this side chat to the main thread's next message.`}
        </TooltipPopup>
      </Tooltip>
    </CardTitleActionPortal>
  );
}

export function PreviewReleaseMenu({ onRelease }: { readonly onRelease: () => void }) {
  const target = useContext(PreviewMenuTarget);
  const registerOverflow = useContext(PreviewReleaseOverflowContext);
  const handleRelease = useEffectEvent(() => onRelease());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- folds Release control into the narrow Multi-column card overflow menu so narrow streamed artifacts never render two overflow triggers
  useEffect(() => {
    if (!registerOverflow) return;
    registerOverflow({ onRelease: handleRelease });
    return () => {
      registerOverflow({ onRelease: null });
    };
  }, [registerOverflow]);

  if (registerOverflow) return null;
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
