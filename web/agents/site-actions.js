// What this site's own agent may do on its own page.
import { stockAction } from "./bridge/stock-action.js";

const fillRequest = {
  name: "fill_request",
  description: "Put a blood group and a number of units in the request on the page, for the person to check. It asks no one: the person presses the button.",
  effect: "write",
  inputSchema: {
    type: "object",
    properties: { group: stockAction.inputSchema.properties.group, units: { type: "integer", minimum: 1, maximum: 10, description: "How many units." } },
    required: ["group", "units"],
    additionalProperties: false,
  },
  execute(request) {
    window.dispatchEvent(new CustomEvent("fill-request", { detail: request }));
    return { ok: true, ...request };
  },
};

const recordReply = {
  name: "record_reply",
  description: "Write down what the visitor's own site replied, for the page to show. It changes nothing else.",
  effect: "write",
  inputSchema: {
    type: "object",
    properties: {
      status: { type: "string", enum: ["has", "no", "cannot_help", "unclear"], description: "What the reply says." },
      units: { type: "integer", minimum: 0, maximum: 9999, description: "How many units it says it has, or 0." },
      quote: { type: "string", maxLength: 300, description: "The words of the reply that show this, copied exactly." },
    },
    required: ["status", "units", "quote"],
    additionalProperties: false,
  },
  execute(reply) {
    window.dispatchEvent(new CustomEvent("record-reply", { detail: reply }));
    return { ok: true };
  },
};

export function registerActions(actions) {
  actions.register(stockAction);
  if (document.documentElement.dataset.kind !== "hospital") return;
  actions.register(fillRequest);
  actions.register(recordReply);
}
