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
    rows: [{ id: "SettingsEnvironmentSourceControl", label: "Source control & issues" }],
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
    { query: "   ", expected: visible("") },
    { query: "appear", expected: [["Interface", ["Appearance"]]] },
    { query: "KEYBOARD", expected: [["Interface", ["Keyboard"]]] },
    { query: "color scheme", expected: [["Interface", ["Appearance"]]] },
    { query: "inbox first", expected: [["Interface", ["Appearance"]]] },
    { query: "project folders", expected: [["Interface", ["Appearance"]]] },
    { query: "project grouping", expected: [["Interface", ["Appearance"]]] },
    { query: "Interface font", expected: [["Interface", ["Appearance"]]] },
    { query: "Monospace font", expected: [["Interface", ["Appearance"]]] },
    { query: "push", expected: [["Interface", ["General"]]] },
    { query: "vibration", expected: [["Interface", ["Chat"]]] },
    { query: "haptics", expected: [["Interface", ["Chat"]]] },
    {
      query: "notifications",
      expected: [
        ["Connections", ["Environments"]],
        ["Interface", ["General"]],
      ],
    },
    { query: "system", expected: [["Interface", ["Appearance"]]] },
    { query: "dark mode", expected: [["Interface", ["Appearance"]]] },
    { query: "microphone", expected: [["Interface", ["Voice"]]] },
    { query: "agent credits", expected: [["Developer tools", ["Source control & issues"]]] },
    {
      query: "agents",
      expected: [["Agents", ["Provider accounts", "Usage"]]],
    },
    {
      query: "accounts",
      expected: [["Agents", ["Provider accounts"]]],
    },
    { query: "usage", expected: [["Agents", ["Usage"]]] },
    { query: "usage limits", expected: [["Agents", ["Usage"]]] },
    { query: "cost", expected: [["Agents", ["Usage"]]] },
    { query: "tokens", expected: [["Agents", ["Usage"]]] },
    { query: "pin", expected: [["Code", ["Projects"]]] },
    { query: "pin project", expected: [["Code", ["Projects"]]] },
    { query: "pinned projects", expected: [["Code", ["Projects"]]] },
    { query: "computers", expected: [["Connections", ["Environments"]]] },
    { query: "lock screen", expected: [["Connections", ["Environments"]]] },
    { query: "zzzz", expected: [] },
  ])("$query", ({ query, expected }) => {
    expect(visible(query)).toEqual(expected);
  });

  it("drops sections that start empty", () => {
    expect(filterSettingsSections([{ rows: [] }, ...SECTIONS], "").length).toBe(SECTIONS.length);
  });
});
