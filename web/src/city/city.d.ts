import type { Answer } from "../agents/reply";
import type { Group, PlaceId } from "../data/places";

export interface City {
  setHome(id: PlaceId): void;
  /** The sites a press on their building may open, or null while nobody should leave. */
  open(ids: PlaceId[] | null, go: (id: PlaceId) => void): void;
  /** Something covers the city: it goes on, but nothing is drawn. */
  rest(on: boolean): void;
  need(group: Group, units: number, groupIndex: number): void;
  ask(id: PlaceId): void;
  reply(answer: Answer): void;
  highlight(id: PlaceId, units: number): void;
  none(): void;
  ring(id: PlaceId): void;
  talk(id: PlaceId): void;
  ride(from: PlaceId, to: PlaceId): void;
  /** The visitor's own site: a building of its own, marked as not verified. Null takes it away. */
  guest(site: { state: "ready" | "asking" | "replied" | "silent"; note: string } | null): void;
  reset(): void;
  destroy(): void;
  speed(): { tier: number; distance: number };
}
export function createCity(host: HTMLElement): City;
