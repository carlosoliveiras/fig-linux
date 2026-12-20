import { app, ipcMain, IpcMainEvent } from "electron";
import Azip from "adm-zip";
import * as fs from "fs";
import * as path from "path";
import { dialogs } from "Main/Dialogs";
import { storage } from "Main/Storage";
import { logger } from "Main/Logger";

import { DEFAULT_THEME, TEST_THEME_ID, DOWNLOAD_ZIP_URI } from "Const";
import { keysToCamelCase, keysToKebabCase } from "Utils/Common";
import { mkPath, access, fetchBuffer } from "Utils/Main";
import ThemeValidator from "./ThemeValidator";

export default class ThemeManager {
  private creatorThemes: Map<string, Themes.Theme> = new Map();
  private themes: Map<string, Themes.Theme> = new Map();
  private creatorTheme: Themes.Theme;
  private themesDirectory: string;
  private creatorThemeDirectory: string;
  private creatorThemeFileName: string;
  // Every panel and settings view asks for the themes when it loads; the
  // repository only needs to be downloaded once per run.
  private repositorySync: Promise<void>;

  constructor(private validator: ThemeValidator) {
    const userData = app.getPath("userData");

    this.themesDirectory = path.resolve(userData, "Themes");
    this.creatorThemeDirectory = path.resolve(userData, "ThemeCreator");
    this.creatorThemeFileName = "theme.json";
    this.creatorTheme = {
      ...DEFAULT_THEME,
      id: TEST_THEME_ID,
    };

    this.registerEvents();
  }

  public async loadThemes() {
    // Both folders must exist: readdir rejects on a missing one, which on a
    // fresh install left the panel without any theme.
    await Promise.all([mkPath(this.themesDirectory), mkPath(this.creatorThemeDirectory)]);

    // Apply what is on disk right away. Waiting for the download below left the
    // panel and Settings unstyled until it finished (or forever, offline).
    await this.loadLocalThemes();

    const hadCurrentTheme = this.hasCurrentTheme();

    this.repositorySync ??= this.trySyncThemesFromRepository();
    await this.repositorySync;

    // Only the first call has something new to show after the download.
    if (this.repositorySynced) {
      this.repositorySynced = false;
      await this.loadLocalThemes(hadCurrentTheme);
    }
  }

  private repositorySynced = false;

  private hasCurrentTheme(): boolean {
    const id = storage.settings.theme.currentTheme;

    return (
      id === DEFAULT_THEME.id ||
      storage.settings.app.disableThemes ||
      this.themes.has(id) ||
      this.creatorThemes.has(id)
    );
  }

  /** Reads both theme folders and tells the windows. `keepCurrent`: do not re-emit the active theme. */
  private async loadLocalThemes(keepCurrent = false) {
    await Promise.all([
      this.loadFromDirectory(this.themes),
      this.loadFromDirectory(this.creatorThemes, this.creatorThemeDirectory),
    ]);

    app.emit("syncThemesEnd", [...this.themes.values()]);
    app.emit("loadCreatorThemes", [...this.creatorThemes.values()]);

    if (keepCurrent) {
      return;
    }

    const currentThemeId = storage.settings.theme.currentTheme;
    const disableThemes = storage.settings.app.disableThemes;

    let currentTheme =
      this.themes.get(currentThemeId) || this.creatorThemes.get(currentThemeId) || DEFAULT_THEME;

    if (currentThemeId === DEFAULT_THEME.id || disableThemes) {
      currentTheme = DEFAULT_THEME;
    }

    app.emit("loadCurrentTheme", currentTheme);
  }

  public async loadFromDirectory(outputMap: Map<string, Themes.Theme>, dir = this.themesDirectory) {
    const files = await fs.promises.readdir(dir);

    for (const fileName of files) {
      const fullFilePath = path.resolve(dir, fileName);
      const themeFile = await this.readThemeFile(fullFilePath);

      if (this.validator.isValidThemeFile(fullFilePath, themeFile)) {
        const theme = this.translatePaletteToKebabCase(themeFile);

        if (!theme.id) {
          theme.id = path.parse(fileName).name;

          await this.writeThemeFile(fullFilePath, theme);
        }

        outputMap.set(theme.id, theme);
      }
    }
  }

  public async loadCreatorTheme() {
    await mkPath(this.creatorThemeDirectory);

    const filePath = path.resolve(this.creatorThemeDirectory, this.creatorThemeFileName);

    if (!(await access(filePath))) {
      return;
    }

    const themeFile = await fs.promises.readFile(filePath);
    const rawTheme = JSON.parse(themeFile.toString()) as Themes.Theme;
    const theme = this.translatePaletteToCamelCase(rawTheme);

    if (!this.validator.isValidThemePalette(theme, filePath)) {
      return;
    }

    this.creatorTheme = {
      ...this.translatePaletteToKebabCase(theme),
      id: TEST_THEME_ID,
    };

    app.emit("loadCreatorTheme", this.creatorTheme);
  }

  public async saveCreatorTheme(theme: Themes.Theme): Promise<void> {
    await mkPath(this.creatorThemeDirectory);

    const filePath = path.resolve(this.creatorThemeDirectory, this.creatorThemeFileName);

    return this.writeThemeFile(filePath, theme);
  }

