// The six made-up places. Every name, number and stock count here is invented for the demo.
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
  stock?: Record<Group, number>;
  stockAgeHours?: number;
}

const stock = (...units: number[]) => Object.fromEntries(GROUPS.map((g, i) => [g, units[i] ?? 0])) as Record<Group, number>;

export const PLACES: Record<PlaceId, Place> = {
  lakeside: { id: "lakeside", name: "Lakeside Hospital", short: "Lakeside", kind: "hospital", block: [0, 0], phone: "000 555 0142", stock: stock(9, 1, 8, 0, 5, 0, 12, 0), stockAgeHours: 1 },
  northgate: { id: "northgate", name: "Northgate Hospital", short: "Northgate", kind: "hospital", block: [-3, -3], phone: "000 555 0119", stock: stock(6, 2, 5, 0, 3, 0, 7, 0), stockAgeHours: 1 },
  eastside: { id: "eastside", name: "Eastside Blood Bank", short: "Eastside", kind: "bank", block: [3, 1], phone: "000 555 0187", stock: stock(5, 2, 6, 1, 4, 3, 8, 0), stockAgeHours: 1 },
  riverside: { id: "riverside", name: "Riverside Blood Bank", short: "Riverside", kind: "bank", block: [-2, 3], phone: "000 555 0163", stock: stock(7, 3, 4, 0, 2, 2, 9, 1), stockAgeHours: 1 },
  hilltop: { id: "hilltop", name: "Hilltop Blood Bank", short: "Hilltop", kind: "bank", block: [5, -4], phone: "000 555 0154", stock: stock(4, 1, 3, 0, 2, 2, 5, 1), stockAgeHours: 1 },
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
