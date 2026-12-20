import { parse } from "url";
import { app, BrowserView, BrowserWindow, IpcMainEvent, Rectangle, Menu } from "electron";
import { storage } from "Main/Storage";
import SettingsView from "./SettingsView";
import TabManager from "./TabManager";

import {
  HOMEPAGE,
  WINDOW_DEFAULT_OPTIONS,
  TOPPANELHEIGHT,
  NEW_PROJECT_TAB_URL,
  NEW_FILE_TAB_TITLE,
} from "Const";
import { isDev, isCommunityUrl, isAppAuthRedeem, normalizeUrl, parseURL } from "Utils/Common";
import {
  appIconPath,
  panelUrlDev,
  panelUrlProd,
  toggleDetachedDevTools,
  Listeners,
} from "Utils/Main";
import Tab from "./Tab";

export default class Window {
  private window: BrowserWindow;
  private tabManager: TabManager;
  private settingsView: SettingsView;
  private state: Types.WindowState;

  private _userId: string;
  private listeners = new Listeners();

  constructor(state: Types.WindowState) {
    this.window = new BrowserWindow({ ...WINDOW_DEFAULT_OPTIONS, icon: appIconPath });
    this.tabManager = new TabManager(this.window.id);
    this.settingsView = new SettingsView();
    this.state = state;

    this.window.addBrowserView(this.tabManager.mainTab.view);
    this.window.setTopBrowserView(this.tabManager.mainTab.view);

    this.registerEvents();

    this.window.loadURL(isDev ? panelUrlDev : panelUrlProd);
    isDev && toggleDetachedDevTools(this.window.webContents);
    this.applyState();
  }

  public get id() {
    return this.window.id;
  }
  public get webContentId() {
    return this.window.webContents.id;
  }
  public get settingsViewId() {
    return this.settingsView.view.webContents.id;
  }
  public get mainTabInfo() {
    return {
      id: this.tabManager.mainTab.id,
      url: this.tabManager.mainTab.view.webContents.getURL(),
    };
  }
  public get communityTabInfo() {
    return {
      id: this.tabManager.communityTab ? this.tabManager.communityTab.id : -1,
      url: this.tabManager.communityTab
        ? this.tabManager.communityTab.view.webContents.getURL()
        : "",
    };
  }
  public get tabs() {
    return this.tabManager.getAll();
  }
  public get win() {
    return this.window;
  }
  public get allWebContentsIds() {
    const ids = new Set<number>([
      this.webContentId,
      this.settingsViewId,
      this.tabManager.mainTabWebContentId,
      ...this.tabs.keys(),
    ]);

    if (this.tabManager.communityTabWebContentId) {
      ids.add(this.tabManager.communityTabWebContentId);
    }

    return [...ids];
  }

  public setUserId(id: string) {
    this._userId = id;
    this.tabManager.setUserId(id);
  }
  public sortTabs(tabs: Types.TabFront[]) {
    this.tabManager.sortTabs(tabs);
  }
  public getState(): Types.WindowState & { windowId: number } {
    const tabs: Types.SavedTab[] = [];

    for (const [_, tab] of this.tabs) {
      tabs.push({
        title: tab.title,
        url: tab.url,
      });
    }

    const bounds = this.window.getBounds();

    return {
      ...bounds,
      isMaximized: this.window.isMaximized(),
      lastActiveTabPath: this.tabManager.getActiveTabPath(),
      hasOpenedCommunityTab: this.tabManager.hasOpenedCommunityTab,
      windowId: this.id,
      userId: this._userId,
      tabs,
    };
  }
  public restoreTabs(list?: Types.SavedTab[]) {
    const tabs =
      list ??
      (
        storage.settings.app.lastOpenedTabs as {
          [key: string]: Types.SavedTab[];
        }
      )[this.id];

    if (!tabs) {
      return;
    }

    setTimeout(() => {
      if (storage.settings.app.lazyRestoreTabs !== false) {
        // Every tab gets its header, only the one in front loads.
        for (const tab of tabs) {
          this.addTab(tab.url, tab.title, true);
        }
        this.setTabFocusByPath(this.state.lastActiveTabPath);
        return;
      }

      tabs.forEach((tab, i) => {
        setTimeout(() => {
          this.addTab(tab.url, tab.title);
          if (i + 1 === tabs.length) {
            this.setTabFocusByPath(this.state.lastActiveTabPath);
          }
        }, 300 * i);
      });
    }, 100);
  }
  public calcBoundsForTabView(): Rectangle {
    const panelHeight = storage.settings.app.panelHeight;
    return {
      x: 0,
      y: panelHeight,
      width: this.window.getContentBounds().width,
      height: this.window.getContentBounds().height - panelHeight,
    };
  }

