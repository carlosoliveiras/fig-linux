import { app, ipcMain, IpcMainEvent } from "electron";

import Window from "./Window";
import Tab from "./Tab";
import MenuManager from "./MenuManager";
import TabsController from "./TabsController";
import { registerExportIpc } from "./ExportIpc";
import { registerStatelessIpc } from "./StatelessIpc";
import { storage } from "Main/Storage";
import { DEFAULT_WIN_OPTIONS, HOMEPAGE, RECENT_FILES } from "Const";
import { normalizeUrl, isAppAuthRedeem, parseURL } from "Utils/Common";

export default class WindowManager {
  private menuManager: MenuManager;

  private lastFocusedwindowId: number;
  private windows: Map<number, Window> = new Map();
  private tabs: TabsController;

  constructor() {
    this.menuManager = new MenuManager();

    this.tabs = new TabsController({
      target: (windowId) => this.target(windowId),
      windowOf: (id) => this.getWindowByWebContentsId(id),
    });
    this.registerEvents();
  }

  public get closedTabsForMenu() {
    return this.tabs.closedTabsForMenu;
  }

  public getLastFocusedWindow(): Window | undefined {
    return this.windows.get(this.lastFocusedwindowId);
  }
  /** `windowId` from the menu, or the window that has focus when it is empty. */
  private target(windowId?: number): Window | undefined {
    return this.windows.get(windowId || this.lastFocusedwindowId);
  }
  /** The open tab whose URL shows `fileKey`, in any window. */
  public findFileTab(
    fileKey: string,
    matches: (url: string, key: string) => boolean,
  ): Tab | undefined {
    for (const win of this.windows.values()) {
      for (const tab of win.tabs.values()) {
        if (matches(tab.getUrl(), fileKey)) return tab;
      }
    }
    return undefined;
  }

  public openUrl(url: string): void {
    const window = this.windows.get(this.lastFocusedwindowId);
    window.openUrl(url);
  }

  public newWindowFromMenu() {
    this.newWindow();
  }
  public newWindow(windowState: Types.WindowState = DEFAULT_WIN_OPTIONS) {
    const menu = this.menuManager.getMenu({
      recentClosedTabsMenuData: this.closedTabsForMenu,
      actionCheckedState: {
        "close-tab": false,
      },
    });
    const window = new Window(windowState);

    if (windowState.x === -1 || windowState.y === -1) {
      window.win.center();
      const bounds = window.win.getBounds();
      windowState.x = bounds.x;
      windowState.y = bounds.y;
    }

    this.lastFocusedwindowId = window.id;
    this.windows.set(window.id, window);

    window.focus();
    window.setMenu(menu);
  }
  public restoreState() {
    if (
      !storage.settings.app.windowsState ||
      Object.keys(storage.settings.app.windowsState).length === 0
    ) {
      this.newWindow();
      return;
    }

    const windowsStates = Object.values(storage.settings.app.windowsState);

    for (const state of windowsStates) {
      this.newWindow(state);
    }
  }

  public sendWindowBoundsToTabs(windowId: number) {
    for (const [id, window] of this.windows) {
      if (id === windowId) {
        window.updateTabsBounds();
      }
    }
  }
  public closeTabOnAllWindows() {
    for (const [_, window] of this.windows) {
      window.closeAllTab(null);
    }
  }
  public loadLoginPageAllWindows() {
    for (const [_, window] of this.windows) {
      window.loadLoginPageAllWindows();
    }
  }
  public tryHandleAppAuthRedeemUrl = (url: string): boolean => {
    if (isAppAuthRedeem(url)) {
      const parsedUrl = parseURL(normalizeUrl(url));

      const secret = parsedUrl.searchParams.get("g_secret");
      if (secret) {
        for (const [_, window] of this.windows) {
          window.redeemAppAuth(secret);
          setTimeout(() => {
            window.loadUrlMainTab(RECENT_FILES);
          }, 1000);
        }
        return true;
      }

      return true;
    }

    return false;
  };

