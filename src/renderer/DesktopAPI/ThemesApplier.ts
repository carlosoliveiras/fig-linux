import * as E from "electron";
import { DEFAULT_THEME, SELECTORS_TO_IGNORE, PROPS_WITH_COLOR, CHROME_GPU } from "Const";
import { variablesColorsMap } from "Utils/Common";

interface RuleContext {
  /** CSS appended as one <style> element after the pass. */
  extraRules: string[];
  /** Keeps `rule` in the themed set and gives it the palette. */
  applyToRule: (rule: CSSStyleRule) => void;
}

const ignoredSelector = (selector: string) => selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One test replaces a `selector.includes(...)` loop over every ignored selector. */
const IGNORED_SELECTORS = new RegExp(SELECTORS_TO_IGNORE.map(ignoredSelector).join("|"));

const COLOR_PROPS = [
  "color",
  "backgroundColor",
  "fill",
  "stroke",
  "boxShadow",
  "borderBottomColor",
  "borderRightColor",
  "borderTopColor",
  "borderLeftColor",
];
const hasColorProperty = (style: CSSStyleDeclaration): boolean =>
  COLOR_PROPS.some((prop) => style[prop as never] != "");

const setStyle = (rule: CSSStyleRule, props: Record<string, string>) => {
  for (const [key, value] of Object.entries(props)) {
    rule.style[key as never] = value as never;
  }
};

/**
 * Fixes for Figma rules the generic color mapping misses. The order matters:
 * several can match one selector and the later write wins.
 */
const RULE_FIXES: Array<[RegExp, (rule: CSSStyleRule, ctx: RuleContext) => void]> = [
  [
    /option_button--toggled|segmented_control--segmentSelected/,
    (r) => setStyle(r, { "background-color": "var(--bg-panel-hover)" }),
  ],
  [/searchIcon/, (r) => setStyle(r, { fill: "var(--fg-toolbar)" })],
  [/base_upgrade_section--content/, (r) => setStyle(r, { "background-color": "var(--borders)" })],
  [
    /tool_bar--toolBarRightSide|pages_panel--pageRowSelected/,
    (r) => setStyle(r, { fill: "var(--text-active)", "background-color": "var(--bg-panel-hover)" }),
  ],
  [
    /community_hub_link--communityArrow|new_file_creation_topbar--plusIcon|timer_view--plusIcon|delightful_toolbar--verticalButton/,
    (r) => setStyle(r, { fill: "var(--text-active)" }),
  ],
  [
    /new_file_creation_topbar--importIcon|close_button--closeX|new_file_creation_topbar--plusIcon|option_button--_optionButton|raw_components--_iconButton|object_row--layerIcon|segmented_control--icon/,
    (r) => setStyle(r, { color: "var(--text-active)", fill: "var(--text-active)" }),
  ],
  [
    /search--searchInput__OLD|type_panel--fontPickerTextStyle|public-DraftEditorPlaceholder-root|css_builder_color--colorTextSecondary/,
    (r) => setStyle(r, { color: "var(--text)" }),
  ],
  [
    /optionDisabled|formatted_expanding_textarea--placeholder|expanding_textarea--expandingTextarea--*::placeholder/,
    (r, c) => c.extraRules.push(`${r.selectorText} { color: var(--text-disabled); }`),
  ],
  [/filename_view--pageTitle/, (r) => setStyle(r, { color: "var(--fg-header)" })],
  [/starter_kit_ui--option/, (r) => setStyle(r, { color: "black" })],
  [
    /.navbar--workspaceSubtitle/,
    (r, c) => c.extraRules.push(`${r.selectorText} { color: var(--fg-header); }`),
  ],
  [
    /upgrade_section--icon/,
    (_, c) =>
      c.extraRules.push(`span[class*="upgrade_section--icon"] > svg > path { fill: var(--text); }`),
  ],
  [
    /user_view--devTokenNew|community_hub_banner--bannerIcon|full_width_page--closeMenu/,
    (r, c) => c.extraRules.push(`${r.selectorText} svg path { fill: var(--text) !important; }`),
  ],
  [/basic_form--textInput/, (r) => setStyle(r, { backgroundColor: "var(--bg-panel)" })],
  [
    /step_breadcrumb--stepTitle|account_switcher--dropdownButtonContent|time_display--timeDisplay|.ai_modal--input.+placeholder|colorTextTertiary|css_builder_backgroundColor--colorBgPressed/,
    (r) => setStyle(r, { color: "var(--text-active)" }),
  ],
  [
    /toolbar_view--shareButton|basic_form--primaryBtn/,
    (r) => setStyle(r, { color: "var(--fg-toolbar-active)" }),
  ],
  [
    /time_display--timeInput/,
    (r, c) => c.extraRules.push(`input${r.selectorText} { color: var(--text-disabled) }`),
  ],
  [/.data-preferred-theme=.{3,20}\s?navbar--navbarContainer/, (r, c) => c.applyToRule(r)],
  [
    /dlt_submenu--chevronButtonIcon|dlt_hoverable_icon--chevron|delightful_toolbar--connectorIcon/,
    (r, c) => c.extraRules.push(`${r.selectorText} > svg > path { fill: var(--text-active); }`),
  ],
  [
    /file_browser_layout--fileBrowserPageViewContainer|browse_templates_modal/,
    (r, c) => {
      const sel = r.selectorText;

      c.extraRules.push(
        `${sel}::-webkit-scrollbar { width: 8px; height: 8px; background: transparent; }`,
        `${sel}::-webkit-scrollbar-corner { display: none; }`,
        `${sel}::-webkit-scrollbar-thumb { background: var(--color-scrollbar, rgba(179, 179, 179, 0.5)); border-radius: 10px; }`,
      );
    },
  ],
];

