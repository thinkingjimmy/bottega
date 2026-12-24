/**
 * [INPUT]: Stored mobile preferences atom.
 * [OUTPUT]: Hook returning the active thread swipe action preferences.
 * [POS]: Feeds configured swipe actions to mobile thread lists.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { mobilePreferencesAtom } from "../../../state/preferences";
import { DEFAULT_THREAD_SWIPES, type ThreadSwipePreferences } from "./threadSwipeActions.logic";

export function useThreadSwipes(): ThreadSwipePreferences {
  return useAtomValue(mobilePreferencesAtom, (preferences) =>
    AsyncResult.isSuccess(preferences)
      ? (preferences.value.threadSwipes ?? DEFAULT_THREAD_SWIPES)
      : DEFAULT_THREAD_SWIPES,
  );
}
