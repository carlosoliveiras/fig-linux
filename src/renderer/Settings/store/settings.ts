import { writable } from "svelte/store";

function createSettings() {
  const { subscribe, update, set } = writable<Types.SettingsInterface>();

  return {
    set: (settings: Types.SettingsInterface) =>
      set({
        ...settings,
        mcp: {
          serverEnabled: true,
          serverPort: 3845,
          enableWriteTools: false,
          enableAiTools: false,
          requireAuth: false,
          ...settings.mcp,
        },
        app: {
          ...settings.app,
          themeDropdownOpen: settings.app.themeDropdownOpen ?? true,
          creatorsThemesDropdownOpen: settings.app.creatorsThemesDropdownOpen ?? false,
          useOldPreviewer: settings.app.useOldPreviewer ?? false,
          lazyRestoreTabs: settings.app.lazyRestoreTabs ?? true,
          dontShowTutorialCreator: settings.app.dontShowTutorialCreator ?? false,
        },
      }),
    subscribe,
    trim: () =>
      update((current) => {
        current.app.commandSwitches = current.app.commandSwitches.filter((s) => s.switch !== "");
        return current;
      }),
  };
}

export const settings = createSettings();
