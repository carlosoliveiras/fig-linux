import {
  app,
  session,
  clipboard,
  nativeImage,
  ipcMain,
  Event,
  IpcMainEvent,
  IpcMainInvokeEvent,
  protocol,
  ProtocolRequest,
  ProtocolResponse,
} from "electron";

import * as Const from "Const";
import { request } from "Utils/Main";
import { isAppAuthLink, isValidProjectLink } from "Utils/Common";
import Args from "./Args";
import { logger } from "./Logger";
import { storage } from "./Storage";
import ExtensionManager from "./ExtensionManager";
import ThemeManager from "./Ui/ThemeManager";
import WindowManager from "./Ui/WindowManager";
import Session from "./Session";
import { McpServer } from "./MCP";
import { mcpToolList } from "./MCP/tools/definitions";
import type { FigmaViewProvider } from "./MCP";
import { MCP_PORT } from "./MCP/config";
import { fileKeysOfUrl, urlMatchesFileKey } from "./MCP/utils/fileKey";
import { BackgroundWaker } from "./MCP/utils/backgroundWaker";
import { withFrames } from "./MCP/utils/framePump";
import { generateAuthToken } from "./MCP/utils/auth";

export default class App {
  private mcpServer = new McpServer(logger);

  constructor(
    private windowManager: WindowManager,
    private extensionManager: ExtensionManager,
    private session: Session,
    private themeManager: ThemeManager,
  ) {
    const isSingleInstance = app.requestSingleInstanceLock();

    if (!isSingleInstance) {
      app.emit("focusLastWindow");
      app.quit();
      return;
    }

    this.applySwitches();
    this.applyMcpAuth();

    if (!app.isDefaultProtocolClient(Const.PROTOCOL)) {
      app.setAsDefaultProtocolClient(Const.PROTOCOL);
    }

    this.registerEvents();
  }

  private ready = (): void => {
    const { figmaUrl } = Args();

    this.windowManager.restoreState();
    this.session.handleAppReady();

    setTimeout(() => {
      if (figmaUrl !== "") {
        this.windowManager.openUrl(figmaUrl);
      }
    }, 1500);

    this.startMcp();

    protocol.handle(Const.PROTOCOL, (req: GlobalRequest) => {
      logger.info("protocol.handle, req.url: ", req.url);
      if (this.windowManager.tryHandleAppAuthRedeemUrl(req.url)) {
        return new Response();
      }

      this.windowManager.openUrl(req.url);

      // net.fetch() of a figma:// URL comes back to this same handler, so it
      // looped and opened a new tab on every pass.
      return new Response();
    });
  };

