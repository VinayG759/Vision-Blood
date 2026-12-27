// What other agent sites may ask of this one. The stock is made up and already public, so any site may read it.
import { stockAction } from "./stock-action.js";

export function registerActions(actions) {
  actions.register({ ...stockAction, availability: "bridge", callerOrigins: ["*"] });
}
