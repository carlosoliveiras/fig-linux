import { describe, expect, it } from "vitest";
import { variablesColorsMap } from "Utils/Common";

const mapped = Object.keys(variablesColorsMap)[0];

/** Selectors that hit every branch of ThemesApplier.init, plus ones that hit none. */
const SELECTORS = [
  ".option_button--toggled--x",
  ".segmented_control--segmentSelected--x",
  ".search--searchIcon--x",
  ".base_upgrade_section--content--x",
  ".tool_bar--toolBarRightSide--x",
  ".pages_panel--pageRowSelected--x",
  ".community_hub_link--communityArrow--x",
  ".delightful_toolbar--verticalButton--x",
  ".close_button--closeX--x",
  ".raw_components--_iconButton--x",
  ".object_row--layerIcon--x",
  ".search--searchInput__OLD",
  ".type_panel--fontPickerTextStyle--x",
  ".css_builder_color--colorTextSecondary--x",
  ".x--optionDisabled",
  ".formatted_expanding_textarea--placeholder--x",
  ".filename_view--pageTitle--x",
  ".starter_kit_ui--option--x",
  ".navbar--workspaceSubtitle--x",
  ".upgrade_section--icon--x",
  ".user_view--devTokenNew--x",
  ".basic_form--textInput--x",
  ".step_breadcrumb--stepTitle--x",
  ".time_display--timeDisplay--x",
  ".css_builder_backgroundColor--colorBgPressed--x",
  ".toolbar_view--shareButton--x",
  ".basic_form--primaryBtn--x",
  ".time_display--timeInput--x",
  '[data-preferred-theme="dark"] .navbar--navbarContainer--x',
  ".dlt_submenu--chevronButtonIcon--x",
  ".delightful_toolbar--connectorIcon--x",
  ".file_browser_layout--fileBrowserPageViewContainer--x",
  ".browse_templates_modal--x",
  // ignored by SELECTORS_TO_IGNORE
  ".action--unfaded.option_button--toggled",
  ".header--header--abc .close_button--closeX",
  // no match at all
  ".something_else--x",
  ".plain",
];

function fakeStyle() {
  const props: Record<string, string> = {};

  return {
    color: "",
    backgroundColor: "",
    fill: "",
    stroke: "",
    boxShadow: "",
    borderBottomColor: "",
    borderRightColor: "",
    borderLeftColor: "",
    borderTopColor: "",
    setProperty: (k: string, v: string) => (props[k] = v),
    __props: props,
  } as Record<string, any>;
}

describe("ThemesApplier.init", () => {
  it("styles the Figma rules the same way as before", async () => {
    const rules = SELECTORS.flatMap((selectorText, i) => {
      const plain = { selectorText, style: fakeStyle() };
      const colored = {
        selectorText,
        style: Object.assign(fakeStyle(), { color: mapped, fill: "#123456" }),
      };

      return i % 2 ? [plain, colored] : [colored, plain];
    });
    const body = { style: fakeStyle() };
    const appended: string[] = [];

    (globalThis as any).location = { href: "https://www.figma.com/files" };
    (globalThis as any).document = {
      body,
      head: { appendChild: (el: { textContent: string }) => appended.push(el.textContent) },
      createElement: () => ({ textContent: "" }),
      styleSheets: { 0: { href: "https://static.figma.com/figma_app.css", cssRules: rules } },
    };

    const { themes } = await import("../../../src/renderer/DesktopAPI/ThemesApplier");
    themes.init();

    const result = {
      body: body.style.__props,
      appended,
      rules: rules.map((r) => ({ s: r.selectorText, ...r.style, setProperty: undefined })),
    };

    expect(JSON.stringify(result, null, 1)).toMatchSnapshot();
  });
});
