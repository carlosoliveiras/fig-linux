import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dir: string;

async function loadStorage() {
  vi.resetModules();
  process.env.FIG_TEST_USERDATA = dir;

  return (await import("Main/Storage")).storage;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fig-storage-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("Storage", () => {
  it("writes the defaults on first run, including the mcp block", async () => {
    const storage = await loadStorage();
    const file = JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8"));

    expect(storage.settings.mcp?.serverPort).toBe(3845);
    expect(file.mcp.enableWriteTools).toBe(false);
  });

  it("keeps saved values and fills what is missing", async () => {
    fs.writeFileSync(
      path.join(dir, "settings.json"),
      JSON.stringify({
        theme: { currentTheme: "Nord" },
        app: { panelHeight: 55 },
        mcp: { serverPort: 4000 },
      }),
    );
    const storage = await loadStorage();

    expect(storage.settings.theme.currentTheme).toBe("Nord");
    expect(storage.settings.app.panelHeight).toBe(55);
    expect(storage.settings.app.saveLastOpenedTabs).toBe(true);
    expect(storage.settings.mcp).toMatchObject({ serverPort: 4000, enableWriteTools: false });
  });

  it("falls back to the defaults when the file is corrupted", async () => {
    fs.writeFileSync(path.join(dir, "settings.json"), "{ not json");
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const storage = await loadStorage();

    expect(storage.settings.mcp?.serverPort).toBe(3845);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it("save() is deferred and flush() writes it", async () => {
    const storage = await loadStorage();
    const read = () => JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8"));

    storage.settings.app.panelHeight = 61;
    storage.save();
    expect(read().app.panelHeight).not.toBe(61);

    storage.flush();
    expect(read().app.panelHeight).toBe(61);
    expect(fs.existsSync(path.join(dir, "settings.json.tmp"))).toBe(false);
  });

  it("groups calls made close together into one deferred write", async () => {
    vi.useFakeTimers();
    try {
      const storage = await loadStorage();
      const read = () => JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8"));

      storage.settings.app.panelHeight = 70;
      storage.save();
      storage.settings.app.panelHeight = 71;
      storage.save();
      expect(read().app.panelHeight).not.toBe(71);

      await vi.advanceTimersByTimeAsync(500);
      expect(read().app.panelHeight).toBe(71);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flush() with nothing pending leaves the file alone", async () => {
    const storage = await loadStorage();
    const file = path.join(dir, "settings.json");

    fs.writeFileSync(file, '{"edited":"outside"}');
    storage.flush();

    expect(fs.readFileSync(file, "utf8")).toBe('{"edited":"outside"}');
  });

  it("writes on before-quit", async () => {
    const storage = await loadStorage();
    const { app } = await import("electron");

    storage.settings.app.panelHeight = 80;
    storage.save();
    app.emit("before-quit");

    expect(
      JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8")).app.panelHeight,
    ).toBe(80);
  });
});
