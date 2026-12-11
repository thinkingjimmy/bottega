/**
 * [INPUT]: Stash entry count, active composer editor text, and whether the mobile composer is collapsed.
 * [OUTPUT]: Whether ChatComposer should render the Stash trigger button.
 * [POS]: Keeps expanded editors at full width while typing across desktop and mobile web, while keeping the collapsed mobile row's trigger reachable.
 * [PROTOCOL]: Update this header when making changes.
 */

export function shouldShowComposerStashBadge(input: {
  readonly stashCount: number;
  readonly editorText: string;
  readonly isCollapsedMobile: boolean;
}): boolean {
  if (input.stashCount <= 0) return false;
  if (!input.isCollapsedMobile && input.editorText.length > 0) return false;
  return true;
}
