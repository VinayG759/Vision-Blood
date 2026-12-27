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

export function registerActions(actions) {
  actions.register(stockAction);
  if (document.documentElement.dataset.kind === "hospital") actions.register(fillRequest);
}
