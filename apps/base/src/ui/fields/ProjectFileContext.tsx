/**
 * [INPUT]: Base SDK project file bridge capabilities, live capability updates, and localized error copy.
 * [OUTPUT]: ProjectFileProvider, useProjectFileActions, status-to-message mapping, and a dismissible notice banner.
 * [POS]: Coordinates clicking Project File chips, search capability updates, and friendly error notices across every Base view.
 * [PROTOCOL]: Update this header when making changes.
 */

import { X } from "lucide-react";
import {
  createContext,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { liveSdkUi, sdk, type OpenProjectFileStatus } from "../../data/sdk";
import { useBaseText } from "../i18n/translate";
import "./project-file.css";

type ProjectFileContextValue = {
  readonly canOpen: boolean;
  readonly canSearch: boolean;
  readonly openingPath: string | null;
  readonly notice: string | null;
  readonly clearNotice: () => void;
  readonly openFile: (path: string) => Promise<void>;
};

const EMPTY_PROJECT_FILE_CONTEXT: ProjectFileContextValue = {
  canOpen: false,
  canSearch: false,
  openingPath: null,
  notice: null,
  clearNotice: () => {},
  openFile: async () => {},
};

const ProjectFileContext = createContext<ProjectFileContextValue>(EMPTY_PROJECT_FILE_CONTEXT);

export function projectFileErrorMessage(
  t: ReturnType<typeof useBaseText>,
  status: Exclude<OpenProjectFileStatus, "opened">,
  path: string,
): string {
  switch (status) {
    case "not_found":
      return t("projectFileNotFound", { path });
    case "not_a_file":
      return t("projectFileNotAFile", { path });
    case "outside_workspace":
      return t("projectFileOutsideWorkspace");
    case "invalid_path":
      return t("projectFileInvalidPath");
    case "unauthorized":
      return t("projectFileUnauthorized");
    case "unavailable":
      return t("projectFileUnavailable");
    case "failed":
      return t("projectFileOpenFailed");
  }
}

function readProjectFileCapabilityMask(): number {
  const ui = liveSdkUi();
  return (
    (typeof ui?.openProjectFile === "function" ? 1 : 0) |
    (typeof ui?.searchProjectFiles === "function" ? 2 : 0)
  );
}

function subscribeProjectFileCapabilities(onStoreChange: () => void): () => void {
  const live = (globalThis as { bottega?: typeof sdk }).bottega ?? sdk;
  if (typeof live?.on !== "function") return () => {};
  return live.on("capabilitieschange", onStoreChange);
}

export function ProjectFileProvider({ children }: { children: ReactNode }) {
  const t = useBaseText();
  const capabilityMask = useSyncExternalStore(
    subscribeProjectFileCapabilities,
    readProjectFileCapabilityMask,
    () => 0,
  );
  const canOpen = (capabilityMask & 1) !== 0;
  const canSearch = (capabilityMask & 2) !== 0;
  const [openingPath, setOpeningPath] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const openRequestIdRef = useRef(0);

  async function openFile(path: string) {
    const opener = liveSdkUi()?.openProjectFile;
    if (!opener) return;
    const requestId = ++openRequestIdRef.current;
    setNotice(null);
    setOpeningPath(path);
    try {
      const result = await opener({ path });
      if (openRequestIdRef.current !== requestId) return;
      if (result.status !== "opened") {
        setNotice(projectFileErrorMessage(t, result.status, path));
      }
    } catch {
      if (openRequestIdRef.current !== requestId) return;
      setNotice(projectFileErrorMessage(t, "failed", path));
    } finally {
      if (openRequestIdRef.current === requestId) {
        setOpeningPath(null);
      }
    }
  }

  return (
    <ProjectFileContext
      value={{
        canOpen,
        canSearch,
        openingPath,
        notice,
        clearNotice: () => setNotice(null),
        openFile,
      }}
    >
      {children}
    </ProjectFileContext>
  );
}

export function useProjectFileActions(): ProjectFileContextValue {
  return useContext(ProjectFileContext);
}

export function ProjectFileNoticeBanner() {
  const t = useBaseText();
  const context = useContext(ProjectFileContext);
  if (!context.notice) return null;
  return (
    <div role="alert" className="project-file-notice" data-project-file-notice="">
      <span>{context.notice}</span>
      <button
        type="button"
        className="project-file-notice-dismiss"
        aria-label={t("dismissNotice")}
        onClick={context.clearNotice}
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
