import { BOTTEGA_CONNECT_NAME } from "@t3tools/shared/bottega/brand";
// bottega: Hide legacy Registered servers view under unified Connect.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useAuth } from "@clerk/expo";
import {
  AuthView,
  type UserProfileCustomPage,
  UserProfileView,
} from "@clerk/expo/native-components";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { T3ConnectProfilePage } from "./T3ConnectProfilePage";

const USER_PROFILE_CUSTOM_PAGES = [
  {
    path: "t3-connect",
    label: BOTTEGA_CONNECT_NAME,
    icon: "globe",
    content: <T3ConnectProfilePage />,
  },
] satisfies UserProfileCustomPage[];

/** Sign-in or the profile. Signing in or out finishes its job, so it closes. */
export function AccountView(props: { readonly onClose: () => void }) {
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  // Fixed once Clerk loads, so signing out closes the profile instead of flashing the
  // sign-in form, and signing in closes before onboarding presents its own sheet.
  const [shownSignedIn, setShownSignedIn] = useState<boolean | null>(null);
  if (isLoaded && shownSignedIn === null) setShownSignedIn(isSignedIn === true);
  const { onClose } = props;

  // Clerk reports sign-in and sign-out only through its auth store (the native views and the
  // Bottega Connect page can each change it), so this follows that store.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the sheet when Clerk's auth store reports a sign-in or sign-out
  useEffect(() => {
    if (shownSignedIn !== null && isLoaded && (isSignedIn === true) !== shownSignedIn) onClose();
  }, [isLoaded, isSignedIn, onClose, shownSignedIn]);

  return (
    <View collapsable={false} className="flex-1 overflow-hidden bg-sheet">
      {shownSignedIn === null ? null : shownSignedIn ? (
        <UserProfileView
          // bottega: Computers are managed directly on the Connect screen instead of a separate Registered servers list.
          customPages={isHidden("non-account-pairing") ? [] : USER_PROFILE_CUSTOM_PAGES}
          isDismissible={false}
          onHostBack={onClose}
        />
      ) : (
        <AuthView isDismissible={false} onHostBack={onClose} />
      )}
    </View>
  );
}
