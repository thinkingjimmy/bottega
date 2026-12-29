/**
 * [INPUT]: An App draft's documents, script declarations, and JavaScript source.
 * [OUTPUT]: Script loading modes and detection of document refreshes and location changes.
 * [POS]: The navigation rule used by AppCheck before opening the draft.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parse, type AnyNode, type MemberExpression, type Pattern, type Program } from "acorn";
import {
  defaultTreeAdapter as html,
  parse as parseHtml,
  type DefaultTreeAdapterTypes,
} from "parse5";

const pageGlobals = new Set(["window", "self", "document", "globalThis", "parent", "top"]);
const draftMount = new URL("https://app.invalid/draft/");
const classicScriptMime = /^(?:application|text)\/(?:x-)?(?:javascript|ecmascript)$/i;
const legacyScriptMime = /^text\/(?:javascript1\.[0-5]|jscript|livescript)$/i;
export type ScriptSourceType = "script" | "module";

const navigationFields = new Set([
  "href",
  "pathname",
  "search",
  "protocol",
  "port",
  "host",
  "hostname",
]);

function propertyName({ computed, property }: MemberExpression) {
  if (!computed && property.type === "Identifier") return property.name;
  if (computed && property.type === "Literal" && typeof property.value === "string")
    return property.value;
}

function locationOwner(node: AnyNode): string | undefined {
  if (node.type === "Identifier" && node.name === "location") return node.name;
  if (
    node.type === "MemberExpression" &&
    node.object.type === "Identifier" &&
    pageGlobals.has(node.object.name) &&
    propertyName(node) === "location"
  ) {
    return node.object.name;
  }
}

class Scope {
  readonly bindings = new Set<string>();
  readonly variableScope: Scope;
  readonly parent: Scope | undefined;

  constructor(parent?: Scope, variableScope = false) {
    this.parent = parent;
    this.variableScope = variableScope ? this : (parent?.variableScope ?? this);
  }

  binds(name: string): boolean {
    return this.bindings.has(name) || (this.parent?.binds(name) ?? false);
  }

  declare(pattern: Pattern | null | undefined): void {
    switch (pattern?.type) {
      case "Identifier":
        this.bindings.add(pattern.name);
        break;
      case "ArrayPattern":
        for (const element of pattern.elements) this.declare(element);
        break;
      case "ObjectPattern":
        for (const property of pattern.properties)
          this.declare(property.type === "RestElement" ? property.argument : property.value);
        break;
      case "RestElement":
        this.declare(pattern.argument);
        break;
      case "AssignmentPattern":
        this.declare(pattern.left);
        break;
    }
  }
}

function isNode(value: unknown): value is AnyNode {
  return typeof value === "object" && value !== null && "type" in value;
}

function navigationInProgram(program: Program, inlineHandler: boolean): boolean {
  const root = new Scope();
  const classicScript = program.sourceType === "script" && !inlineHandler;
  const references: { global: string; scope: Scope }[] = [];
  const visit = (node: AnyNode, surrounding: Scope) => {
    let scope = surrounding;
    switch (node.type) {
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression": {
        if (node.type === "FunctionDeclaration" && !(classicScript && surrounding === root))
          surrounding.declare(node.id);
        const parameters = new Scope(surrounding);
        parameters.declare(node.id);
        for (const parameter of node.params) parameters.declare(parameter);
        for (const parameter of node.params) visit(parameter, parameters);
        visit(node.body, new Scope(parameters, true));
        return;
      }
      case "ClassDeclaration":
      case "ClassExpression":
        if (node.type === "ClassDeclaration") surrounding.declare(node.id);
        scope = new Scope(surrounding);
        scope.declare(node.id);
        break;
      case "StaticBlock":
        scope = new Scope(surrounding, true);
        break;
      case "CatchClause":
        scope = new Scope(surrounding);
        scope.declare(node.param);
        break;
      case "BlockStatement":
      case "ForInStatement":
      case "ForOfStatement":
      case "ForStatement":
        scope = new Scope(surrounding);
        break;
      case "SwitchStatement": {
        visit(node.discriminant, surrounding);
        const cases = new Scope(surrounding);
        for (const branch of node.cases) visit(branch, cases);
        return;
      }
      case "VariableDeclaration": {
        const declarations = node.kind === "var" ? scope.variableScope : scope;
        // A classic script's global var uses the window binding.
        if (node.kind === "var" && classicScript && declarations === root) break;
        for (const declaration of node.declarations) declarations.declare(declaration.id);
        break;
      }
      case "ImportDeclaration":
        for (const specifier of node.specifiers) scope.declare(specifier.local);
        break;
      case "AssignmentExpression":
      case "CallExpression": {
        const target = node.type === "AssignmentExpression" ? node.left : node.callee;
        const property = target.type === "MemberExpression" ? propertyName(target) : undefined;
        const onLocation =
          node.type === "AssignmentExpression"
            ? property !== undefined && navigationFields.has(property)
            : property === "assign" || property === "replace";
        const owner =
          onLocation && target.type === "MemberExpression"
            ? locationOwner(target.object)
            : node.type === "AssignmentExpression"
              ? locationOwner(target)
              : undefined;
        if (owner) references.push({ global: owner, scope });
        break;
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) {
          if (isNode(item)) {
            visit(item, scope);
          }
        }
      } else if (isNode(child)) {
        visit(child, scope);
      }
    }
  };
  visit(program, root);
  return references.some(({ global, scope }) => !scope.binds(global));
}

/** A strict release must parse every executable asset, including lazy chunks. */
export function installedScriptIssue(
  source: string,
  mode?: ScriptSourceType,
  handler = false,
): string | undefined {
  let program: Program;
  try {
    program = parse(source, {
      ecmaVersion: "latest",
      sourceType: mode ?? "module",
      locations: true,
      allowReturnOutsideFunction: handler,
    });
  } catch (cause) {
    if (mode === undefined && cause instanceof SyntaxError)
      return installedScriptIssue(source, "script");
    return "invalid JavaScript";
  }
  if (navigationInProgram(program, handler)) return "document navigation";
  const pending: AnyNode[] = [program];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "CallExpression" || node.type === "NewExpression") {
      const target = node.callee;
      const name =
        target.type === "Identifier"
          ? target.name
          : target.type === "MemberExpression"
            ? propertyName(target)
            : undefined;
      if (name === "eval" || name === "Function")
        return `dynamic execution (${name}) at ${node.loc?.start.line}:${node.loc?.start.column}`;
    }
    if (
      node.type === "Identifier" &&
      [
        "localStorage",
        "sessionStorage",
        "indexedDB",
        "XMLHttpRequest",
        "WebSocket",
        "EventSource",
      ].includes(node.name)
    )
      return "persistent storage or network access";
    if (
      node.type === "CallExpression" &&
      node.callee.type === "Identifier" &&
      node.callee.name === "fetch"
    )
      return "network access";
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) if (isNode(item)) pending.push(item);
      } else if (isNode(child)) pending.push(child);
    }
  }
}