  // Offline or a bad response must not stop the local themes from loading.
  private async trySyncThemesFromRepository() {
    try {
      await this.syncThemesFromRepository();
      this.repositorySynced = true;
    } catch (error) {
      logger.error("Cannot sync themes from the repository: ", error);
    }
  }
  public async syncThemesFromRepository() {
    const zip = new Azip(await fetchBuffer(DOWNLOAD_ZIP_URI));

    for (const entry of zip.getEntries()) {
      if (/\.json/.test(entry.entryName) && !entry.isDirectory) {
        const themeJson = entry.getData().toString("utf8");
        const themeFileName = path.parse(entry.entryName).base;
        const filePath = path.resolve(this.themesDirectory, themeFileName);

        try {
          const themeData = JSON.parse(themeJson) as Themes.Theme;
          const themeId = path.parse(filePath).name;
          const theme: Themes.Theme = {
            ...this.translatePaletteToKebabCase(themeData),
            id: themeId,
          };

          await this.writeThemeFile(filePath, theme);
        } catch (error) {
          logger.error("Cannot parse JSON file: ", filePath, error);
        }
      }
    }
  }

  private async removeCreatorTheme(_: IpcMainEvent, themeId: string): Promise<void> {
    const themeName = `${themeId}.json`;
    const filepath = path.resolve(this.creatorThemeDirectory, themeName);

    this.creatorThemes.delete(themeId);

    app.emit("loadCreatorThemes", [...this.creatorThemes.values()]);

    return fs.promises.unlink(filepath);
  }
  private async addCreatorTheme(_: IpcMainEvent, theme: Themes.Theme): Promise<void> {
    const themeData = this.translatePaletteToCamelCase(theme);

    if (!this.validator.isValidThemePalette(themeData)) {
      return;
    }

    delete themeData.id;

    const themeId = theme.name.replace(/\s/g, "_");
    const themeName = `${themeId}.json`;
    const filepath = path.resolve(this.creatorThemeDirectory, themeName);

    this.creatorThemes.set(themeId, {
      ...theme,
      id: themeId,
    });

    app.emit("loadCreatorThemes", [...this.creatorThemes.values()]);

    return this.writeThemeFile(filepath, themeData);
  }
  private async exportCreatorTheme(_: IpcMainEvent, theme: Themes.Theme): Promise<void> {
    const themeData = this.translatePaletteToCamelCase(theme);

    if (!this.validator.isValidThemePalette(themeData)) {
      return;
    }

    delete themeData.id;

    const themeName = `${theme.name.replace(/\s/g, "_")}.json`;
    const lastDir = storage.settings.app.exportDir;
    const dir = lastDir ? `${lastDir}/${themeName}` : themeName;

    const filePath = await dialogs.showSaveDialog({
      title: "Choose theme export directory location",
      defaultPath: dir,
    });
    if (!filePath) {
      return;
    }

    return this.writeThemeFile(filePath, themeData);
  }
  private async readThemeFile(filePath: string): Promise<Themes.Theme> {
    const buffer = await fs.promises.readFile(filePath);
    const fileText = buffer.toString();

    return JSON.parse(fileText);
  }
  private async writeThemeFile(filePath: string, theme: Themes.Theme): Promise<void> {
    return fs.promises.writeFile(filePath, JSON.stringify(this.translatePaletteToCamelCase(theme)));
  }
  private translatePaletteToCamelCase(themeFile: Themes.Theme): Themes.Theme {
    return {
      id: themeFile.id,
      name: themeFile.name,
      author: themeFile.author,
      palette: keysToCamelCase(themeFile.palette),
    };
  }
  private translatePaletteToKebabCase(themeFile: Themes.Theme): Themes.Theme {
    return {
      id: themeFile.id,
      name: themeFile.name,
      author: themeFile.author,
      palette: keysToKebabCase(themeFile.palette),
    };
  }

  private async syncThemes(_: IpcMainEvent) {
    logger.debug("Sync themes start");

    await this.trySyncThemesFromRepository();
    await this.loadFromDirectory(this.themes);

    app.emit("syncThemesEnd", [...this.themes.values()]);

    logger.debug("Sync themes end");
  }
  private async handlerSaveCreatorTheme(_: IpcMainEvent, theme: Themes.Theme) {
    this.saveCreatorTheme(theme);
    this.creatorTheme = theme;
  }
  private async reloadCurrentTheme() {
    const currentThemeId = storage.settings.theme.currentTheme;
    let theme =
      this.themes.get(currentThemeId) ?? this.creatorThemes.get(currentThemeId) ?? DEFAULT_THEME;
    const disableThemes = storage.settings.app.disableThemes;

    if (disableThemes) {
      theme = DEFAULT_THEME;
    }

    app.emit("loadCurrentTheme", theme);
  }

  private registerEvents() {
    ipcMain.on("syncThemes", this.syncThemes.bind(this));
    ipcMain.on("saveCreatorTheme", this.handlerSaveCreatorTheme.bind(this));
    ipcMain.on("themeCreatorAddTheme", this.addCreatorTheme.bind(this));
    ipcMain.on("themeCreatorRemoveTheme", this.removeCreatorTheme.bind(this));
    ipcMain.on("themeCreatorExportTheme", this.exportCreatorTheme.bind(this));

    app.on("reloadCurrentTheme", this.reloadCurrentTheme.bind(this));
  }
}
