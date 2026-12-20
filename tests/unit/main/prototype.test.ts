import { describe, expect, it } from "vitest";
import {
  CONNECT_FRAMES_CODE,
  DISCONNECT_FRAMES_CODE,
  GET_PROTOTYPE_FLOWS_SCRIPT,
} from "../../../src/main/MCP/scripts/prototype";

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

/** A page with two frames and the slice of the Plugin API the scripts use. */
function fakeFigma() {
  const page: any = {
    id: "0:1",
    name: "Page 1",
    type: "PAGE",
    flowStartingPoints: [],
    children: [],
  };
  const frame = (id: string): any => ({
    id,
    name: id,
    type: "FRAME",
    parent: page,
    reactions: [],
    async setReactionsAsync(r: unknown[]) {
      this.reactions = r;
    },
  });
  const a = frame("1:2");
  const b = frame("1:3");
  page.children = [a, b];
  const nodes: Record<string, any> = { "1:2": a, "1:3": b, "0:1": page };

  return {
    a,
    b,
    page,
    figma: { currentPage: page, getNodeByIdAsync: async (id: string) => nodes[id] },
  };
}

const args = {
  fromId: "1:2",
  toId: "1:3",
  trigger: "ON_CLICK",
  navigation: "NAVIGATE",
  transition: "MOVE_IN" as string | null,
  duration: 0.3,
  flowName: "Main" as string | null,
  replace: false,
};

const run = (code: string, figma: unknown) => new AsyncFunction("figma", code)(figma);

describe("prototype scripts", () => {
  it("connects two frames and marks the flow start", async () => {
    const { a, page, figma } = fakeFigma();
    const result = await run(CONNECT_FRAMES_CODE(args), figma);

    expect(result.connected).toMatchObject({ from: "1:2", to: "1:3", trigger: "ON_CLICK" });
    expect(a.reactions).toHaveLength(1);
    expect(a.reactions[0].actions[0]).toMatchObject({ type: "NODE", destinationId: "1:3" });
    expect(a.reactions[0].actions[0].transition.type).toBe("MOVE_IN");
    expect(page.flowStartingPoints).toEqual([{ nodeId: "1:2", name: "Main" }]);
  });

  it("adds to existing connections unless replace is set", async () => {
    const { a, figma } = fakeFigma();
    await run(CONNECT_FRAMES_CODE({ ...args, flowName: null }), figma);
    await run(CONNECT_FRAMES_CODE({ ...args, flowName: null }), figma);
    expect(a.reactions).toHaveLength(2);
    await run(CONNECT_FRAMES_CODE({ ...args, flowName: null, replace: true }), figma);
    expect(a.reactions).toHaveLength(1);
  });

  it("rejects a missing node", async () => {
    const { figma } = fakeFigma();
    await expect(run(CONNECT_FRAMES_CODE({ ...args, toId: "9:9" }), figma)).rejects.toThrow(
      /not found/,
    );
  });

  it("disconnects all, or only those to one frame", async () => {
    const { a, figma } = fakeFigma();
    await run(CONNECT_FRAMES_CODE({ ...args, flowName: null }), figma);
    expect((await run(DISCONNECT_FRAMES_CODE("1:2", "9:9"), figma)).removed).toBe(0);
    expect((await run(DISCONNECT_FRAMES_CODE("1:2", "1:3"), figma)).removed).toBe(1);
    expect(a.reactions).toHaveLength(0);
  });

  it("lists connections and flow starting points", async () => {
    const { figma } = fakeFigma();
    await run(CONNECT_FRAMES_CODE(args), figma);
    (globalThis as any).window = { figma };
    try {
      const out = await (0, eval)(GET_PROTOTYPE_FLOWS_SCRIPT(null));

      expect(out.page).toEqual({ id: "0:1", name: "Page 1" });
      expect(out.flowStartingPoints).toEqual([{ nodeId: "1:2", name: "Main" }]);
      expect(out.connections).toMatchObject([
        { from: { id: "1:2" }, to: "1:3", navigation: "NAVIGATE" },
      ]);
    } finally {
      delete (globalThis as any).window;
    }
  });
});
