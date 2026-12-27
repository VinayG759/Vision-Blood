// The six places as the city draws them: one block is one kilometre.
import { PLACES } from "../data/places";

export const P = 10;
export const GREEN = 0x35e08a;
const KIND = { hospital: "hosp", bank: "bank", register: "reg" };
const ROOF = { eastside: 0xe9b949, riverside: 0xe58f6c, hilltop: 0x7ab7c9 };

export const all = Object.values(PLACES).map((p) => ({ id: p.id, s: p.short, c: p.block, k: KIND[p.kind], col: ROOF[p.id], x: p.block[0] * P, z: p.block[1] * P }));
/** The visitor's own site. Its lot stays free, and it is drawn only while it is connected. */
export const guest = { id: "guest", s: "Your site", c: [3, 5], k: "guest", x: 3 * P, z: 5 * P };
export const sites = Object.fromEntries(all.map((p) => [p.id, p]));
