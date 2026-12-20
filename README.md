# <img src="resources/icons/128x128.png" width="32"> fig-linux

**English** | [Português (Brasil)](README.pt-BR.md)

fig-linux is an unofficial [Electron](https://www.electronjs.org)-based [Figma](https://figma.com) desktop app for Linux.

It is not affiliated with, endorsed or sponsored by Figma, Inc. "Figma" is a trademark of Figma, Inc.

<p align="center">
	<img src="images/banner.png">
</p>

## Installation

Download the package for your distro from the
[latest release](https://github.com/carlosoliveiras/fig-linux/releases/latest)
(current version: **0.13.0**).

| Distro | File |
|---|---|
| Debian / Ubuntu | `fig-linux_<version>_linux_amd64.deb` |
| Fedora / openSUSE | `fig-linux_<version>_linux_x86_64.rpm` |
| Arch / Manjaro | `fig-linux_<version>_linux_x64.pacman` |
| Any distro | `fig-linux_<version>_linux_x86_64.AppImage` or `fig-linux_<version>_linux_x64.zip` |

### Debian-based distros

```bash
sudo apt install ./fig-linux_*_linux_amd64.deb
```

### RPM-based distros

```bash
sudo dnf install ./fig-linux_*_linux_x86_64.rpm
```

### Arch-based distros

```bash
sudo pacman -U fig-linux_*_linux_x64.pacman
```

### AppImage

```bash
chmod +x fig-linux_*.AppImage
sudo ./fig-linux_*.AppImage -i
```
This installs fig-linux on your system, after which you can run it from a terminal or from your app list.
Run `./fig-linux_*.AppImage -h` for more options.

### Coming from figma-linux

On the first run, fig-linux copies your settings, session and themes from
`~/.config/figma-linux` to `~/.config/fig-linux`. The old directory is left as is,
so you can remove it once everything works.

## Building from source

1. Clone the repository:
```bash
git clone https://github.com/carlosoliveiras/fig-linux
cd fig-linux
```
2. Install the dependencies:
```bash
npm i
```

Then:

- `npm run dev` to run the app in development mode
- `npm run build` to build the app for production
- `npm run start` to build and run it
- `npm run builder` to package the app. The targets are listed in `./config/builder.json`; remove the ones you don't need or don't have dependencies for.
- `npm run pack` to remove old packages from the installer directory, then build and package the app. The AppImage target needs [AppImageTool](https://appimage.github.io/appimagetool/).
- `npm test` to run the unit tests ([Vitest](https://vitest.dev)).

The dependencies include the Electron binary. If `npm i` was run with `--ignore-scripts`, run `node node_modules/electron/install.js` to download it.

If fig-linux is already installed and open, a development build quits right away because of the single-instance lock. Start it with another data folder: `npx electron dist --user-data-dir=/tmp/fig-dev`. Without a working setuid `chrome-sandbox`, add `--no-sandbox`.

Example of **.env** for local development:
```
NODE_ENV=dev
DEV_PANEL_PORT=3330
DEV_SETTINGS_PORT=3331
```

## AI integration (MCP)

fig-linux runs a local [Model Context Protocol](https://modelcontextprotocol.io) server on
`127.0.0.1:3845`, so Claude Code, Cursor and other clients can read and edit the file you have open.
No plugin is needed: the server talks to Figma's Plugin API inside the tab.

```bash
claude mcp add --transport http fig-linux http://127.0.0.1:3845/mcp
```

- Reading is on by default (`get_metadata`, `get_design_context`, `get_screenshot`, `get_variable_defs`, ...).
- Writing (`use_figma`, `connect_frames`, `disconnect_frames`, ...) is off by default. Turn it on in
  **Settings → Integrations → Allow editing the open file** and close Settings; it applies without a restart.
  Anything on your machine can then edit the open file, so consider requiring a token.
- Prototype: `get_prototype_flows` lists the connections between frames, `connect_frames` and
  `disconnect_frames` change them.
- The same tab turns the server on or off, changes the port, requires an access token (every request then carries
  `Authorization: Bearer <token>`), shows the server status and the list of tools, and copies the `claude mcp add` command.
  The settings live under `"mcp"` in `~/.config/fig-linux/settings.json`.

The Plugin API only exists in files you can **edit**. Version history decoding needs a newer Node
than Electron 30 ships, so `get_version_tree` and `get_version_diff` do not work yet.

## What's new in 0.13.0

- **MCP server** built in, with read, write and Figma AI tools, and **prototype** tools to link frames.
- **Integrations** tab in Settings to control the MCP server.
- **Faster startup and lower memory:** restored tabs load only when you open them (**Settings → General → Load restored tabs only when opened**), `settings.json` is written atomically and grouped, and themes are applied faster in each tab.
- Fixes: the white theme broke on a fresh install (themes now apply before the download), closing the last window did not save the open tabs, and an error on navigation in file tabs.

## Credits

fig-linux is based on [figma-linux](https://github.com/Figma-Linux/figma-linux)
by Chugunov Roman and contributors. The MCP server is adapted from
[figma-linux-next](https://github.com/arximus88/figma-linux-next).

## License

GPL-2.0, see [LICENSE](LICENSE).
