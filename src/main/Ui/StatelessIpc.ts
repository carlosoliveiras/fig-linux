import { ipcMain, shell, IpcMainEvent } from "electron";

import { storage } from "Main/Storage";
import { HOMEPAGE } from "Const";
import { isAppAuthGrandLink } from "Utils/Common";

/** Channels answered from the sender or the settings alone, with no window state. */
export function registerStatelessIpc() {
  ipcMain.handle("isDevToolsOpened", async (event: IpcMainEvent) =>
    event.sender.isDevToolsOpened(),
  );
  ipcMain.handle("themesIsDisabled", async () => storage.settings.app.disableThemes);

  ipcMain.on(
    "openDevTools",
    (event: IpcMainEvent, mode: "right" | "bottom" | "undocked" | "detach") => {
      if (event.sender) {
        event.sender.openDevTools({ mode });
      }
    },
  );
  ipcMain.on("startAppAuth", (_event: IpcMainEvent, data: { grantPath: string }) => {
    if (isAppAuthGrandLink(data.grantPath)) {
      shell.openExternal(`${HOMEPAGE}${data.grantPath}?desktop_protocol=figma`);
    }
  });
}
