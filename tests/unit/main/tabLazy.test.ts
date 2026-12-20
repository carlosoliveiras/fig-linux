import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("Main/Logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("Main/Storage", () => ({ storage: { settings: { theme: {}, app: {} } } }));
vi.mock("Utils/Main", () => ({
  preloadScriptPathDev: "",
  preloadScriptPathProd: "",
  Listeners: class {
    on() {}
    removeAll() {}
  },
}));
vi.mock("../../../src/main/Ui/MainTab", () => ({
  default: class {
    id = 1000;
    setUserId() {}
  },
}));
vi.mock("../../../src/main/Ui/CommunityTab", () => ({ default: class {} }));

import Tab from "../../../src/main/Ui/Tab";
import TabManager from "../../../src/main/Ui/TabManager";

const URL_A = "https://www.figma.com/design/AbCdEfGhIjKl/A";
const loaded = (tab: Tab) => (tab.view.webContents as unknown as { loaded: string[] }).loaded;

describe("Tab deferred loading", () => {
  let tab: Tab;

  beforeEach(() => {
    tab = new Tab(1);
  });

  it("loads right away by default", () => {
    tab.loadUrl(URL_A);

    expect(loaded(tab)).toEqual([URL_A]);
    expect(tab.isPending).toBe(false);
  });

  it("keeps a deferred tab blank but reports its URL", () => {
    tab.loadUrl(URL_A, true);

    expect(loaded(tab)).toEqual([]);
    expect(tab.isPending).toBe(true);
    expect(tab.getUrl()).toBe(URL_A);
    expect(tab.url).toBe(URL_A);
  });

  it("activate() loads once and is a no-op afterwards", () => {
    tab.loadUrl(URL_A, true);
    tab.activate();
    tab.activate();

    expect(loaded(tab)).toEqual([URL_A]);
    expect(tab.isPending).toBe(false);
  });

  it("activate() on a tab that already loaded does nothing", () => {
    tab.loadUrl(URL_A);
    tab.activate();

    expect(loaded(tab)).toEqual([URL_A]);
  });
});

describe("TabManager deferred tabs", () => {
  it("adds deferred tabs without loading them and loads one on reload", () => {
    const manager = new TabManager(1);
    const a = manager.addTab(URL_A, "A", true);
    const b = manager.addTab(`${URL_A}b`, "B", true);

    expect(loaded(a)).toEqual([]);
    expect(loaded(b)).toEqual([]);
    expect(manager.getAll().size).toBe(2);
    expect(manager.getByPath("/design/AbCdEfGhIjKl/A")?.id).toBe(a.id);

    manager.reloadTab(a.id);
    expect(loaded(a)).toEqual([URL_A]);
    expect(loaded(b)).toEqual([]);

    manager.reloadTab(a.id);
    expect(loaded(a)).toEqual([URL_A, "reload"]);
  });
});
