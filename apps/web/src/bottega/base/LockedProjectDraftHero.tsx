/**
 * [INPUT]: Whether the embedded draft is a scratch draft and the owning project's display title.
 * [OUTPUT]: Clean locked-project hero headline without project switching or scratch links.
 * [POS]: Rendered by DraftHeroHeadline when Base's third column displays a locked-project New thread view.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T } from "gt-react";

export function LockedProjectDraftHero({
  isScratchDraft,
  projectTitle,
}: {
  readonly isScratchDraft: boolean;
  readonly projectTitle: string | null;
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
      <h1 className="w-full text-center font-normal text-2xl text-foreground tracking-tight sm:text-3xl">
        {isScratchDraft ? <T>What should we work on?</T> : <T>What should we build?</T>}
      </h1>
      {!isScratchDraft && projectTitle ? (
        <p className="mt-2 max-w-full truncate text-center text-sm font-medium text-muted-foreground">
          {projectTitle}
        </p>
      ) : null}
    </div>
  );
}
