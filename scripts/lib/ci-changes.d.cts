/**
 * [INPUT]: The workspace manifest, dependency graph, and changed paths.
 * [OUTPUT]: Workspace discovery and affected-package/suite selection for check:changed and CI.
 * [POS]: Type declarations for scripts/lib/ci-changes.cjs.
 * [PROTOCOL]: Update this header when making changes.
 */
interface WorkspacePackage {
  readonly name: string;
  readonly dir: string;
  readonly hasTest: boolean;
  readonly deps: ReadonlyArray<string>;
}

export function readWorkspace(): Array<WorkspacePackage>;

export function decide(
  files: ReadonlyArray<string> | null,
  packages: ReadonlyArray<WorkspacePackage>,
  full: boolean,
): {
  affected: Array<string>;
  outputs: {
    typecheck: boolean;
    build: boolean;
    desktop_launch: boolean;
    test: boolean;
    test_packages: string;
    test_web: boolean;
    test_server: boolean;
    rust: boolean;
    release_smoke: boolean;
    mobile_native: boolean;
  };
};

export function decideCi(
  files: ReadonlyArray<string> | null,
  packages: ReadonlyArray<WorkspacePackage>,
  full: boolean,
): {
  affected: Array<string>;
  outputs: {
    docs_only: boolean;
    has_workspace_tests: boolean;
    workspace_suites: string;
    package_filters: string;
    test_web: boolean;
    test_desktop: boolean;
    test_mobile: boolean;
    test_packages: boolean;
    test_server: boolean;
    acceptance: boolean;
    test_website: boolean;
  };
};
