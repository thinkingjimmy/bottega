import { describe, expect, it } from "vite-plus/test";

import { filterSettingsSections } from "./settings-search";

const SECTIONS = [
  {
    title: "Connections",
    rows: [
      { id: "account", label: "Bottega Account" },
      { id: "SettingsEnvironments", label: "Environments" },
    ],
  },
  {
    title: "Interface",
    rows: [
      { id: "SettingsOrganization", label: "General" },
      { id: "SettingsAppearance", label: "Appearance" },
      { id: "SettingsFollowUp", label: "Chat" },
      { id: "SettingsKeyboard", label: "Keyboard" },
      { id: "SettingsVoice", label: "Voice" },
    ],
  },
  { title: "Code", rows: [{ id: "SettingsProjectOverview", label: "Projects" }] },
  {
    title: "Agents",
    rows: [
      { id: "SettingsProviderAccounts", label: "Provider accounts" },
      { id: "SettingsUsage", label: "Usage" },
    ],
  },
  {
    title: "Developer tools",
    rows: [
      { id: "SettingsWorktrees", label: "Worktrees" },
      { id: "SettingsEnvironmentSourceControl", label: "Source control & issues" },
      { id: "SettingsDiffs", label: "Diffs" },
    ],
  },
  {
    title: "Others",
    rows: [{ id: "SettingsLabs", label: "Labs" }],
  },
];

function visible(query: string) {
  return filterSettingsSections(SECTIONS, query).map((section) => [
    section.title ?? null,
    section.rows.map((row) => row.label),
  ]);
}

describe("filterSettingsSections", () => {
  it.each([
    {
      query: "",
      expected: SECTIONS.map((section) => [
        section.title ?? null,
        section.rows.map((row) => row.label),
      ]),
    },
    { query: "appear", expected: [["Interface", ["Appearance"]]] },
    { query: "color scheme", expected: [["Interface", ["Appearance"]]] },
    // bottega: The old Working section setting is now part of sidebar organization.
    { query: "working section", expected: [["Interface", ["Appearance"]]] },
    { query: "thread template", expected: [["Interface", ["Appearance"]]] },
    { query: "inbox first", expected: [["Interface", ["Appearance"]]] },
    { query: "project folders", expected: [["Interface", ["Appearance"]]] },
    { query: "swipe actions", expected: [["Interface", ["Appearance"]]] },
    { query: "full swipe", expected: [["Interface", ["Appearance"]]] },
    { query: "Interface font", expected: [["Interface", ["Appearance"]]] },
    { query: "Monospace font", expected: [["Interface", ["Appearance"]]] },
    { query: "push", expected: [["Interface", ["General"]]] },
    { query: "vibration", expected: [["Interface", ["Chat"]]] },
    { query: "haptics", expected: [["Interface", ["Chat"]]] },
    { query: "opening threads", expected: [["Interface", ["Chat"]]] },
    { query: "read aloud", expected: [["Interface", ["Voice"]]] },
    {
      query: "notifications",
      expected: [
        ["Connections", ["Environments"]],
        ["Interface", ["General"]],
      ],
    },
    { query: "system", expected: [["Interface", ["Appearance"]]] },
    { query: "dark mode", expected: [["Interface", ["Appearance"]]] },
    {
      query: "agents",
      expected: [["Agents", ["Provider accounts", "Usage"]]],
    },
    {
      query: "usage limits",
      expected: [
        ["Interface", ["Appearance"]],
        ["Agents", ["Usage"]],
      ],
    },
    { query: "cost", expected: [["Agents", ["Usage"]]] },
    { query: "tokens", expected: [["Agents", ["Usage"]]] },
    { query: "computers", expected: [["Connections", ["Environments"]]] },
    { query: "lock screen", expected: [["Connections", ["Environments"]]] },
    { query: "handoff", expected: [["Connections", ["Environments"]]] },
    { query: "delegation", expected: [["Connections", ["Environments"]]] },
    { query: "whitespace", expected: [["Developer tools", ["Diffs"]]] },
    { query: "collapse files", expected: [["Developer tools", ["Diffs"]]] },
    { query: "colorblind", expected: [["Developer tools", ["Diffs"]]] },
    {
      query: "diff colors",
      expected: [
        ["Interface", ["Appearance"]],
        ["Developer tools", ["Diffs"]],
      ],
    },
    // bottega: Fast worktree checkout moved from Labs to Worktrees → Advanced.
    { query: "fast worktree checkout", expected: [["Developer tools", ["Worktrees"]]] },
    { query: "clone cache", expected: [["Developer tools", ["Worktrees"]]] },
  ])("$query", ({ query, expected }) => {
    expect(visible(query)).toEqual(expected);
  });
});