  public focusLastWindow() {
    // Also runs in a second instance that is about to quit and has no windows.
    this.windows.get(this.lastFocusedwindowId)?.focus();
  }
  public saveState() {
    // By then every window has closed and been dropped from the map; writing
    // now would replace the saved tabs with an empty list.
    if (this.windows.size === 0) {
      return;
    }

    storage.settings.app.windowsState = {};

    for (const [_, window] of this.windows) {
      const { windowId, ...state } = window.getState();

      storage.settings.app.windowsState[windowId] = state;
    }

    // Written now: this can run while the app is already quitting.
    storage.save();
    storage.flush();
  }

  private closeCurrentWindowFromMenu(windowId: number) {
    this.windowClose(windowId);
  }
  private toggleCurrentWindowFullscreen(event: IpcMainEvent) {
    const window = this.getWindowByWebContentsId(event.sender.id || this.lastFocusedwindowId);

    window.toggleFullScreen();
  }
  private toggleCurrentWindowFullscreenFromMenu(windowId: number) {
    const window = this.target(windowId);

    window.toggleFullScreen();
  }
  private setUser(event: IpcMainEvent, userId: string) {
    const window = this.getWindowByWebContentsId(event.sender.id);

    window.setUserId(userId);
  }
  private setInitialOptions(event: IpcMainEvent, data: WebApi.SetInitOptions) {
    const window = this.getWindowByWebContentsId(event.sender.id);

    window.setUserId(data.userId);
  }
  private finishAppAuth(event: IpcMainEvent, data: { redirectURL: string }) {
    const url = `${HOMEPAGE}${data.redirectURL}`;
    const window = this.getWindowByWebContentsId(event.sender.id);

    this.handleUrl(url);
    this.reloadAllWindows();
    this.tryHandleAppAuthRedeemUrl(data.redirectURL);

    setTimeout(() => {
      window.loadUrlMainTab(url);
    }, 100);
  }

  private getWindowByWebContentsId(webContentsId: number): Window | undefined {
    for (const [_, window] of this.windows) {
      if (window.allWebContentsIds.includes(webContentsId)) {
        return window;
      }
    }
  }
  private reloadAllWindows() {
    for (const [_, window] of this.windows) {
      window.reload();
    }
  }
  private windowFocus(windowId: number) {
    this.lastFocusedwindowId = windowId;
  }
  private handlerWindowClose(_: IpcMainEvent, tabs: Types.TabFront[]) {
    this.sortTabs(this.lastFocusedwindowId, tabs);
    this.windowClose(this.lastFocusedwindowId);
  }
  private sortTabs(windowId: number, tabs: Types.TabFront[]) {
    const window = this.windows.get(windowId);

    window.sortTabs(tabs);
  }

  private windowClose(windowId: number) {
    this.windows.get(windowId)?.close();
  }
  private windowClosed(windowId: number) {
    this.windows.delete(windowId);

    // Most handlers act on the last focused window; don't leave it pointing at
    // a closed one until another window happens to get focus.
    if (this.lastFocusedwindowId === windowId && this.windows.size > 0) {
      this.lastFocusedwindowId = [...this.windows.keys()].pop();
    }

    if (this.windows.size === 0) {
      app.emit("quitApp");
    }
  }
  private openTabMenuHandler(_: IpcMainEvent, tabId: number) {
    const window = this.windows.get(this.lastFocusedwindowId);
    const tabInfo = window.getTabInfo(tabId);

    this.menuManager.openTabMenuHandler(window.win, tabId, tabInfo.url);
  }
  private openMainTabMenuHandler(_: IpcMainEvent) {
    const window = this.windows.get(this.lastFocusedwindowId);
    const mainTabInfo = window.mainTabInfo;

    this.menuManager.openMainTabMenuHandler(window.win, mainTabInfo.id, mainTabInfo.url);
  }
  private openCommunityTabMenuHandler(_: IpcMainEvent) {
    const window = this.windows.get(this.lastFocusedwindowId);
    const communityTabInfo = window.communityTabInfo;

    this.menuManager.openCommunityTabMenuHandler(
      window.win,
      communityTabInfo.id,
      communityTabInfo.url,
    );
  }
  private needUpdateMenu(
    windowId: number,
    tabId?: number,
    actionCheckedState: { [key: string]: boolean } = {},
  ) {
    const window = this.target(windowId);
    let state: Menu.State = {
      recentClosedTabsMenuData: this.closedTabsForMenu,
      actionCheckedState,
    };

    if (tabId) {
      const tabMenuState = this.menuManager.getTabMenu(tabId);
      state = {
        ...state,
        ...tabMenuState,
        actionCheckedState: {
          ...(state?.actionCheckedState ?? {}),
          ...(tabMenuState?.actionCheckedState ?? {}),
          "close-tab": true,
        },
      };
    }

    // Figma sends updateFullscreenMenuState on every UI change; rebuilding the
    // whole menu is only needed when its content changed.
    const stateKey = JSON.stringify(state);
    if (window.menuStateKey === stateKey) {
      return;
    }

    window.setMenu(this.menuManager.getMenu(state), stateKey);
  }
  private async createFile(_: IpcMainEvent, args: WebApi.CreateFile) {
    const window = this.windows.get(this.lastFocusedwindowId);

    return window.createFile(args);
  }
  private updatePanelScale(event: IpcMainEvent, scale: number) {
    for (const [_, window] of this.windows) {
      window.updatePanelScale(event, scale);
    }
  }
  private updateFigmaUiScale(event: IpcMainEvent, scale: number) {
    for (const [_, window] of this.windows) {
      window.updateFigmaUiScale(event, scale);
    }
  }

