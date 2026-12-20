import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PALETTE, DEFAULT_THEME } from "Const";
import { keysToCamelCase } from "Utils/Common";

const state = vi.hoisted(() => ({
  settings: { theme: { currentTheme: "0" }, app: { disableThemes: false } },
  fetch: (async () => Buffer.alloc(0)) as () => Promise<Buffer>,
}));

vi.mock("Main/Storage", () => ({ storage: state }));
vi.mock("Main/Logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("Main/Dialogs", () => ({ dialogs: {} }));
vi.mock("Utils/Main", async () => {
  const fsp = await import("node:fs/promises");

  return {
    mkPath: (p: string) => fsp.mkdir(p, { recursive: true }),
    access: (p: string) =>
      fsp.access(p).then(
        () => true,
        () => false,
      ),
    fetchBuffer: () => state.fetch(),
  };
});

import { app } from "electron";
import ThemeManager from "Main/Ui/ThemeManager";
import ThemeValidator from "Main/Ui/ThemeManager/ThemeValidator";

let dir: string;

const palette = (over: Record<string, string> = {}) => ({
  ...keysToCamelCase(DEFAULT_PALETTE),
  ...over,
});
const writeTheme = (folder: string, file: string, name: string) => {
  fs.mkdirSync(path.join(dir, folder), { recursive: true });
  fs.writeFileSync(
    path.join(dir, folder, file),
    JSON.stringify({ name, author: "t", id: name, palette: palette({ bgPanel: "#101010" }) }),
  );
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fig-themes-"));
  process.env.FIG_TEST_USERDATA = dir;
  state.settings = { theme: { currentTheme: "0" }, app: { disableThemes: false } };
  state.fetch = async () => Buffer.alloc(0);
  app.removeAllListeners();
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("ThemeManager.loadThemes", () => {
  it("creates both theme folders on a fresh install", async () => {
    await new ThemeManager(new ThemeValidator()).loadThemes();

    expect(fs.existsSync(path.join(dir, "Themes"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "ThemeCreator"))).toBe(true);
  });

  it("applies the saved theme before the download finishes", async () => {
    writeTheme("Themes", "Nord.json", "Nord");
    state.settings.theme.currentTheme = "Nord";
    const applied: string[] = [];
    app.on("loadCurrentTheme", (t: { id: string }) => applied.push(t.id));
    let release!: () => void;
    state.fetch = () =>
      new Promise<Buffer>((_, reject) => (release = () => reject(new Error("offline"))));

    const loading = new ThemeManager(new ThemeValidator()).loadThemes();
    await vi.waitFor(() => expect(applied).toEqual(["Nord"]));

    release();
    await loading;
    expect(applied).toEqual(["Nord"]);
  });

  it("uses the default theme when the saved one is gone, and when themes are disabled", async () => {
    const applied: string[] = [];
    app.on("loadCurrentTheme", (t: { id: string }) => applied.push(t.id));

    state.settings.theme.currentTheme = "Missing";
    await new ThemeManager(new ThemeValidator()).loadThemes();
    expect(applied.at(-1)).toBe(DEFAULT_THEME.id);

    writeTheme("Themes", "Nord.json", "Nord");
    state.settings = { theme: { currentTheme: "Nord" }, app: { disableThemes: true } };
    await new ThemeManager(new ThemeValidator()).loadThemes();
    expect(applied.at(-1)).toBe(DEFAULT_THEME.id);
  });

  it("keeps working when the download fails", async () => {
    state.fetch = async () => {
      throw new Error("offline");
    };
    const lists: number[] = [];
    app.on("syncThemesEnd", (themes: unknown[]) => lists.push(themes.length));
    writeTheme("Themes", "Nord.json", "Nord");

    await expect(new ThemeManager(new ThemeValidator()).loadThemes()).resolves.toBeUndefined();
    expect(lists[0]).toBe(1);
  });
});

describe("ThemeValidator", () => {
  const validator = new ThemeValidator();

  it("accepts a full palette and rejects missing fields or bad colors", () => {
    const good = { name: "x", author: "a", palette: palette() } as never;
    expect(validator.isValidThemePalette(good)).toBe(true);

    const missing = { name: "x", author: "a", palette: { text: "#ffffff" } } as never;
    expect(validator.isValidThemePalette(missing)).toBe(false);

    const bad = { name: "x", author: "a", palette: palette({ bgPanel: "white" }) } as never;
    expect(validator.isValidThemePalette(bad)).toBe(false);
  });

  it("requires the .json extension, author and name", () => {
    const theme = { name: "x", author: "a", palette: palette() } as never;
    expect(validator.isValidThemeFile("a.json", theme)).toBe(true);
    expect(validator.isValidThemeFile("a.txt", theme)).toBe(false);
    expect(validator.isValidThemeFile("a.json", { name: "x", palette: palette() } as never)).toBe(
      false,
    );
  });
});