function javascriptNavigates(
  source: string,
  sourceType?: ScriptSourceType,
  inlineHandler = false,
): boolean {
  if (!source.includes("location") && !source.includes("\\u")) return false;
  let program: Program;
  try {
    program = parse(source, {
      ecmaVersion: "latest",
      sourceType: sourceType ?? "script",
      allowReturnOutsideFunction: inlineHandler,
    });
  } catch (cause) {
    if (cause instanceof SyntaxError)
      return sourceType === undefined && javascriptNavigates(source, "module");
    throw cause;
  }
  return navigationInProgram(program, inlineHandler);
}

export function htmlScriptType(
  type: string | undefined,
  language: string | undefined,
): ScriptSourceType | undefined {
  if (type?.toLowerCase() === "module") return "module";
  if (type === "" || (type === undefined && !language)) return "script";
  const mime = (type ?? "text/" + language).trim();
  if (classicScriptMime.test(mime) || legacyScriptMime.test(mime)) return "script";
}

function resolveDraftScript(src: string, documentUrl: URL) {
  const reference = src.trim();
  if (!reference || /^(?:[/\\]|[a-z][a-z\d+.-]*:)/i.test(reference)) return;
  const url = URL.parse(reference, documentUrl.href);
  if (!url || url.origin !== draftMount.origin || !url.pathname.startsWith(draftMount.pathname))
    return;
  try {
    return decodeURIComponent(url.pathname.slice(draftMount.pathname.length));
  } catch {
    return;
  }
}

