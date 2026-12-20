import { app, clipboard, ipcMain, IpcMainEvent, WebContents } from "electron";

import type Window from "./Window";
import { storage } from "Main/Storage";
import { CHROME_GPU, NEW_FILE_TAB_TITLE } from "Const";

/** What the controller needs from WindowManager, and nothing else. */
export interface TabsHost {
  /** `windowId` from the menu, or the focused window when empty. */
  target(windowId?: number): Window | undefined;
  /** The window that owns a tab's webContents. */
  windowOf(webContentsId: number): Window | undefined;
}

/** Opening, focusing and closing tabs, and the list of recently closed ones. */
export default class TabsController {
  private closedTabs: Map<string, Types.SavedTab> = new Map();

  constructor(private host: TabsHost) {
    this.restoreData();
    this.registerEvents();
  }

  public get closedTabsForMenu() {
    const list = [...this.closedTabs.values()].reverse();

    if (list.length > 10) {
      list.length = 10;
    }

    return list;
  }

  newFile(_: WebContents) {
    this.host.target().newProject();
  }

  reloadTabFromMenu(tabId: number) {
    const window = this.host.target();

    window.reloadTab(tabId);
  }

  closeTabFromMenu(windowId: number, tabId: number) {
    const window = this.host.target(windowId);

    this.handleCloseTab(window, tabId);
  }

  closeCurrentTabFromMenu(windowId: number) {
    const window = this.host.target(windowId);
    const tabId = window.getLatestFocusedTabId();

    if (tabId) {
      this.handleCloseTab(window, tabId);
    }
  }

  reopenClosedTabFromMenu(windowId: number) {
    const window = this.host.target(windowId);

    window.restoreTabs(this.closedTabsForMenu);
  }

  private handleCloseTab(window: Window, tabId: number) {
    const tabInfo = window.getTabInfo(tabId);

    if (tabInfo.title !== NEW_FILE_TAB_TITLE) {
      this.closedTabs.delete(tabInfo.title);
      this.closedTabs.set(tabInfo.title, {
        title: tabInfo.title,
        url: tabInfo.url,
      });
    }

    storage.settings.app.recentlyClosedTabs = this.closedTabsForMenu;

    window.closeTab(tabId);
    window.tabWasClosed(tabId);
  }

  chromeGpu(windowId: number) {
    const window = this.host.target(windowId);

    window.addTab(CHROME_GPU, CHROME_GPU);
  }

  openFileUrlClipboard() {
    const window = this.host.target();
    const uri = clipboard.readText();

    window.openUrl(uri);
  }

  openFileBrowser() {
    this.host.target().setFocusToMainTab();
  }

  restoreClosedTab(windowId: number, title: string, uri: string) {
    const window = this.host.target(windowId);

    window.addTab(uri, title);
  }

  newProject(_: IpcMainEvent) {
    this.host.target().newProject();
  }

  // The panel sends the id of the tab to close. Figma's own close() is sent
  // from inside the tab with its `suppressReopening` flag instead.
  closeTab(event: IpcMainEvent, tabId: number | boolean) {
    if (typeof tabId !== "number") {
      const window = this.host.windowOf(event.sender.id);

      window && this.handleCloseTab(window, event.sender.id);
      return;
    }

    this.handleCloseTab(this.host.target(), tabId);
  }

  closeCommunityTab(_: IpcMainEvent) {
    this.host.target().closeCommunityTab();
  }

  setFocusToCommunityTab(_: IpcMainEvent) {
    this.host.target().setFocusToCommunityTab();
  }

  setTabFocus(_: IpcMainEvent, tabId: number) {
    const window = this.host.target();

    window.setTabFocus(tabId);
  }

  setFocusToMainTab(_: IpcMainEvent) {
    this.host.target().setFocusToMainTab();
  }

  closeAllTab() {
    const window = this.host.target();

    window.closeAllTab(null);
  }

