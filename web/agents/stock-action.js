// The one action every site shares: how many units of a blood group it holds. STOCK is written by the build.
import { STOCK } from "./stock.js";

export function checkStock({ group }) {
  return STOCK.map(({ units, ...place }) => ({ place: place.place, name: place.name, group, units: units[group], hoursSinceUpdate: place.hoursSinceUpdate }));
}

export const stockAction = {
  name: "check_stock",
  description: "Read how many units of one blood group are in stock now, and how many hours ago that was updated. Changes nothing.",
  effect: "read",
  inputSchema: {
    type: "object",
    properties: { group: { type: "string", enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"], description: "The blood group." } },
    required: ["group"],
    additionalProperties: false,
  },
  execute: checkStock,
};
