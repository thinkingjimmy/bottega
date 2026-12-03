/**
 * [INPUT]: The host account link, approval setting, and pending device request.
 * [OUTPUT]: The step states of the incoming account guide.
 * [POS]: Live progress rules for Sharing & access onboarding.
 * [PROTOCOL]: Update this header when making changes.
 */

export function incomingConnectProgress(
  joined: boolean,
  approvalRequired: boolean | undefined,
  hasRequest: boolean,
) {
  const needsApproval = approvalRequired !== false || hasRequest;
  return {
    signIn: joined ? "done" : "current",
    otherSignIn: !joined ? "todo" : hasRequest ? "done" : "current",
    approval: needsApproval ? (hasRequest ? "current" : "todo") : null,
  } as const;
}
