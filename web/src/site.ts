import type { PlaceId } from "./data/places";

/** What the build wrote into this site's page: who it is and where the others live. */
export const { site, addresses, switchboard } = JSON.parse(document.getElementById("site")!.textContent!) as { site: PlaceId; addresses: Record<PlaceId, string>; switchboard: string };