export function inspectHtmlNavigation(source: string, filename: string) {
  // The App's CSP forbids <base>, so references resolve from the document's mounted path.
  const documentUrl = new URL(filename.split("/").map(encodeURIComponent).join("/"), draftMount);
  const scripts: Array<{ path: string; sourceType: ScriptSourceType }> = [];
  let navigates = false;
  const nodes: DefaultTreeAdapterTypes.Node[] = [parseHtml(source)];
  for (;;) {
    const node = nodes.pop();
    if (!node) break;
    if ("childNodes" in node) {
      for (const child of node.childNodes) {
        nodes.push(child);
      }
    }
    if (!html.isElementNode(node)) continue;
    const attribute = (name: string) => node.attrs.find((attr) => attr.name === name)?.value;
    if (node.tagName === "meta" && attribute("http-equiv")?.trim().toLowerCase() === "refresh")
      navigates = true;
    if (node.tagName === "script") {
      const sourceType = htmlScriptType(attribute("type"), attribute("language"));
      if (sourceType && (sourceType === "module" || attribute("nomodule") === undefined)) {
        const src = attribute("src");
        if (src === undefined) {
          const text = node.childNodes.find(html.isTextNode)?.value ?? "";
          navigates ||= javascriptNavigates(text, sourceType);
        } else {
          const path = resolveDraftScript(src, documentUrl);
          if (path !== undefined) scripts.push({ path, sourceType });
        }
      }
    }
    navigates ||= node.attrs.some(
      ({ name, value }) => /^on[a-z]+$/.test(name) && javascriptNavigates(value, "script", true),
    );
  }
  return { navigates, scripts };
}

function isExternalResourceReference(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("//")) return true;
  return /^(?:https?|ftp|ws|wss):/i.test(trimmed);
}

function javascriptHasExternalImport(source: string, sourceType?: ScriptSourceType): boolean {
  if (
    !source.includes("://") &&
    !source.includes("//") &&
    !source.includes("esm.sh") &&
    !source.includes("jsdelivr")
  ) {
    return false;
  }
  let program: Program;
  try {
    program = parse(source, {
      ecmaVersion: "latest",
      sourceType: sourceType ?? "module",
    });
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      return sourceType === undefined && javascriptHasExternalImport(source, "script");
    }
    throw cause;
  }
  let found = false;
  const visit = (node: AnyNode) => {
    if (found) return;
    if (
      (node.type === "ImportDeclaration" ||
        node.type === "ExportAllDeclaration" ||
        node.type === "ExportNamedDeclaration") &&
      node.source &&
      node.source.type === "Literal" &&
      typeof node.source.value === "string" &&
      isExternalResourceReference(node.source.value)
    ) {
      found = true;
      return;
    }
    if (
      node.type === "ImportExpression" &&
      node.source.type === "Literal" &&
      typeof node.source.value === "string" &&
      isExternalResourceReference(node.source.value)
    ) {
      found = true;
      return;
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) {
          if (isNode(item)) visit(item);
        }
      } else if (isNode(child)) {
        visit(child);
      }
    }
  };
  visit(program);
  return found;
}

export function inspectHtmlExternalResources(source: string): boolean {
  const nodes: DefaultTreeAdapterTypes.Node[] = [parseHtml(source)];
  for (;;) {
    const node = nodes.pop();
    if (!node) break;
    if ("childNodes" in node) {
      for (const child of node.childNodes) nodes.push(child);
    }
    if (!html.isElementNode(node)) continue;
    const attribute = (name: string) => node.attrs.find((attr) => attr.name === name)?.value;
    if (node.tagName === "base" || node.tagName === "object" || node.tagName === "embed") {
      return true;
    }
    if (node.tagName === "script") {
      const src = attribute("src");
      if (isExternalResourceReference(src)) return true;
      if (src === undefined) {
        const text = node.childNodes.find(html.isTextNode)?.value ?? "";
        const sourceType = htmlScriptType(attribute("type"), attribute("language"));
        if (javascriptHasExternalImport(text, sourceType)) return true;
      }
    }
    if (node.tagName === "link" && isExternalResourceReference(attribute("href"))) return true;
    if (
      (node.tagName === "iframe" ||
        node.tagName === "img" ||
        node.tagName === "audio" ||
        node.tagName === "video" ||
        node.tagName === "source") &&
      isExternalResourceReference(attribute("src"))
    ) {
      return true;
    }
    if (node.tagName === "form" && isExternalResourceReference(attribute("action"))) return true;
  }
  return false;
}

export function scriptHasExternalResources(
  source: string,
  filename: string,
  modes: ReadonlySet<ScriptSourceType> | undefined,
): boolean {
  if (modes) {
    for (const mode of modes) {
      if (javascriptHasExternalImport(source, mode)) return true;
    }
    return false;
  }
  return javascriptHasExternalImport(source, /\.mjs$/i.test(filename) ? "module" : undefined);
}

export function scriptNavigatesAway(
  source: string,
  filename: string,
  modes: ReadonlySet<ScriptSourceType> | undefined,
) {
  if (modes) {
    for (const mode of modes) {
      if (javascriptNavigates(source, mode)) {
        return true;
      }
    }
    return false;
  }
  return javascriptNavigates(source, /\.mjs$/i.test(filename) ? "module" : undefined);
}
