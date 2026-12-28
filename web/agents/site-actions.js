// What this site's own agent may do on its own page.
import { STOCK_AT } from "./bridge/stock.js";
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

// Only the blood group is the agent's to say. The register reads the number from this bank's own records.
const reportCount = {
  name: "report_count",
  description: "Tell the National Blood Register how many units of one blood group this place has now. The number is read from this place's own records.",
  effect: "write",
  inputSchema: stockAction.inputSchema,
  slyData: { reads: ["visit"] },
  async execute({ group }, { slyData }) {
    if (!slyData?.visit) throw new Error("There is nothing to report until a hospital is connected.");
    const at = new URL(STOCK_AT.replace("/api/stock/", "/api/register/"));
    at.search = new URLSearchParams({ group, visit: slyData.visit }).toString();
    const response = await fetch(at, { method: "POST" });
    if (!response.ok) throw new Error("The register did not get this count.");
    const receipt = await response.json();
    window.dispatchEvent(new CustomEvent("count-reported", { detail: receipt }));
    return receipt;
  },
};

export function registerActions(actions) {
  actions.register(stockAction);
  if (document.documentElement.dataset.kind !== "hospital") return actions.register(reportCount);
  actions.register(fillRequest);
  actions.register(recordReply);
}