  public closeSettingsView(_: IpcMainEvent, settings: Types.SettingsInterface) {
    const window = this.windows.get(this.lastFocusedwindowId);

    if (storage.settings.app.enableColorSpaceSrgb !== settings.app.enableColorSpaceSrgb) {
      app.emit("enableColorSpaceSrgbWasChanged", true);
    }
    if (storage.settings.app.disableThemes !== settings.app.disableThemes) {
      app.emit("disableThemesChanged", true);
    }
    if (
      JSON.stringify(storage.settings.app.commandSwitches) !==
      JSON.stringify(settings.app.commandSwitches)
    ) {
      app.emit("chromiumFlagsChanged", true);
    }

    // The token is owned by the main process; the settings page never edits it.
    const authToken = storage.settings.mcp?.authToken;
    settings.mcp = { ...settings.mcp, authToken };
    const mcpChanged = JSON.stringify(storage.settings.mcp) !== JSON.stringify(settings.mcp);

    storage.settings = settings;
    storage.save();

    if (mcpChanged) {
      app.emit("mcpSettingsChanged");
    }

    // Panels read their settings (tab scale, new project button) from loadSettings.
    for (const [_, win] of this.windows) {
      win.sendSettingsToPanel();
    }

    window.closeSettingsView();
  }
  private handleUrl(path: string) {
    const window = this.windows.get(this.lastFocusedwindowId);

    window.handleUrl(path);
  }
  private handlePluginManageAction() {
    this.target().handlePluginManageAction("manage");
  }
  private handlePluginMenuAction(windowId: number, pluginMenuAction: Menu.MenuAction) {
    const window = this.windows.get(windowId ?? this.lastFocusedwindowId);

    window.handlePluginMenuAction(pluginMenuAction);
  }
  private toggleSettingsDevTools(windowId: number) {
    const window = this.target(windowId);

    window.toggleSettingsDevTools();
  }
  private toggleCurrentTabDevTools(windowId: number) {
    const window = this.target(windowId);

    window.toggleCurrentTabDevTools();
  }
  private toggleCurrentWindowDevTools(windowId: number) {
    const window = this.target(windowId);

    window.toggleDevTools();
  }
  private updateFullscreenMenuState(event: IpcMainEvent, state: Menu.State) {
    // event.sender.id - it's id of a tab's webContent
    const tabId = event.sender.id;
    const window = this.getWindowByWebContentsId(tabId);

    this.menuManager.setTabMenu(tabId, state);

    this.needUpdateMenu(window.id, tabId);
  }
  private toggleThemeCreatorPreviewMask() {
    this.target().toggleThemeCreatorPreviewMask();
  }

