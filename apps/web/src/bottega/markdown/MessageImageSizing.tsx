/**
 * [INPUT]: Message bodies in the timeline and inline question replies.
 * [OUTPUT]: A shared workspace image height for asset previews and direct guest images.
 * [POS]: Scopes compact images to conversations while leaving document previews unchanged.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createContext, type ReactNode } from "react";

const maxHeightRem = 16;
const messageSize = { maxHeightRem, guestStyle: { maxHeight: `${maxHeightRem}rem` } };

export const WorkspaceImageSizeContext = createContext<typeof messageSize | undefined>(undefined);

export function MessageImageSizing({ children }: { readonly children: ReactNode }) {
  return <WorkspaceImageSizeContext value={messageSize}>{children}</WorkspaceImageSizeContext>;
}
