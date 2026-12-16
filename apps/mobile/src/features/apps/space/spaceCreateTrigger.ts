/**
 * [INPUT]: Create button taps from the bottom workspace dock and SpaceScreen's active create-sheet handler.
 * [OUTPUT]: Imperative trigger and registration helpers connecting the dock's Create button to the active SpaceScreen.
 * [POS]: Bridges iOS WorkspaceTabDock and AndroidHomeDock to SpaceScreen's create sheet without lifting Space state into the root shell.
 * [PROTOCOL]: Update this header when making changes.
 */

type SpaceCreateHandler = () => void;

const handlers = new Set<SpaceCreateHandler>();

export function registerSpaceCreateHandler(handler: SpaceCreateHandler): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}

export function triggerSpaceCreate(): boolean {
  let handled = false;
  for (const handler of Array.from(handlers)) {
    handler();
    handled = true;
  }
  return handled;
}