  // Sent by the tab itself, which may be in a window that isn't focused.
  setIsInVoiceCall(event: IpcMainEvent, isInVoiceCall: boolean) {
    this.host.windowOf(event.sender.id)?.setIsInVoiceCall(event.sender.id, isInVoiceCall);
  }

  setUsingMicrophone(event: IpcMainEvent, isUsingMicrophone: boolean) {
    this.host.windowOf(event.sender.id)?.setUsingMicrophone(event.sender.id, isUsingMicrophone);
  }

  setTabTitle(event: IpcMainEvent, title: string) {
    const window = this.host.windowOf(event.sender.id);

    window.setTabTitle(event, title);
  }

  openFile(event: IpcMainEvent, ...args: string[]) {
    const window = this.host.windowOf(event.sender.id);

    window.openFile(event, ...args);
  }

  openCommunity(event: IpcMainEvent, args: WebApi.OpenCommunity) {
    const window = this.host.windowOf(event.sender.id);

    window.openCommunity(args);
  }

  handleCallbackForTab(webContentsId: number, cbId: number, args: any) {
    // The tab may have closed since the observer was registered.
    this.host.windowOf(webContentsId)?.handleCallbackForTab(webContentsId, cbId, args);
  }

  openUrlInNewTab(url: string) {
    const window = this.host.target();

    window.openUrl(url);
  }

  openUrlFromCommunity(url: string) {
    const window = this.host.target();

    window.openUrlFromCommunity(url);
  }

  private restoreData() {
    const recentlyClosedTabs = storage.settings.app.recentlyClosedTabs;

    if (recentlyClosedTabs?.length > 0) {
      for (const tabInfo of [...recentlyClosedTabs].reverse()) {
        this.closedTabs.set(tabInfo.title, {
          title: tabInfo.title,
          url: tabInfo.url,
        });
      }
    }
  }

  private registerEvents() {
    ipcMain.on("setFocusToMainTab", this.setFocusToMainTab.bind(this));
    ipcMain.on("newProject", this.newProject.bind(this));
    ipcMain.on("closeTab", this.closeTab.bind(this));
    ipcMain.on("closeCommunityTab", this.closeCommunityTab.bind(this));
    ipcMain.on("setFocusToCommunityTab", this.setFocusToCommunityTab.bind(this));
    ipcMain.on("setTabFocus", this.setTabFocus.bind(this));
    ipcMain.on("setUsingMicrophone", this.setUsingMicrophone.bind(this));
    ipcMain.on("setIsInVoiceCall", this.setIsInVoiceCall.bind(this));
    ipcMain.on("closeAllTab", this.closeAllTab.bind(this));
    ipcMain.on("setTitle", this.setTabTitle.bind(this));
    ipcMain.on("openFile", this.openFile.bind(this));
    ipcMain.on("openCommunity", this.openCommunity.bind(this));

    app.on("newFile", this.newFile.bind(this));
    app.on("reloadTab", this.reloadTabFromMenu.bind(this));
    app.on("closeTab", this.closeTabFromMenu.bind(this));
    app.on("closeCurrentTab", this.closeCurrentTabFromMenu.bind(this));
    app.on("reopenClosedTab", this.reopenClosedTabFromMenu.bind(this));
    app.on("closeCommunityTab", this.closeCommunityTab.bind(this));
    app.on("closeAllTab", this.closeAllTab.bind(this));
    app.on("chromeGpu", this.chromeGpu.bind(this));
    app.on("openFileUrlClipboard", this.openFileUrlClipboard.bind(this));
    app.on("openFileBrowser", this.openFileBrowser.bind(this));
    app.on("restoreClosedTab", this.restoreClosedTab.bind(this));
    app.on("openUrlInNewTab", this.openUrlInNewTab.bind(this));
    app.on("openUrlFromCommunity", this.openUrlFromCommunity.bind(this));
    app.on("handleCallbackForTab", this.handleCallbackForTab.bind(this));
  }
}
