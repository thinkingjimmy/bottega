/**
 * [INPUT]: appInstallLinks parsers and builders.
 * [OUTPUT]: Explicit paste targets, normal link navigation, version selection, and invalid link cases.
 * [POS]: Contract tests for Stage 3 install link safety.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import {
  appInstallAppPath,
  appInstallDeepLinkAppPath,
  buildAppInstallDeepLink,
  buildAppInstallWebUrl,
  parseAppInstallDeepLink,
  parseAppInstallLink,
} from "./appInstallLinks.ts";

describe("appInstallLinks", () => {
  it("parses canonical bottega:// and channel-prefixed install deep links", () => {
    expect(parseAppInstallDeepLink("bottega://apps/install/x-reader")).toEqual({
      packageId: "x-reader",
    });
    expect(parseAppInstallDeepLink("bottega-dev://apps/install/x-reader/?version=v1.2.3")).toEqual({
      packageId: "x-reader",
      version: "1.2.3",
    });
    expect(appInstallDeepLinkAppPath("bottega://apps/install/x-reader?version=1.2.3-beta.1")).toBe(
      "/apps/install/x-reader?version=1.2.3-beta.1",
    );
  });

  it("parses official website install URLs across locales and bare apex host", () => {
    expect(parseAppInstallLink("https://www.getbottega.app/apps/install/x-reader/")).toEqual({
      packageId: "x-reader",
    });
    expect(
      parseAppInstallLink("https://getbottega.app/apps/install/x-reader?version=0.1.0"),
    ).toEqual({
      packageId: "x-reader",
      version: "0.1.0",
    });
    expect(
      appInstallAppPath("https://www.getbottega.app/zh-CN/apps/install/x-reader/?version=v2.0.0"),
    ).toBe("/apps/install/x-reader?version=2.0.0");
  });

  it("accepts official repository and release URLs only when pasted into the installer", () => {
    expect(
      parseAppInstallLink("github.com/thinkingjimmy/bottega-write/releases/tag/v0.2.1"),
    ).toEqual({ packageId: "zhuanxie", version: "0.2.1" });
    const repo = "github.com/thinkingjimmy/bottega-x";
    for (const url of [repo, `https://${repo}/`, `https://${repo}/releases/latest`]) {
      expect(parseAppInstallLink(url)).toEqual({ packageId: "x-reader" });
      expect(appInstallAppPath(url)).toBeNull();
    }
    const tag = `https://${repo}/releases/tag/v1.2.3`;
    expect(parseAppInstallLink(tag)).toEqual({ packageId: "x-reader", version: "1.2.3" });
    expect(appInstallAppPath(tag)).toBeNull();
    expect(parseAppInstallLink("getbottega.app/apps/install/x-reader/")).toEqual({
      packageId: "x-reader",
    });
  });

  it("rejects arbitrary hosts, unknown query params, commands, permissions, and path traversal", () => {
    const rejected = [
      "https://www.getbottega.app/apps/install/zhuanxie/?project=demo",
      "https://evil.example/apps/install/x-reader/",
      "http://www.getbottega.app/apps/install/x-reader/",
      "https://github.com/thinkingjimmy/bottega-x/releases/download/v1.0.0/x.zip",
      "https://github.com/another-owner/bottega-x",
      "https://github.com/thinkingjimmy/bottega-x?auto=1",
      "https://github.com/thinkingjimmy/bottega-x/releases/tag/main",
      "https://github.com/thinkingjimmy/bottega-x/tree/main",
      "https://github.com.evil.example/thinkingjimmy/bottega-x",
      "http://github.com/thinkingjimmy/bottega-x",
      "bottega://apps/install/x-reader?url=https://evil.example/a.zip",
      "bottega://apps/install/x-reader?auto=1",
      "bottega://apps/install/x-reader?grant=observe",
      "bottega://apps/install/x-reader?project=/Users/me/secret",
      "bottega://apps/install/x-reader?version=1.0.0&version=2.0.0",
      "bottega://apps/install/x-reader?version=latest",
      "bottega://apps/install/x-reader/extra",
      "bottega://apps/install/../secret",
      "bottega://apps/install/X_READER",
      "bottega://connect/purchase?state=recorded",
      "t3code://apps/install/x-reader",
      "https://www.getbottega.app/apps/install/x-reader/?repo=other/repo",
      "https://user:pass@www.getbottega.app/apps/install/x-reader/",
      "not a url",
    ];
    for (const candidate of rejected) {
      expect(parseAppInstallLink(candidate), candidate).toBeNull();
      expect(appInstallAppPath(candidate), candidate).toBeNull();
    }
    expect(parseAppInstallDeepLink("https://www.getbottega.app/apps/install/x-reader/")).toBeNull();
  });

  it("builds canonical deep link and HTTPS URLs", () => {
    expect(buildAppInstallDeepLink("x-reader")).toBe("bottega://apps/install/x-reader");
    expect(buildAppInstallDeepLink("x-reader", "v1.4.2")).toBe(
      "bottega://apps/install/x-reader?version=1.4.2",
    );
    expect(buildAppInstallWebUrl("x-reader")).toBe(
      "https://www.getbottega.app/apps/install/x-reader/",
    );
    expect(buildAppInstallWebUrl("x-reader", "1.4.2")).toBe(
      "https://www.getbottega.app/apps/install/x-reader/?version=1.4.2",
    );
  });
});