  private secondInstance(event: Event, argv: string[]) {
    let projectLink = "";
    logger.debug("second-instance, argv: ", argv);

    const paramIndex = argv.findIndex((i) => isValidProjectLink(i));
    const hasAppAuthorization = argv.find((i) => isAppAuthLink(i));

    logger.debug("second-instance, hasAppAuthorization: ", hasAppAuthorization);

    if (this.windowManager.tryHandleAppAuthRedeemUrl(hasAppAuthorization)) {
      return;
    }

    if (paramIndex !== -1) {
      projectLink = argv[paramIndex];
    }

    if (projectLink !== "") {
      this.windowManager.focusLastWindow();
      this.windowManager.openUrl(projectLink);
    }
  }
  private frontReady(_: IpcMainEvent) {
    if (!this.session.hasFigmaSession) {
      app.emit("closeAllTab");
    }

    this.themeManager.loadThemes();
    this.themeManager.loadCreatorTheme();
  }
  private applySwitches() {
    // Chromium flags for better performance and GPU support
    // Full flags reference: https://peter.sh/experiments/chromium-command-line-switches/
    const switches = storage.settings.app.commandSwitches;

    for (const item of switches) {
      app.commandLine.appendSwitch(item.switch, item.value);
    }

    // Run natively on Wayland when the session offers it and fall back to X11
    // otherwise. Without the hint the app always goes through XWayland, which
    // costs a copy per frame and leaves the UI blurry on HiDPI screens because
    // fractional scaling is not forwarded.
    // Users can force a backend by adding their own ozone-platform switch.
    const hasOzoneSwitch = switches.some((item) => item.switch.startsWith("ozone-platform"));

    if (!hasOzoneSwitch) {
      app.commandLine.appendSwitch("ozone-platform-hint", "auto");
    }

    const colorSpace = storage.settings.app.enableColorSpaceSrgb;

    if (colorSpace) {
      app.commandLine.appendSwitch("force-color-profile", "srgb");
    } else {
      app.commandLine.appendSwitch("disable-color-correct-rendering");
    }
  }
  private setAuthedUsers(_: IpcMainEvent, userIds: string[]) {
    storage.settings.authedUserIDs = [
      ...new Set([...(storage.settings.authedUserIDs ?? []), ...userIds]),
    ];
  }
  private setWorkspaceName(_: IpcMainEvent, name: string) {
    logger.warn("The setWorkspaceName not implemented, workspaceName: ", name);
  }
  private setFigjamEnabled(_: IpcMainEvent, enabled: boolean) {
    logger.warn("The setFigjamEnabled not implemented, enabled: ", enabled);
  }
  private setClipboardData(_: IpcMainEvent, data: WebApi.SetClipboardData) {
    const format = data.format;
    const buffer = Buffer.from(data.data);

    if (["image/jpeg", "image/png"].indexOf(format) !== -1) {
      clipboard.writeImage(nativeImage.createFromBuffer(buffer));
    } else if (format === "image/svg+xml") {
      clipboard.writeText(buffer.toString());
    } else if (format === "application/pdf") {
      clipboard.writeBuffer("Portable Document Format", buffer);
    } else {
      clipboard.writeBuffer(format, buffer);
    }
  }
  private async logout() {
    await request({
      url: Const.LOGOUT_PAGE,
      useSessionCookies: true,
    });

    // TODO: remove only current user's id
    storage.settings.authedUserIDs = [];

    try {
      await Promise.all([
        session.defaultSession.clearStorageData(),
        session.defaultSession.clearCache(),
      ]);
    } catch (error) {
      logger.error(error);
    }

    this.windowManager.closeTabOnAllWindows();
    this.windowManager.loadLoginPageAllWindows();
  }
  private onWindowAllClosed() {
    // Its HTTP listener would keep the process alive after the last window.
    this.mcpServer.stop();
    app.quit();
  }
  private relaunchApp() {
    app.relaunch();
    app.quit();
  }
  private quitApp() {
    this.mcpServer.stop();
    this.windowManager.saveState();
    storage.save();

    app.quit();
  }

  /** The token the settings page shows; created on first use. */
  private ensureMcpAuthToken(): string {
    const mcp = storage.settings.mcp;
    if (!mcp.authToken) {
      mcp.authToken = generateAuthToken();
      storage.save();
    }
    return mcp.authToken;
  }
  /** A new token: clients set up with the old one get 401 from the next request. */
  private regenerateMcpAuthToken(): string {
    storage.settings.mcp.authToken = generateAuthToken();
    storage.save();
    this.applyMcpAuth();
    return storage.settings.mcp.authToken;
  }
  /** Settings closed with a changed `mcp` block: apply it without restarting the app. */
  private async applyMcpSettings(): Promise<void> {
    const mcp = storage.settings.mcp;
    this.mcpServer.setWriteToolsEnabled(mcp.enableWriteTools === true);
    this.mcpServer.setAiToolsEnabled(mcp.enableAiTools === true);
    this.applyMcpAuth();
    if (mcp.serverEnabled === false) {
      this.mcpServer.stop();
    } else {
      await this.mcpServer.restart(mcp.serverPort ?? MCP_PORT);
    }
  }

  /** Pushes the saved auth mode into the server; creates the token when it is missing. */
  private applyMcpAuth(): void {
    const mcp = storage.settings.mcp;
    const required = mcp.requireAuth === true;
    if (required && !mcp.authToken) {
      mcp.authToken = generateAuthToken();
      storage.save();
    }
    this.mcpServer.setAuth(required, required ? mcp.authToken : "");
  }

