// The six made-up places. Every name and number here is invented for the demo. Stock lives in each place's own database.
export const GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export type Group = (typeof GROUPS)[number];
export type PlaceId = "lakeside" | "northgate" | "eastside" | "riverside" | "register" | "hilltop";

export interface Place {
  id: PlaceId;
  name: string;
  short: string;
  kind: "hospital" | "bank" | "register";
  /** Position on the city grid. One block is one kilometre. */
  block: [number, number];
  phone: string;
}

export const PLACES: Record<PlaceId, Place> = {
  lakeside: { id: "lakeside", name: "Lakeside Hospital", short: "Lakeside", kind: "hospital", block: [0, 0], phone: "000 555 0142" },
  northgate: { id: "northgate", name: "Northgate Hospital", short: "Northgate", kind: "hospital", block: [-3, -3], phone: "000 555 0119" },
  eastside: { id: "eastside", name: "Eastside Blood Bank", short: "Eastside", kind: "bank", block: [3, 1], phone: "000 555 0187" },
  riverside: { id: "riverside", name: "Riverside Blood Bank", short: "Riverside", kind: "bank", block: [-2, 3], phone: "000 555 0163" },
  hilltop: { id: "hilltop", name: "Hilltop Blood Bank", short: "Hilltop", kind: "bank", block: [5, -4], phone: "000 555 0154" },
  register: { id: "register", name: "National Blood Register", short: "Register", kind: "register", block: [1, -4], phone: "000 555 0100" },
};

/** Distance by road: blocks across plus blocks down. */
export function km(a: PlaceId, b: PlaceId): number {
  const [ax, ay] = PLACES[a].block;
  const [bx, by] = PLACES[b].block;
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

/** The register has no blood itself: it answers for Hilltop, which has no website. */
export const answersFor = (site: PlaceId): PlaceId => (site === "register" ? "hilltop" : site);