const ANY_RULE_FIX = new RegExp(RULE_FIXES.map(([pattern]) => pattern.source).join("|"));

export class ThemesApplier {
  private currentTheme: Themes.Theme;
  private targetElements: Set<HTMLElement | CSSStyleRule> = new Set();

  constructor() {
    this.currentTheme = structuredClone(DEFAULT_THEME);

    E.ipcRenderer.invoke("themesIsDisabled").then((disabled) => {
      if (disabled) {
        return;
      }

      this.registerEvents();
    });
  }

  private registerEvents() {
    E.ipcRenderer.on("loadCurrentTheme", (_, theme) => {
      this.changePalette(theme);
    });
  }
  public registerEventsForPreview() {
    E.ipcRenderer.on("getThemeCreatorPalette", (_, palette: Themes.Palette) => {
      this.applyPalette(palette);
    });
  }

  private changePalette(theme: Themes.Theme) {
    this.currentTheme = theme;

    this.setThemeVariables();
  }

  private getCoreStylesheet(): Themes.CSSRuleListCustom {
    const css: any = document.styleSheets;
    let coreStylesheet;

    Object.keys(css).forEach((key) => {
      const cssFileUrl = css[key].href;

      if (cssFileUrl && cssFileUrl.includes("figma_app")) {
        coreStylesheet = css[key].cssRules;
      }
    });

    return coreStylesheet;
  }

  private setThemeVariables() {
    for (const el of this.targetElements) {
      this.applyPalette(this.currentTheme.palette, el);
    }
  }
  private applyPalette(palette: Themes.Palette, el: HTMLElement | CSSStyleRule = document.body) {
    const keys = Object.keys(palette);

    for (const key of keys) {
      const value = palette[key];
      el.style.setProperty(`--${key}`, value);

      if (key === "bg-header-control") {
        el.style.setProperty("--color-bg-toolbar-secondary", value);
        // el.style.setProperty("--bg-overlay-active", value);
        el.style.setProperty("--color-bg-toolbar-tertiary", value);
      }
      if (key === "bg-toolbar-active") {
        el.style.setProperty("--bg-primary-btn", value);
        el.style.setProperty("--color-bg-brand", value);
        // el.style.setProperty("--bg-overlay-active", value);
        el.style.setProperty("--color-border-toolbar-selected", value);
        el.style.setProperty("--color-bg-toolbar-selected", value);
        el.style.setProperty("--color-border-selected", value);
        el.style.setProperty("--color-bg-menu-selected", value);
        el.style.setProperty("--color-bg-menu-selected-hover", value);
        el.style.setProperty("--color-bg-menu-selected-pressed", value);
      }
      if (key === "fg-overlay") {
        el.style.setProperty("--color-icon-menu", value);
        el.style.setProperty("--fg-overlay", value);
        el.style.setProperty("--fg-overlay-right", value);
      }
      if (key === "bg-toolbar-hover") {
        el.style.setProperty("--color-bg-toolbar-hover", value);
      }
      if (key === "fg-tab-hover") {
        el.style.setProperty("--color-text-toolbar-hover", value);
      }
      if (key === "fg-toolbar") {
        el.style.setProperty("--color-icon-toolbar", value);
        el.style.setProperty("--color-text-toolbar-secondary", value);
      }
      if (key === "fg-toolbar-hover") {
        el.style.setProperty("--color-icon-toolbar-hover", value);
      }
      if (key === "fg-toolbar-active") {
        el.style.setProperty("--fg-overlay-active", value);
        el.style.setProperty("--color-text-menu-hover", value);
        el.style.setProperty("--color-icon-toolbar-onselected", value);
        el.style.setProperty("--color-text-onbrand", value);
        // el.style.setProperty("--color-icon-toolbar", value);
        el.style.setProperty("--color-icon-toolbar-tertiary", value);
        el.style.setProperty("--color-icon-toolbar-hover", value);
      }
      if (key === "text-disabled") {
        el.style.setProperty("--fg-overlay-secondary", value);
        el.style.setProperty("--fg-toolbar-placeholder", value);
        el.style.setProperty("--color-icon-disabled", value);
      }
      if (key === "borders") {
        el.style.setProperty("--fg-overlay-sep", value);
        el.style.setProperty("--color-border-toolbar", value);
      }
      if (key === "text") {
        el.style.setProperty("--color-icon", value);
        el.style.setProperty("--color-icon-brand", value);
        el.style.setProperty("--color-icon-secondary", value);
        el.style.setProperty("--color-icon-tertiary", value);
      }
      if (key === "text-active") {
        el.style.setProperty("--color-icon-hover", value);
        el.style.setProperty("--color-text-secondary-hover", value);
        el.style.setProperty("--color-text-hover", value);
        el.style.setProperty("--color-icon-onselected", value);
      }
      if (key === "bg-panel-hover") {
        el.style.setProperty("--color-bg-pressed", value);
        el.style.setProperty("--color-bg-tertiary", value);
      }
      if (key === "fg-component") {
        el.style.setProperty("--color-icon-component", value);
        el.style.setProperty("--color-text-component", value);
      }
      if (key === "fg-component-disabled") {
        el.style.setProperty("--color-icon-component-secondary", value);
        el.style.setProperty("--color-text-component-secondary", value);
        el.style.setProperty("--color-icon-component-tertiary", value);
        el.style.setProperty("--color-text-component-tertiary", value);
      }
      if (key === "bg-beta-label") {
        el.style.setProperty("--color-bg-info", value);
      }
    }

    el.style.setProperty("background-color", "var(--bg-panel)");

    el.style.setProperty("--color-bg", "var(--bg-panel)");
    el.style.setProperty("--color-bg-toolbar", "var(--bg-toolbar)");
    el.style.setProperty("--color-text", "var(--text)");
    el.style.setProperty("--color-text-secondary", "var(--text)");
    el.style.setProperty("--color-border", "var(--borders)");
    el.style.setProperty("--color-border-menu", "var(--borders)");
    el.style.setProperty("--color-conditionalborder", "var(--borders)");
    el.style.setProperty("--color-border-tooltip", "var(--borders)");
    el.style.setProperty("--color-text-disabled", "var(--text-disabled)");
    el.style.setProperty("--color-bg-selected-secondary", "var(--bg-panel)");
    el.style.setProperty("--color-bg-selected", "var(--bg-panel-hover)");
    el.style.setProperty("--color-text-toolbar", "var(--text)");
    el.style.setProperty("--color-bg-hover", "var(--bg-panel-hover)");
    el.style.setProperty("--color-bg-secondary", "var(--bg-panel-hover)");
    el.style.setProperty("--color-bg-tooltip", "var(--bg-overlay)");
    el.style.setProperty("--ui2-button-color-bg-disabled", "var(--borders)");
  }

