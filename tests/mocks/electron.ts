import { EventEmitter } from "node:events";
import os from "node:os";
import path from "node:path";

/** Stand-in for the `electron` module. `FIG_TEST_USERDATA` picks the userData folder. */
class FakeApp extends EventEmitter {
  getPath(name: string): string {
    return name === "userData"
      ? process.env.FIG_TEST_USERDATA ?? path.join(os.tmpdir(), "fig-linux-test")
      : os.tmpdir();
  }
  getVersion = () => "0.0.0-test";
}

export const app = new FakeApp();
export const ipcMain = Object.assign(new EventEmitter(), { handle: () => undefined });
export const net = { fetch: async () => new Response(null, { status: 500 }) };
export const session = {};
export const BrowserWindow = { fromBrowserView: () => null };
export const ipcRenderer = Object.assign(new EventEmitter(), { invoke: async () => true });
