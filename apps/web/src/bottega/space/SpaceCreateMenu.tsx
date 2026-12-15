/**
 * [INPUT]: Space type metadata, active project filter, writable hosts, projects and creation commands.
 * [OUTPUT]: A New menu and a single confirmation form for blank Base tables and Open Artifacts.
 * [POS]: Creation entry point in the Space page header.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { artifactCardTitle } from "@t3tools/client-runtime/user-message";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import { Fragment, useContext, useRef, useState, type RefObject } from "react";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentsWithScope } from "~/state/session";
import { createBlankTable, createOpenArtifact, runAppCommand } from "../apps/appRpc";
import { spaceProjectFilterKey, type SpaceOpenTarget } from "./spaceFeed.logic";
import {
  SPACE_CREATION_GROUPS,
  SPACE_TYPE_META,
  SpaceTypeIcon,
  type SpaceCreationTypeId,
} from "./spaceTypes";

interface SpaceCreateProps {
  projectKey: string;
  onCreated: (item: SpaceOpenTarget) => void;
}

export function SpaceCreateMenu({ projectKey, onCreated }: SpaceCreateProps) {
  const translate = useMessages();
  const [type, setType] = useState<SpaceCreationTypeId | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Menu>
        <MenuTrigger
          ref={trigger}
          render={
            <Button
              size="md"
              className="group [-webkit-app-region:no-drag] [--primary:var(--foreground)] [--primary-foreground:var(--background)]"
            />
          }
        >
          <PlusIcon aria-hidden className="size-4" />
          <T>New</T>
          <ChevronDownIcon
            aria-hidden
            className="size-3.5 opacity-80 group-aria-expanded:rotate-180"
          />
        </MenuTrigger>
        <MenuPopup surface="solid" align="end" sideOffset={6} className="min-w-44">
          {SPACE_CREATION_GROUPS.map((group, index) => (
            <Fragment key={group[0]}>
              {index > 0 ? <MenuSeparator /> : null}
              {group.map((id) => (
                <MenuItem key={id} className="min-h-10 sm:min-h-8" onClick={() => setType(id)}>
                  <span
                    className={cn(
                      "grid size-5.5 shrink-0 place-items-center rounded-md",
                      SPACE_TYPE_META[id].washClass,
                    )}
                  >
                    <SpaceTypeIcon type={id} className="size-3.5" strokeWidth={1.7} />
                  </span>
                  {translate(SPACE_TYPE_META[id].label)}
                </MenuItem>
              ))}
            </Fragment>
          ))}
        </MenuPopup>
      </Menu>
      {type ? (
        <CreateSpaceItemDialog
          type={type}
          projectKey={projectKey}
          trigger={trigger}
          onClose={() => setType(null)}
          onCreated={(item) => {
            setType(null);
            onCreated(item);
          }}
        />
      ) : null}
    </>
  );
}

function useDestinations(type: SpaceCreationTypeId) {
  const gt = useGT();
  const projects = useProjects();
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const { environments } = useEnvironments();
  const writable = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const hosts = environments
    .filter((host) => host.connection.phase === "connected" && writable.has(host.environmentId))
    .toSorted((a, b) => Number(b.environmentId === primary) - Number(a.environmentId === primary));

  return hosts.flatMap(({ environmentId, label }) => {
    const withHost = (name: string) => (environments.length > 1 ? `${name} · ${label}` : name);
    const options = projects
      .filter((project) => project.environmentId === environmentId && !project.isScratch)
      .map((project) => ({
        value: spaceProjectFilterKey(environmentId, project.id),
        label: withHost(project.title),
        environmentId,
        projectId: project.id,
      }));
    if (type === "base") return options;
    return [
      {
        value: `personal:${environmentId}`,
        label: withHost(gt`Personal drafts`),
        environmentId,
        projectId: null,
      },
      ...options,
    ];
  });
}

function CreateSpaceItemDialog({
  type,
  projectKey,
  trigger,
  onClose,
  onCreated,
}: SpaceCreateProps & {
  type: SpaceCreationTypeId;
  trigger: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const gt = useGT();
  const translate = useMessages();
  const registry = useContext(RegistryContext);
  const destinations = useDestinations(type);
  const [selectedKey, setSelectedKey] = useState<string | null>(
    projectKey === "all" || projectKey === "personal"
      ? (destinations[0]?.value ?? null)
      : projectKey,
  );
  const selected = destinations.find((option) => option.value === selectedKey);
  const nameInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [pinToSidebar, setPinToSidebar] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isBase = type === "base";
  const defaultName = isBase
    ? ""
    : artifactCardTitle({ openArtifactType: type, message: "" }, translate);
  const title = name.trim() || defaultName;
  const canCreate = selected !== undefined && title.length > 0 && !submitting;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canCreate) return;
    const { environmentId, projectId } = selected;
    setSubmitting(true);
    setError(null);
    try {
      if (type !== "base") {
        const artifact = await runAppCommand(registry, createOpenArtifact, {
          environmentId,
          input: { type, title, ...(projectId === null ? {} : { projectId }) },
        });
        onCreated({ kind: "artifact", environmentId, artifactId: artifact.id });
      } else if (projectId !== null) {
        const table = await runAppCommand(registry, createBlankTable, {
          environmentId,
          input: { projectId, name: title, pinToSidebar },
        });
        onCreated({
          kind: "base",
          environmentId,
          projectId,
          tableName: table.name,
          route: table.route,
        });
      }
    } catch (cause) {
      setSubmitting(false);
      setError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : isBase
            ? gt`Could not create the Base table.`
            : gt`Could not create the artifact.`,
      );
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogPopup
        className="max-w-md"
        initialFocus={nameInput}
        finalFocus={trigger}
        showCloseButton={!submitting}
      >
        <form className="flex min-h-0 flex-col" onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <span
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-lg",
                  SPACE_TYPE_META[type].washClass,
                )}
              >
                <SpaceTypeIcon type={type} className="size-4.5" strokeWidth={1.7} />
              </span>
              <DialogTitle>
                {isBase ? (
                  <T>New Base table</T>
                ) : (
                  gt`New ${{ type: translate(SPACE_TYPE_META[type].label) }}`
                )}
              </DialogTitle>
            </div>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-1.5">
              <Label htmlFor="space-create-name">{isBase ? <T>Table name</T> : <T>Name</T>}</Label>
              <Input
                ref={nameInput}
                id="space-create-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={isBase ? gt`e.g. Release checklist` : defaultName}
                maxLength={isBase ? 120 : 200}
                disabled={submitting}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="space-create-project">
                <T>Project</T>
              </Label>
              <Select
                items={destinations}
                value={selected?.value ?? null}
                onValueChange={(key, details) => {
                  // Base UI tries to restore the initial project when the chosen host disconnects.
                  if (!selected && details.reason === "none") {
                    details.cancel();
                    return;
                  }
                  setSelectedKey(key);
                }}
                disabled={destinations.length === 0 || submitting}
              >
                <SelectTrigger id="space-create-project">
                  <SelectValue
                    placeholder={
                      destinations.length
                        ? gt`Select a project`
                        : isBase
                          ? gt`No projects available`
                          : gt`Connect to a host to create an artifact.`
                    }
                  />
                </SelectTrigger>
                <SelectPopup alignItemWithTrigger={false}>
                  {destinations.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      <span className="block truncate">{option.label}</span>
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
            {error ? (
              <p role="alert" className="text-xs text-destructive-foreground">
                {error}
              </p>
            ) : null}
          </DialogPanel>
          <DialogFooter className="items-center">
            {isBase ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none sm:mr-auto">
                <Checkbox
                  checked={pinToSidebar}
                  onCheckedChange={setPinToSidebar}
                  disabled={submitting}
                />
                <T>Pin to sidebar</T>
              </label>
            ) : null}
            <div className="flex w-full justify-end gap-2 sm:w-auto">
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                <T>Cancel</T>
              </Button>
              <Button type="submit" disabled={!canCreate}>
                {submitting ? <Spinner /> : null}
                <T>Create</T>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
