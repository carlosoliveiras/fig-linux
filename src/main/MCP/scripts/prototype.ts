/**
 * scripts/prototype.ts — prototype connections (the arrows between frames).
 *
 * Added in fig-linux, not part of figma-linux-next. Everything goes through the
 * Plugin API of the page: `node.reactions` / `setReactionsAsync` and
 * `page.flowStartingPoints`. The write scripts are bodies for use_figma `code`
 * mode, so they run in its single undo step and roll back on error.
 *
 * shortcut: not yet checked against every Figma build; reactions are only
 * available when the file is editable. Verify with get_prototype_flows after a change.
 */

import { PLUGIN_API_UNAVAILABLE } from "./helpers";

/** Shared by the scripts: finds a node by id with either Plugin API flavour. */
const NODE_BY_ID = `
  async function byId(id) {
    return figma.getNodeByIdAsync ? await figma.getNodeByIdAsync(id) : figma.getNodeById(id);
  }
  async function setReactions(node, reactions) {
    if (node.setReactionsAsync) await node.setReactionsAsync(reactions);
    else node.reactions = reactions;
  }
`;

/** Read-only: every frame's reactions and the flow starting points of the page. */
export const GET_PROTOTYPE_FLOWS_SCRIPT = (pageId: string | null) => `
(async function () {
  const figma = window.figma;
  if (!figma) return { error: ${PLUGIN_API_UNAVAILABLE} };
  try {
    ${NODE_BY_ID}
    let page = figma.currentPage;
    if (${JSON.stringify(pageId)}) {
      page = await byId(${JSON.stringify(pageId)});
      if (!page || page.type !== "PAGE") return { error: "Not a page id: " + ${JSON.stringify(
        pageId,
      )} };
      if (page.loadAsync) await page.loadAsync();
    }
    const connections = [];
    const visit = async function (node, depth) {
      const reactions = node.reactions;
      if (Array.isArray(reactions)) {
        for (const r of reactions) {
          const actions = r.actions || (r.action ? [r.action] : []);
          for (const a of actions) {
            if (!a) continue;
            connections.push({
              from: { id: node.id, name: node.name },
              trigger: r.trigger ? r.trigger.type : null,
              action: a.type,
              navigation: a.navigation || null,
              to: a.destinationId || null,
              transition: a.transition ? a.transition.type : null,
              url: a.url || undefined,
            });
          }
        }
      }
      if (depth < 12 && node.children) for (const c of node.children) await visit(c, depth + 1);
    };
    for (const child of page.children) await visit(child, 0);
    return {
      page: { id: page.id, name: page.name },
      flowStartingPoints: page.flowStartingPoints || [],
      connections: connections,
    };
  } catch (e) {
    return { error: (e && e.message) || String(e) };
  }
})()
`;

export interface ConnectArgs {
  fromId: string;
  toId: string;
  trigger: string;
  navigation: string;
  transition: string | null;
  duration: number;
  flowName: string | null;
  replace: boolean;
}

/** use_figma `code` body: adds one NODE reaction from `fromId` to `toId`. */
export const CONNECT_FRAMES_CODE = (a: ConnectArgs) => `
${NODE_BY_ID}
const a = ${JSON.stringify(a)};
const from = await byId(a.fromId);
const to = await byId(a.toId);
if (!from) throw new Error("Source node " + a.fromId + " not found");
if (!to) throw new Error("Destination node " + a.toId + " not found");
if (!("reactions" in from)) throw new Error("Source " + from.type + " cannot have prototype connections");
if (to.type !== "FRAME" && to.type !== "COMPONENT" && to.type !== "COMPONENT_SET" && to.type !== "SECTION" && to.type !== "INSTANCE") {
  throw new Error("Destination must be a top-level frame, got " + to.type);
}
const trigger = { type: a.trigger };
if (a.trigger === "AFTER_TIMEOUT") trigger.timeout = 1000;
const action = { type: "NODE", destinationId: a.toId, navigation: a.navigation, transition: null, preserveScrollPosition: false };
if (a.transition) {
  action.transition = { type: a.transition, easing: { type: "EASE_OUT" }, duration: a.duration };
  if (a.transition === "MOVE_IN" || a.transition === "MOVE_OUT" || a.transition === "PUSH" || a.transition === "SLIDE_IN" || a.transition === "SLIDE_OUT") {
    action.transition.direction = "LEFT";
    action.transition.matchLayers = false;
  }
}
const kept = a.replace ? [] : Array.from(from.reactions);
await setReactions(from, kept.concat([{ trigger: trigger, actions: [action] }]));
let flow = null;
if (a.flowName) {
  let page = from;
  while (page && page.type !== "PAGE") page = page.parent;
  if (!page) throw new Error("Source is not on a page");
  const points = Array.from(page.flowStartingPoints || []).filter(function (p) { return p.nodeId !== a.fromId; });
  points.push({ nodeId: a.fromId, name: a.flowName });
  page.flowStartingPoints = points;
  flow = a.flowName;
}
return { connected: { from: from.id, to: to.id, trigger: a.trigger, navigation: a.navigation }, flowStart: flow, reactions: from.reactions.length };
`;

/** use_figma `code` body: removes the connections of `fromId` (all, or only those to `toId`). */
export const DISCONNECT_FRAMES_CODE = (fromId: string, toId: string | null) => `
${NODE_BY_ID}
const from = await byId(${JSON.stringify(fromId)});
const toId = ${JSON.stringify(toId)};
if (!from) throw new Error("Node " + ${JSON.stringify(fromId)} + " not found");
if (!("reactions" in from)) throw new Error("Node has no prototype connections");
const before = Array.from(from.reactions);
const after = toId
  ? before.filter(function (r) {
      const acts = r.actions || (r.action ? [r.action] : []);
      return !acts.some(function (x) { return x && x.destinationId === toId; });
    })
  : [];
await setReactions(from, after);
return { removed: before.length - after.length, remaining: after.length };
`;
