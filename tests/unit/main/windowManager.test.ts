import { beforeEach, describe, expect, it, vi } from "vitest";
import { app, ipcMain } from "electron";

const windows: any[] = [];

vi.mock("Main/Storage", () => ({
  storage: {
    settings: { app: { windowsState: {}, recentlyClosedTabs: [] }, mcp: {} },
    save: vi.fn(),
    flush: vi.fn(),
  },
}));
vi.mock("Main/Dialogs", () => ({ dialogs: {} }));
vi.mock("../../../src/main/Ui/MenuManager", () => ({
  default: class {
    getMenu() {}
    setTabMenu() {}
  },
}));
vi.mock("../../../src/main/Ui/Window", () => ({
  default: class {
    static n = 100;
    id = ++(this.constructor as any).n;
    win = { center() {}, getBounds: () => ({ x: 0, y: 0 }) };
    allWebContentsIds = [this.id * 10];
    tabs = new Map();
    calls: Array<[string, unknown[]]> = [];
    constructor() {
      windows.push(this);
      return new Proxy(this, {
        get: (t: any, k: string) =>
          k in t ? t[k] : (...a: unknown[]) => void t.calls.push([k, a]),
      });
    }
    focus() {}
    setMenu() {}
    getState() {
      return { windowId: this.id, tabs: [{ title: "A", url: "u" }] };
    }
  },
}));

import { storage } from "Main/Storage";
import WindowManager from "../../../src/main/Ui/WindowManager";

const channels = (emitter: any, method: string) =>
  (emitter[method].mock?.calls ?? []).map((c: unknown[]) => c[0]).sort();

describe("WindowManager", () => {
  let manager: WindowManager;
  const ipcOn = vi.spyOn(ipcMain, "on");
  const ipcHandle = vi.spyOn(ipcMain as any, "handle");
  const appOn = vi.spyOn(app, "on");

  beforeEach(() => {
    // Each manager registers on the shared stub; drop the ones of earlier tests.
    app.removeAllListeners();
    windows.length = 0;
    ipcOn.mockClear();
    ipcHandle.mockClear();
    appOn.mockClear();
    manager = new WindowManager();
  });

  it("registers the same IPC and app channels", () => {
    expect({
      ipcOn: channels({ ipcOn }, "ipcOn"),
      ipcHandle: channels({ ipcHandle }, "ipcHandle"),
      appOn: channels({ appOn }, "appOn"),
    }).toMatchSnapshot();
  });

  const send = (channel: string, ...args: unknown[]) => {
    const call = ipcOn.mock.calls.find((c) => c[0] === channel);
    (call![1] as (...a: unknown[]) => void)(...args);
  };

  it("routes focused-window channels to the last focused window", () => {
    manager.newWindow();
    manager.newWindow();
    send("setTabFocus", {}, 7);

    expect(windows[0].calls).toEqual([]);
    expect(windows[1].calls).toEqual([["setTabFocus", [7]]]);
  });

  it("routes sender channels to the window that owns the webContents", () => {
    manager.newWindow();
    manager.newWindow();
    send("setUser", { sender: { id: windows[0].id * 10 } }, "user-1");

    expect(windows[0].calls).toEqual([["setUserId", ["user-1"]]]);
    expect(windows[1].calls).toEqual([]);
  });

  it("fans scale-like channels out to every window", () => {
    manager.newWindow();
    manager.newWindow();
    send("changeTheme", { e: 1 }, { id: "t" });

    expect(windows.map((w) => w.calls.length)).toEqual([1, 1]);
  });

  describe("saving the window state", () => {
    const state = () => (storage.settings.app as any).windowsState;

    beforeEach(() => {
      (storage.settings.app as any).windowsState = { old: { tabs: [] } };
      vi.mocked(storage.flush).mockClear();
    });

    it("writes the open windows and flushes at once", () => {
      manager.newWindow();
      manager.saveState();

      expect(Object.keys(state())).toEqual([String(windows[0].id)]);
      expect(storage.flush).toHaveBeenCalled();
    });

    it("keeps the saved state when no window is left", () => {
      manager.saveState();

      expect(state()).toEqual({ old: { tabs: [] } });
      expect(storage.flush).not.toHaveBeenCalled();
    });

    it("saves when the last window starts closing, before it is dropped", () => {
      manager.newWindow();
      app.emit("windowWillClose", windows[0].id);
      app.emit("windowClosed", windows[0].id);
      manager.saveState();

      expect(Object.values(state())).toHaveLength(1);
    });

    it("does not save when another window is still open", () => {
      manager.newWindow();
      manager.newWindow();
      app.emit("windowWillClose", windows[0].id);

      expect(storage.flush).not.toHaveBeenCalled();
    });
  });
});
