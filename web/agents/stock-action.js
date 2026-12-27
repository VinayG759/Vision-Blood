// The one action every site shares: how many units of a blood group are in its own database now.
import { STOCK_AT } from "./stock.js";

export const stockAction = {
  name: "check_stock",
  description: "Read from this place's own database how many units of one blood group are in stock now, and how many hours ago they were counted. Changes nothing.",
  effect: "read",
  inputSchema: {
    type: "object",
    properties: { group: { type: "string", enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"], description: "The blood group." } },
    required: ["group"],
    additionalProperties: false,
  },
  // Which visitor's copy of the stock to read. It travels outside the messages, so no AI ever sees it.
  slyData: { reads: ["visit"] },
  async execute({ group }, { slyData }) {
    const at = new URL(STOCK_AT);
    at.searchParams.set("group", group);
    if (slyData?.visit) at.searchParams.set("visit", slyData.visit);
    const response = await fetch(at);
    if (!response.ok) throw new Error("The stock list cannot be read right now.");
    return response.json();
  },
};
