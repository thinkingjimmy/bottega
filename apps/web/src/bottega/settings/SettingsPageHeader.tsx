/**
 * [INPUT]: The settings section title, optional heading actions, and the shared scope sentence.
 * [OUTPUT]: SettingsPageHeader, the default Settings heading grouped tightly with its scope controls.
 * [POS]: Keeps SettingsPageContainer minimal while grouping page title, actions, and scope in one header.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useMessages } from "gt-react";
import type { ReactNode } from "react";

import { SettingsScopeSentence } from "../../components/settings/SettingsScopeSentence";
import { isElectron } from "../../env";
import { cn } from "../../lib/utils";

export function SettingsPageHeader({
  sectionTitle,
  headerAction,
}: {
  readonly sectionTitle: string | null;
  readonly headerAction: ReactNode;
}) {
  const m = useMessages();
  return (
    <header className="flex flex-col gap-2 empty:hidden">
      {sectionTitle || headerAction ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-x-4 gap-y-2",
            isElectron && "drag-region",
          )}
        >
          {sectionTitle ? (
            <h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight text-foreground">
              {m(sectionTitle)}
            </h1>
          ) : null}
          {headerAction ? (
            <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-2 [-webkit-app-region:no-drag]">
              {headerAction}
            </div>
          ) : null}
        </div>
      ) : null}
      <SettingsScopeSentence />
    </header>
  );
}
