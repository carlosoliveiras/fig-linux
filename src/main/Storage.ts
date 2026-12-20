import { app, ipcMain, IpcMainEvent } from "electron";
import * as path from "path";
import * as fs from "fs";

import { DEFAULT_SETTINGS } from "Utils/Main";

/**
 * This class has dual initialization: in main process and renderer process
 * For change the settings from renderer process the class use Ipc communication
 */
const SAVE_DELAY_MS = 300;

export class Storage {
  private filePath: string;
  public settings: Types.SettingsInterface;

  constructor() {
    this.filePath = path.join(app.getPath("userData"), "settings.json");

    this.load();
    this.registerEvents();
  }

  private load = (): void => {
    const saved: Partial<Types.SettingsInterface> = fs.existsSync(this.filePath)
      ? this.readSync()
      : {};
    // A copy: the live settings used to share nested objects with the defaults.
    const defaults = structuredClone(DEFAULT_SETTINGS);

    this.settings = {
      ...defaults,
      ...saved,
      mcp: {
        ...defaults.mcp,
        ...saved.mcp,
      },
      app: {
        ...defaults.app,
        ...saved.app,
      },
    };

    this.writeSync(this.settings);
  };
  private readSync = (): Types.SettingsInterface => {
    const content = fs.readFileSync(this.filePath).toString();

    let settings: Types.SettingsInterface;
    try {
      settings = JSON.parse(content);
    } catch (error) {
      // The logger reads settings, so it doesn't exist yet at this point.
      console.error("Parse settings.json file error, using the default settings: ", error);
      settings = DEFAULT_SETTINGS;
    }

    return settings;
  };
  // Written next to the target and renamed over it, so a crash mid-write
  // leaves the old file instead of a truncated one.
  private writeSync = (settings: Types.SettingsInterface): void => {
    const tmp = `${this.filePath}.tmp`;

    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
    fs.renameSync(tmp, this.filePath);
  };

  private saveTimer: NodeJS.Timeout | null = null;

  /**
   * Schedules a write. Calls made close together share one; the app used to
   * rewrite the whole file, synchronously, on every call. `flush()` writes now.
   */
  public save() {
    if (this.saveTimer) {
      return;
    }

    this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
    // A pending save must not keep the process alive; before-quit flushes it.
    this.saveTimer.unref();
  }

  /** Writes any pending change now. Safe to call with nothing pending. */
  public flush() {
    if (!this.saveTimer) {
      return;
    }

    clearTimeout(this.saveTimer);
    this.saveTimer = null;

    try {
      this.writeSync(this.settings);
    } catch (error) {
      console.error("Cannot write settings.json: ", error);
    }
  }

  public setFeatureFlags(_: IpcMainEvent, data: { featureFlags: Types.FeatureFlags }) {
    this.settings.app.featureFlags = {
      ...this.settings.app.featureFlags,
      ...data.featureFlags,
    };
  }
  public getSettings(event: IpcMainEvent) {
    event.returnValue = this.settings;
  }

  private registerEvents() {
    ipcMain.on("setFeatureFlags", this.setFeatureFlags.bind(this));
    ipcMain.on("getSettings", this.getSettings.bind(this));
    // Every way out of the app goes through before-quit.
    app.on("before-quit", () => this.flush());
  }
}

export const storage = new Storage();
