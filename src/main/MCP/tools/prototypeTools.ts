/**
 * tools/prototypeTools.ts — prototype connection tools (fig-linux addition).
 */

import type { ToolDefinition } from "../types";

export const TRIGGERS = ["ON_CLICK", "ON_HOVER", "ON_PRESS", "ON_DRAG", "AFTER_TIMEOUT"];
export const NAVIGATIONS = ["NAVIGATE", "OVERLAY", "SWAP", "SCROLL_TO", "CHANGE_TO"];
export const TRANSITIONS = [
  "DISSOLVE",
  "SMART_ANIMATE",
  "MOVE_IN",
  "MOVE_OUT",
  "PUSH",
  "SLIDE_IN",
  "SLIDE_OUT",
];

export const GET_PROTOTYPE_FLOWS_TOOL: ToolDefinition = {
  name: "get_prototype_flows",
  description:
    "Lists the prototype connections (the arrows between frames) of a page: source layer, " +
    "trigger, action, destination frame and transition, plus the page's flow starting points. " +
    "Without pageId it reads the current page. Use it to see how screens are linked before " +
    "changing them with connect_frames / disconnect_frames.",
  inputSchema: {
    type: "object",
    properties: {
      pageId: { type: "string", description: "Page id ('0:1'). Omit for the current page." },
    },
  },
};

export const PROTOTYPE_WRITE_TOOLS: ToolDefinition[] = [
  {
    name: "connect_frames",
    description:
      "Links one layer or frame to a destination frame with a prototype connection, like " +
      "dragging the arrow in Prototype mode. Adds to the existing connections of the source " +
      "unless replace is true. Set flowName to also make the source a flow starting point. " +
      "Runs as one undo step. ⚠ This is a WRITE tool that modifies the file.",
    inputSchema: {
      type: "object",
      properties: {
        fromId: {
          type: "string",
          description: "ID of the source layer (a frame, or a button inside one).",
        },
        toId: { type: "string", description: "ID of the destination top-level frame." },
        trigger: { type: "string", enum: TRIGGERS, description: "Default ON_CLICK." },
        navigation: { type: "string", enum: NAVIGATIONS, description: "Default NAVIGATE." },
        transition: {
          type: "string",
          enum: TRANSITIONS,
          description: "Optional animation. Omit for an instant change.",
        },
        duration: { type: "number", description: "Transition length in seconds (default 0.3)." },
        flowName: {
          type: "string",
          description: "Also make the source frame a flow starting point with this name.",
        },
        replace: {
          type: "boolean",
          description: "Replace the source's existing connections instead of adding one.",
        },
      },
      required: ["fromId", "toId"],
    },
  },
  {
    name: "disconnect_frames",
    description:
      "Removes prototype connections from a layer: all of them, or only those that lead to " +
      "toId. Runs as one undo step. ⚠ This is a WRITE tool that modifies the file.",
    inputSchema: {
      type: "object",
      properties: {
        fromId: { type: "string", description: "ID of the source layer." },
        toId: { type: "string", description: "Only remove connections to this frame." },
      },
      required: ["fromId"],
    },
  },
];
