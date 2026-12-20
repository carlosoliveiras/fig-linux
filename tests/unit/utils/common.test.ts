import { describe, expect, it } from "vitest";
import { keysToCamelCase, keysToKebabCase } from "Utils/Common/object";
import { HexToRgb, isHex, isRgb, isValidColor } from "Utils/Render/color";
import {
  isAppAuthLink,
  isFigmaProtocolUrl,
  isValidProjectLink,
  normalizeUrl,
  parseURL,
} from "Utils/Common/url";

describe("object keys", () => {
  it("converts kebab-case to camelCase and back", () => {
    const kebab = { "bg-panel": "#fff", "fg-toolbar-active": "#000" };
    const camel = keysToCamelCase(kebab);

    expect(camel).toEqual({ bgPanel: "#fff", fgToolbarActive: "#000" });
    expect(keysToKebabCase(camel)).toEqual(kebab);
  });
});

describe("color", () => {
  it("recognises hex and rgb", () => {
    expect(isHex("#fff")).toBe(true);
    expect(isHex("#18a0fb")).toBe(true);
    expect(isHex("18a0fb")).toBe(false);
    expect(isRgb("rgb(1, 2, 3)")).toBe(true);
    expect(isValidColor("nope")).toBe(false);
  });
  it("turns hex into rgb", () => {
    expect(HexToRgb("#18a0fb")).toBe("rgb(24, 160, 251)");
    expect(HexToRgb("#fff")).toBe("rgb(255, 255, 255)");
    expect(HexToRgb("red")).toBe("red");
  });
});

describe("url", () => {
  it("maps figma:// links to the homepage", () => {
    expect(isFigmaProtocolUrl("figma://file/abc")).toBe(true);
    expect(normalizeUrl("figma://file/abc")).toBe("https://www.figma.com/file/abc");
    expect(normalizeUrl("https://example.com")).toBe("https://example.com");
  });
  it("detects project and auth links", () => {
    expect(isValidProjectLink("https://www.figma.com/file/abc/x")).toBe(true);
    expect(isValidProjectLink("https://example.com/file/abc")).toBe(false);
    expect(isAppAuthLink("figma://app_auth/redeem?g_secret=s")).toBe(true);
  });
  it("parseURL returns undefined for garbage", () => {
    expect(parseURL("not a url")).toBeUndefined();
    expect(parseURL("https://figma.com")?.hostname).toBe("figma.com");
  });
});