  private changeTheme(event: IpcMainEvent, theme: Themes.Theme) {
    for (const [_, window] of this.windows) {
      window.changeTheme(event, theme);
    }
  }
  private handleFrontReady(event: IpcMainEvent) {
    const window = this.getWindowByWebContentsId(event.sender.id);

    window.handleFrontReady();
  }
  private openMainMenuHandler(event: IpcMainEvent) {
    const window = this.getWindowByWebContentsId(event.sender.id);
    const width = window.getBounds().width;

    this.menuManager.openMainMenuHandler(
      width,
      window.win,
      window.menu,
      window.openMainMenuCloseHandler.bind(window),
    );
  }
  private openSettingsView() {
    this.target().openSettingsView();
  }
  private windowMinimize(event: IpcMainEvent) {
    const window = this.getWindowByWebContentsId(event.sender.id);

    window.windowMinimize(event);
  }
  private windowMaimize(event: IpcMainEvent) {
    const window = this.getWindowByWebContentsId(event.sender.id);

    window.windowMaimize(event);
  }
  private setLoading(event: IpcMainEvent, args: WebApi.SetLoading) {
    const window = this.getWindowByWebContentsId(event.sender.id);

    window.setLoading(event, args);
  }

  private registerEvents() {
    registerExportIpc();
    registerStatelessIpc();
    ipcMain.handle("updatePanelScale", this.updatePanelScale.bind(this));
    ipcMain.handle("updateFigmaUiScale", this.updateFigmaUiScale.bind(this));
    ipcMain.handle("createFile", this.createFile.bind(this));

    ipcMain.on("setInitialOptions", this.setInitialOptions.bind(this));
    ipcMain.on("setUser", this.setUser.bind(this));
    ipcMain.on("finishAppAuth", this.finishAppAuth.bind(this));
    ipcMain.on("windowClose", this.handlerWindowClose.bind(this));
    ipcMain.on("openTabMenu", this.openTabMenuHandler.bind(this));
    ipcMain.on("openMainTabMenu", this.openMainTabMenuHandler.bind(this));
    ipcMain.on("openCommunityTabMenu", this.openCommunityTabMenuHandler.bind(this));
    ipcMain.on("closeSettingsView", this.closeSettingsView.bind(this));
    ipcMain.on("toggleThemeCreatorPreviewMask", this.toggleThemeCreatorPreviewMask.bind(this));
    ipcMain.on("openMainMenu", this.openMainMenuHandler.bind(this));
    ipcMain.on("changeTheme", this.changeTheme.bind(this));
    ipcMain.on("frontReady", this.handleFrontReady.bind(this));
    ipcMain.on("updateFullscreenMenuState", this.updateFullscreenMenuState.bind(this));
    ipcMain.on("windowMinimize", this.windowMinimize.bind(this));
    ipcMain.on("windowMaximize", this.windowMaimize.bind(this));
    ipcMain.on("setLoading", this.setLoading.bind(this));
    ipcMain.on("toggleCurrentWindowFullscreen", this.toggleCurrentWindowFullscreen.bind(this));

    // Events from main menu
    app.on("newWindow", this.newWindowFromMenu.bind(this));
    app.on("closeCurrentWindow", this.closeCurrentWindowFromMenu.bind(this));
    app.on("toggleWindowFullscreen", this.toggleCurrentWindowFullscreenFromMenu.bind(this));
    app.on("openSettingsView", this.openSettingsView.bind(this));
    // End events from main menu

    app.on("focusLastWindow", this.focusLastWindow.bind(this));
    app.on("requestBoundsForTabView", this.sendWindowBoundsToTabs.bind(this));
    // The state must be read while the windows still exist: on "before-quit"
    // for a quit with several windows, and when the last window starts closing.
    app.on("before-quit", () => this.saveState());
    app.on("windowWillClose", () => this.windows.size === 1 && this.saveState());
    app.on("windowFocus", this.windowFocus.bind(this));
    app.on("windowClosed", this.windowClosed.bind(this));
    app.on("handlePluginManageAction", this.handlePluginManageAction.bind(this));
    app.on("handlePluginMenuAction", this.handlePluginMenuAction.bind(this));
    app.on("toggleCurrentWindowDevTools", this.toggleCurrentWindowDevTools.bind(this));
    app.on("toggleSettingsDeveloperTools", this.toggleSettingsDevTools.bind(this));
    app.on("toggleCurrentTabDevTools", this.toggleCurrentTabDevTools.bind(this));
    app.on("needUpdateMenu", this.needUpdateMenu.bind(this));
  }
}