  public handleUrl(path: string) {
    this.tabManager.handleUrl(path);
    this.setFocusToMainTab();
  }
  public handlePluginManageAction(type: string) {
    this.tabManager.mainTab.view.webContents.send("handlePluginMenuAction", { type });
    this.setFocusToMainTab();
  }
  public handlePluginMenuAction(pluginMenuAction: Menu.MenuAction) {
    this.tabManager.handlePluginMenuAction(pluginMenuAction);
  }
  public toggleDevTools() {
    toggleDetachedDevTools(this.window.webContents);
  }
  public toggleSettingsDevTools() {
    toggleDetachedDevTools(this.settingsView.view.webContents);
  }
  public toggleCurrentTabDevTools() {
    const tab = this.tabManager.getById(this.tabManager.lastFocusedTab);

    toggleDetachedDevTools(tab.view.webContents);
  }

  public openUrlFromCommunity(url: string) {
    const tab = this.addTab(url);

    this.setTabFocus(tab.id);
  }

  public openUrl(url: string) {
    if (isAppAuthRedeem(url)) {
      const normalizedUrl = normalizeUrl(url);

      this.tabManager.loadUrlInMainTab(normalizedUrl);
    } else if (isCommunityUrl(url)) {
      this.handleUrl(parse(url).path);
      this.setFocusToMainTab();
    } else if (/figma:\/\//.test(url)) {
      this.addTab(url.replace(/figma:\//, HOMEPAGE));
    } else if (/https?:\/\//.test(url)) {
      this.addTab(url);
    }
  }
  public focus() {
    this.window.focus();
  }
  public showHandler(event: IpcMainEvent) {
    const scale = storage.settings.ui.scalePanel;

    this.updatePanelScale(event, scale);
  }
  public toggleThemeCreatorPreviewMask() {
    this.settingsView.toggleThemeCreatorPreviewMask();
  }

  public updatePanelScale(_: IpcMainEvent, scale: number) {
    const panelScale = +scale.toFixed(2);

    storage.settings.app.panelHeight = Math.floor(TOPPANELHEIGHT * panelScale);
    storage.settings.ui.scalePanel = panelScale;

    this.window.webContents.send("setPanelScale", panelScale, storage.settings.app.panelHeight);

    this.updateTabsBounds();
  }
  public updateFigmaUiScale(_: IpcMainEvent, scale: number) {
    this.tabManager.updateScaleAll(scale);
  }
  public getBounds() {
    return this.window.getBounds();
  }
  public updateTabsBounds() {
    const bounds = this.calcBoundsForTabView();

    this.tabManager.setBoundsForAllTab(bounds);
  }
  public closeAllTab(_: IpcMainEvent) {
    const tabs = this.tabManager.getAll();

    for (const [_, tab] of tabs) {
      this.window.removeBrowserView(tab.view);
    }

    this.tabManager.closeAll();

    this.window.webContents.send("closeAllTab");
  }
  public loadLoginPageAllWindows() {
    this.tabManager.loadLoginPage();
  }
  public redeemAppAuth(secret: string) {
    this.tabManager.redeemAppAuth(secret);
  }

  public newProject() {
    if (this.tabManager.hasOpenedNewFileTab) {
      return;
    }

    this.addTab(`${NEW_PROJECT_TAB_URL}?fuid=${this._userId}`, NEW_FILE_TAB_TITLE);

    this.window.webContents.send("newFileBtnVisible", false);
  }
  public createFile(args: WebApi.CreateFile) {
    const tab = this.addTab(args.url);

    tab.loadUrl(args.url);
    this.closeNewFileTab();

    this.window.webContents.send("newFileBtnVisible", true);

    this.setTabFocus(tab.id);

    return true;
  }
  public openMainMenuCloseHandler() {
    setTimeout(() => {
      this.window.webContents.send("isMainMenuOpen", false);
    }, 150);
  }

  public getTabInfo(tabId: number) {
    const tab = this.tabManager.getById(tabId);
    const url = tab.getUrl();

    return {
      id: tabId,
      title: tab instanceof Tab ? tab.title : "",
      url,
    };
  }

  public addTab(url: string, title?: string, defer = false) {
    const parsedUrl = parseURL(url);
    parsedUrl.searchParams.set("fuid", this._userId);

    const tab = this.tabManager.addTab(parsedUrl.toString(), title, defer);

    this.window.webContents.send("didTabAdd", {
      id: tab.id,
      url,
      title,
    });

    return tab;
  }

  public openSettingsView() {
    const bounds = this.window.getBounds();
    this.settingsView.updateProps(bounds);

    this.window.addBrowserView(this.settingsView.view);
    // The view is kept between openings; closing it sends its settings back.
    this.settingsView.loadSettings();

    isDev && toggleDetachedDevTools(this.settingsView.view.webContents);

    setTimeout(() => {
      this.settingsView.updateProps(bounds);
    }, 100);
  }
  public closeSettingsView() {
    if (!this.settingsView.view) {
      return;
    }

    this.settingsView.closeDevTools();

    this.window.removeBrowserView(this.settingsView.view);

    this.settingsView.postClose();
  }
  public toggleFullScreen() {
    if (this.window.isFullScreen()) {
      this.window.setFullScreen(false);
    } else {
      this.window.setFullScreen(true);
    }
  }
  private onEnterFullScreen() {
    const tab = this.tabManager.getById(this.tabManager.lastFocusedTab);

    if (tab) {
      tab.view.webContents.send("handleSetFullScreen", true);
    }
  }
  private onLeaveFullScreen() {
    const tab = this.tabManager.getById(this.tabManager.lastFocusedTab);

    if (tab) {
      tab.view.webContents.send("handleSetFullScreen", false);
    }
  }
  private applyState() {
    const { x, y, height, width, userId, tabs, isMaximized } = this.state;
    userId && this.setUserId(userId);

    if (storage.settings.app.saveLastOpenedTabs && tabs && tabs.length > 0) {
      this.window.webContents.once("did-finish-load", () => this.restoreTabs(tabs));
    }

    this.win.setBounds({ x, y, width, height });

    if (isMaximized) {
      this.win.maximize();
    }
  }
  private loadCurrentTheme(theme: Themes.Theme) {
    this.window.webContents.send("loadCurrentTheme", theme);
  }
  public setLoading(event: IpcMainEvent, args: WebApi.SetLoading) {
    const tabId = event.sender.id;
    const tab = this.tabManager.getById(tabId);

    if (!tab) {
      return;
    }

    this.window.webContents.send("setLoading", tabId, args.loading);
  }
  public windowMinimize(_event: IpcMainEvent) {
    this.window.minimize();
  }
  public windowMaimize(event: IpcMainEvent) {
    if (!this.window || this.window.isDestroyed()) {
      return;
    }

    if (this.window.isMaximized()) {
      this.window.restore();
      event.reply("windowDidRestored");
    } else {
      this.window.maximize();
      event.reply("windowDidMaximized");
    }
  }
  private webContentDidFinishLoad() {
    if (this.state.hasOpenedCommunityTab) {
      this.openCommunity({
        path: "/community",
        userId: this._userId,
      });
    }

    this.setFocusToMainTab();
  }
  // Each window keeps its own menu; the main menu popup used to show whichever
  // window's menu was built last.
  public menu: Menu;
  public menuStateKey: string;
  public setMenu(menu: Menu, stateKey?: string) {
    this.menu = menu;
    this.menuStateKey = stateKey;
    this.window.setMenu(menu);
  }
  public closeNewFileTab() {
    const newFileTab = this.tabManager.getByTitle(NEW_FILE_TAB_TITLE);

    if (!newFileTab) {
      return;
    }

    this.closeTab(newFileTab.id);
    this.tabWasClosed(newFileTab.id);
    this.window.webContents.send("newFileBtnVisible", true);
  }

  public setIsInVoiceCall(tabId: number, isInVoiceCall: boolean) {
    this.window.webContents.send("setIsInVoiceCall", { id: tabId, isInVoiceCall });
  }
  public setUsingMicrophone(tabId: number, isUsingMicrophone: boolean) {
    this.window.webContents.send("setUsingMicrophone", { id: tabId, isUsingMicrophone });
  }
  public reload() {
    this.window.reload();
  }
  public reloadTab(tabId: number) {
    this.tabManager.reloadTab(tabId);
  }
  public closeTab(tabId: number) {
    const tab = this.tabManager.getById(tabId);
    const isNewFileTab = this.tabManager.isNewFileTab(tabId);

    this.window.removeBrowserView(tab.view);

    const nextTabId = this.tabManager.close(tabId);

    if (this.tabManager.lastFocusedTab === tabId) {
      if (isNewFileTab) {
        this.tabManager.hasOpenedCommunityTab
          ? this.setFocusToCommunityTab()
          : this.setFocusToMainTab();
      } else {
        this.tabManager.focusTab(nextTabId);
        this.window.webContents.send("focusTab", nextTabId);

        switch (nextTabId) {
          case "mainTab": {
            this.setFocusToMainTab();
            break;
          }
          case "communityTab": {
            this.setFocusToCommunityTab();
            break;
          }
          default: {
            this.setTabFocus(nextTabId);
          }
        }
      }
    }

    if (!this.tabManager.hasOpenedNewFileTab) {
      this.window.webContents.send("newFileBtnVisible", true);
    }
  }
  /** The file tab the user focused last, for the MCP server. */
  public getActiveTab(): Tab | null {
    const id = this.tabManager.lastFocusedTab;
    return (id && this.tabManager.getAll().get(id)) || null;
  }
  public openTabInFront(url: string): Tab {
    const tab = this.addTab(url);
    this.setTabFocus(tab.id);
    return tab;
  }
  public getLatestFocusedTabId() {
    return this.tabManager.lastFocusedTab;
  }
  /**
   * Shows `view` and detaches the tab view that was visible before it.
   *
   * Tab views used to stay attached for their whole lifetime, every one of
   * them sized to the full content area, with only the stacking order telling
   * them apart. Chromium keeps painting an attached view no matter what covers
   * it, so each open file kept a Figma instance rendering in the background.
   *
   * Detaching does not touch the webContents, so the tab keeps its state and
   * comes back instantly, it just stops doing work while hidden. The settings
   * overlay is left alone, it is not a tab and owns its own lifetime.
   */
  private showView(view: BrowserView) {
    for (const attached of this.window.getBrowserViews()) {
      if (attached !== view && attached !== this.settingsView.view) {
        this.window.removeBrowserView(attached);
      }
    }

    this.window.addBrowserView(view);
    this.window.setTopBrowserView(view);
  }
  public tabWasClosed(tabId: number) {
    this.window.webContents.send("tabWasClosed", tabId);
  }
  public setFocusToMainTab() {
    const mainTab = this.tabManager.mainTab;

    this.showView(mainTab.view);
    this.tabManager.focusMainTab();
    this.closeNewFileTab();
    this.window.webContents.send("focusTab", "mainTab");

    app.emit("needUpdateMenu", this.id, null, { "close-tab": false });
  }
  public setFocusToCommunityTab() {
    const bounds = this.calcBoundsForTabView();
    const communityTab = this.tabManager.communityTab;

    this.showView(communityTab.view);
    this.tabManager.focusCommunityTab();
    this.closeNewFileTab();
    this.tabManager.communityTab.setBounds(bounds);
    this.window.webContents.send("focusTab", "communityTab");

    app.emit("needUpdateMenu", this.id, null, { "close-tab": true });
  }
  public setTabFocusByPath(path: string) {
    const tab = this.tabManager.getByPath(path);

    if (tab) {
      this.setTabFocus(tab.id);
    } else {
      if (/recents/.test(path)) {
        this.setFocusToMainTab();
        this.tabManager.loadUrlInMainTab(`${HOMEPAGE}${path}`);
      }
      if (/community/.test(path)) {
        this.setFocusToCommunityTab();
        this.tabManager.loadUrlInCommunityTab(`${HOMEPAGE}${path}`);
      }
    }
  }
  public loadUrlMainTab(url: string) {
    this.tabManager.mainTab.loadUrl(url);
  }
  public setTabFocus(tabId: number) {
    const bounds = this.calcBoundsForTabView();
    const tab = this.tabManager.getById(tabId);

    if (tab instanceof Tab) {
      tab.activate();
    }

    this.showView(tab.view);

    this.tabManager.focusTab(tabId);
    this.tabManager.setBounds(tabId, bounds);
    this.window.webContents.send("focusTab", tabId);

    app.emit("needUpdateMenu", this.id, tabId, { "close-tab": true });
  }
  public setTabTitle(event: IpcMainEvent, title: string) {
    const tab = this.tabManager.getById(event.sender.id);

    if (!tab || (tab instanceof Tab && tab.title === NEW_FILE_TAB_TITLE)) {
      return;
    }

    this.tabManager.setTitle(tab.id, title);
    this.window.webContents.send("setTitle", { id: tab.view.webContents.id, title });
  }
  public openFile(_: IpcMainEvent, ...args: string[]) {
    let url = `${HOMEPAGE}${args[0]}`;

    if (args[2]) {
      url = `${url}${args[2]}`;
    }

    this.addTab(url);
  }
  public closeCommunityTab() {
    this.window.removeBrowserView(this.tabManager.communityTab.view);
    this.tabManager.closeCommunityTab();
    this.setFocusToMainTab();

    this.tabManager.hasOpenedCommunityTab = false;
    this.window.webContents.send("communityTabWasClose");
  }
  public openCommunity(args: WebApi.OpenCommunity) {
    const alreadyOpen = this.tabManager.hasOpenedCommunityTab;
    const bounds = this.calcBoundsForTabView();
    const url = `${HOMEPAGE}${args.path}?fuid=${args.userId}`;

    if (!alreadyOpen) {
      this.tabManager.addCommunityTab();
      this.tabManager.communityTab.userId = args.userId;
      this.tabManager.communityTab.loadUrl(url);
    }

    this.showView(this.tabManager.communityTab.view);
    this.tabManager.communityTab.setBounds(bounds);

    this.window.webContents.send("openCommunity");
    this.tabManager.hasOpenedCommunityTab = true;

    this.setFocusToCommunityTab();
  }
  public handleCallbackForTab(webContentsId: number, cbId: number, args: any) {
    this.tabManager.handleCallbackForTab(webContentsId, cbId, args);
  }

  public changeTheme(_: IpcMainEvent, theme: Themes.Theme) {
    this.loadCurrentTheme(theme);

    storage.settings.theme.currentTheme = theme.id;
  }

  public handleFrontReady() {
    this.sendSettingsToPanel();
    this.showHandler(null);
  }
  public sendSettingsToPanel() {
    this.window.webContents.send("loadSettings", storage.settings);
  }

  public close() {
    this.window.close();
  }

  // Covers every way a window closes: the panel button, the menu and the window manager (Alt+F4).
  private onClosed(windowId: number) {
    this.listeners.removeAll();
    this.tabManager.destroy();
    this.settingsView.destroy();

    app.emit("windowClosed", windowId);
  }

  private registerEvents() {
    const windowId = this.window.id;

    this.listeners.on(app, "loadCurrentTheme", this.loadCurrentTheme.bind(this));
    this.window.on("close", () => app.emit("windowWillClose", windowId));
    this.window.on("closed", () => this.onClosed(windowId));

    this.window.on("show", this.showHandler.bind(this));
    this.window.on("resize", this.updateTabsBounds.bind(this));
    this.window.on("maximize", () => setTimeout(this.updateTabsBounds.bind(this), 100));
    this.window.on("unmaximize", () => setTimeout(this.updateTabsBounds.bind(this), 100));
    this.window.on("focus", () => app.emit("windowFocus", this.window.id));
    this.window.on("enter-full-screen", this.onEnterFullScreen.bind(this));
    this.window.on("leave-full-screen", this.onLeaveFullScreen.bind(this));

    this.window.webContents.on("did-finish-load", this.webContentDidFinishLoad.bind(this));
  }
}