  /**
   * Gives the MCP server the Figma tabs: the one showing `fileKey` when given,
   * otherwise the last focused window's active tab.
   */
  private startMcp(): void {
    const fileTab = (fileKey: string) => {
      const tab = this.windowManager.findFileTab(fileKey, urlMatchesFileKey);
      if (!tab) {
        throw new Error(
          `File ${fileKey} is not open in fig-linux. Open it in the app, or omit fileKey to use the active tab.`,
        );
      }
      // A restored tab nobody has visited yet is still blank.
      tab.activate();
      return tab;
    };
    const activeTab = () => this.windowManager.getLastFocusedWindow()?.getActiveTab() ?? null;
    // A tab that is not in front gets no animation frames, and Figma's exports
    // wait for one: keep the tab awake while a tool runs in it.
    const waker = new BackgroundWaker();
    const run = (script: string, fileKey?: string) => {
      const tab = fileKey ? fileTab(fileKey) : activeTab();
      if (!tab) throw new Error("No Figma file tab is open");
      const wc = tab.view.webContents;
      return waker.during(wc, () => withFrames(wc, () => wc.executeJavaScript(script)));
    };
    const viewProvider: FigmaViewProvider = {
      executeInBrowserView: (script, fileKey) => {
        try {
          return run(script, fileKey);
        } catch (error) {
          return Promise.reject(error);
        }
      },
      getActiveTabView: (fileKey) => (fileKey ? fileTab(fileKey) : activeTab())?.view ?? null,
      getActiveTabUrl: (fileKey) => (fileKey ? fileTab(fileKey) : activeTab())?.getUrl() ?? null,
      // A new file has no key until Figma's editor has saved it once.
      openNewFileTab: async (url: string) => {
        const win = this.windowManager.getLastFocusedWindow();
        if (!win) throw new Error("No Figma window open");
        const tab = win.openTabInFront(url);
        const wc = tab.view.webContents;
        const deadline = Date.now() + 180_000;
        const pageKeyScript =
          "(function(){var k=window.figma&&window.figma.fileKey;return k?location.origin+'/design/'+k+'/':location.href;})()";
        while (Date.now() < deadline) {
          if (wc.isDestroyed()) throw new Error("The new file's tab was closed");
          let current = tab.getUrl();
          if (!fileKeysOfUrl(current).length && !wc.isLoading()) {
            current = String(await wc.executeJavaScript(pageKeyScript).catch(() => current));
          }
          if (fileKeysOfUrl(current).length) return current;
          await new Promise((r) => setTimeout(r, 1000));
        }
        throw new Error(
          "Figma has not finished creating the file after 3 minutes. It is open in the active tab: wait for it to load, then call get_file_info without fileKey.",
        );
      },
    };
    this.mcpServer.setViewProvider(viewProvider);
    const mcp = storage.settings.mcp;
    this.mcpServer.setWriteToolsEnabled(mcp.enableWriteTools === true);
    this.mcpServer.setAiToolsEnabled(mcp.enableAiTools === true);
    if (mcp.serverEnabled !== false) {
      void this.mcpServer.start(mcp.serverPort ?? MCP_PORT);
    }
  }

  private registerEvents = (): void => {
    ipcMain.on("frontReady", this.frontReady.bind(this));
    ipcMain.on("setAuthedUsers", this.setAuthedUsers.bind(this));
    ipcMain.on("setWorkspaceName", this.setWorkspaceName.bind(this));
    ipcMain.on("setFigjamEnabled", this.setFigjamEnabled.bind(this));
    ipcMain.on("setClipboardData", this.setClipboardData.bind(this));
    ipcMain.handle("getMcpStatus", () => this.mcpServer.getStatus());
    ipcMain.handle("getMcpTools", () => mcpToolList());
    ipcMain.handle("getMcpAuthToken", () => this.ensureMcpAuthToken());
    ipcMain.handle("regenerateMcpAuthToken", () => this.regenerateMcpAuthToken());
    app.on("mcpSettingsChanged", () => void this.applyMcpSettings());

    app.on("ready", this.ready.bind(this));
    app.on("second-instance", this.secondInstance.bind(this));
    app.on("window-all-closed", this.onWindowAllClosed.bind(this));
    app.on("relaunchApp", this.relaunchApp.bind(this));
    app.on("signOut", this.logout.bind(this));
    app.on("quitApp", this.quitApp.bind(this));
  };
}