  public init() {
    this.targetElements.add(document.body);

    const figmaCoreStylesheet = this.getCoreStylesheet();
    if (location.href.match(CHROME_GPU)) {
      const newStyles = document.createElement("style");
      newStyles.textContent = "html { background-color: cadetblue; }";

      document.head.appendChild(newStyles);
    }

    if (!figmaCoreStylesheet) {
      return;
    }

    const additionStyleRules: string[] = [
      "#react-page { background-color: var(--bg-panel); }",
      `span[class*="action_option--shortcut"] { color: var(--fg-overlay); }`,
      `div[class*="file_browser_page_view"] { background-color: var(--bg-panel) !important; }`,
      `input[class*="sidebar_search--searchInput"]::placeholder { color: var(--text-active); }`,
    ];

    this.setThemeVariables();

    const ctx: RuleContext = {
      extraRules: additionStyleRules,
      applyToRule: (rule) => {
        this.targetElements.add(rule);
        this.applyPalette(this.currentTheme.palette, rule);
      },
    };

    for (const cssRule of figmaCoreStylesheet) {
      const selector = cssRule.selectorText;

      if (selector == undefined || IGNORED_SELECTORS.test(selector)) {
        continue;
      }

      if (hasColorProperty(cssRule.style)) {
        for (const colorProp of PROPS_WITH_COLOR) {
          const colorValue = cssRule.style[colorProp];

          if (colorValue != "" && Object.hasOwn(variablesColorsMap, colorValue)) {
            cssRule.style[colorProp] = `${variablesColorsMap[colorValue]}`;
          }
        }
      }

      // Most rules match none of the fixes: one test tells.
      if (!ANY_RULE_FIX.test(selector)) {
        continue;
      }

      for (const [pattern, fix] of RULE_FIXES) {
        if (pattern.test(selector)) {
          fix(cssRule, ctx);
        }
      }
    }
    additionStyleRules.push(
      `button[class*=css_builder--colorBgPressed] { color: var(--fg-toolbar-active); }`,
    );
    additionStyleRules.push(`input { color: var(--text-active); }`);

    if (additionStyleRules.length) {
      const newStyles = document.createElement("style");
      newStyles.textContent = additionStyleRules.join("\n");

      document.head.appendChild(newStyles);
    }
  }
}

export const themes = new ThemesApplier();
