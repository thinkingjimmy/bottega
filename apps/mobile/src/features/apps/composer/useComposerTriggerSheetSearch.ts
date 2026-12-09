/**
 * [INPUT]: Active composer draft owner key.
 * [OUTPUT]: Draft-scoped sheet search query state and setter that automatically resets across draft switches.
 * [POS]: Isolates expanded trigger sheet search state from inherited `ThreadComposer`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";

export function useComposerTriggerSheetSearch(ownerKey: string) {
  const [state, setState] = useState<{
    readonly owner: string;
    readonly query: string;
  } | null>(null);

  return {
    query: state?.owner === ownerKey ? state.query : null,
    setQuery: (query: string | null) =>
      setState(query === null ? null : { owner: ownerKey, query }),
  };
}
