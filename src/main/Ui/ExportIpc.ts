import * as fs from "fs";
import * as path from "path";
import { ipcMain, IpcMainInvokeEvent } from "electron";

import { storage } from "Main/Storage";
import { dialogs } from "Main/Dialogs";
import { mkPath } from "Utils/Main";

async function writeFiles(_event: IpcMainInvokeEvent, args: WebApi.WriteFiles) {
  const files = args.files;

  if (!files.length) {
    return;
  }

  let directoryPath = null;
  const lastDir = storage.settings.app.lastExportDir || storage.settings.app.exportDir;

  if (files.length === 1 && !files[0].name.includes(path.sep)) {
    const originalFileName = files[0].name;
    const savePath = await dialogs.showSaveDialog({
      title: "Choose directory for export file",
      defaultPath: `${lastDir}/${path.basename(originalFileName)}`,
      showsTagField: false,
    });

    if (savePath) {
      directoryPath = path.dirname(savePath);
      files[0].name = path.basename(savePath);
      if (path.extname(files[0].name) === "") {
        files[0].name += path.extname(originalFileName);
      }

      storage.settings.app.lastExportDir = path.parse(savePath).dir;
    }
  } else {
    const directories = await dialogs.showOpenDialog({
      title: "Choose directory for export files",
      properties: ["openDirectory", "createDirectory"],
      buttonLabel: "Save",
      defaultPath: lastDir,
    });
    if (!directories || directories.length !== 1) {
      return;
    }
    directoryPath = directories[0];
    storage.settings.app.lastExportDir = directoryPath;
  }

  if (!directoryPath) {
    return;
  }

  for (const file of files) {
    const outputPath = path.join(directoryPath, file.name);
    await mkPath(path.dirname(outputPath));

    try {
      await fs.promises.writeFile(outputPath, Buffer.from(file.buffer), { encoding: "binary" });
    } catch (ex) {
      await dialogs.showMessageBox({
        type: "error",
        title: "Export Failed",
        message: "Saving file failed",
        detail: `"${file.name}" could not be saved. Remaining files will not be saved.`,
      });
    }
  }
}

async function selectExportDirectory() {
  const directories = await dialogs.showOpenDialog({ properties: ["openDirectory"] });

  if (!directories) {
    return null;
  }

  return directories[0];
}

/** Export dialogs: they only touch the disk, no window is involved. */
export function registerExportIpc() {
  ipcMain.handle("selectExportDirectory", selectExportDirectory);
  ipcMain.handle("writeFiles", writeFiles);
}
