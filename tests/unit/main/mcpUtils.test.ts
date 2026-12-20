import { describe, expect, it } from "vitest";
import {
  fileKeysOfUrl,
  readFileKeyArg,
  urlMatchesFileKey,
} from "../../../src/main/MCP/utils/fileKey";
import { normalizeNodeId } from "../../../src/main/MCP/utils/nodeId";
import { generateAuthToken, isAuthExempt, isAuthorized } from "../../../src/main/MCP/utils/auth";

const KEY = "AbCdEfGhIjKlMnOpQrStUv";

describe("fileKey", () => {
  it("reads the key from a figma url", () => {
    expect(fileKeysOfUrl(`https://www.figma.com/design/${KEY}/Name?node-id=1-2`)).toEqual([KEY]);
    expect(fileKeysOfUrl("https://www.figma.com/design/new")).toEqual([]);
    expect(fileKeysOfUrl("https://example.com/design/" + KEY)).toEqual([]);
    expect(fileKeysOfUrl("garbage")).toEqual([]);
  });
  it("matches a tab to a key", () => {
    expect(urlMatchesFileKey(`https://www.figma.com/file/${KEY}/x`, KEY)).toBe(true);
    expect(urlMatchesFileKey(`https://www.figma.com/file/${KEY}/x`, "other")).toBe(false);
  });
  it("accepts a bare key or a pasted url and rejects the rest", () => {
    expect(readFileKeyArg(undefined)).toBeUndefined();
    expect(readFileKeyArg(KEY)).toBe(KEY);
    expect(readFileKeyArg(`https://www.figma.com/design/${KEY}/x`)).toBe(KEY);
    expect(() => readFileKeyArg(12)).toThrow();
    expect(() => readFileKeyArg("???")).toThrow();
  });
});

describe("nodeId", () => {
  it("swaps hyphens for colons", () => {
    expect(normalizeNodeId("123-456")).toBe("123:456");
    expect(normalizeNodeId("1:2")).toBe("1:2");
    expect(normalizeNodeId(undefined)).toBeNull();
  });
});

describe("auth", () => {
  it("accepts only the right bearer token and fails closed without one", () => {
    const token = generateAuthToken();

    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(isAuthorized(`Bearer ${token}`, token)).toBe(true);
    expect(isAuthorized("Bearer nope", token)).toBe(false);
    expect(isAuthorized(undefined, token)).toBe(false);
    expect(isAuthorized(`Bearer ${token}`, "")).toBe(false);
  });
  it("exempts only preflight and token-in-url paths", () => {
    expect(isAuthExempt("OPTIONS", "/mcp")).toBe(true);
    expect(isAuthExempt("GET", "/assets/abc")).toBe(true);
    expect(isAuthExempt("POST", "/upload/abc")).toBe(true);
    expect(isAuthExempt("POST", "/mcp")).toBe(false);
  });
});
