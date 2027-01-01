import { startTransition, Suspense, useEffect, useLayoutEffect, useState, type ComponentType } from "react";
import type { Group, PlaceId } from "../data/places";

export interface Need { group: Group; units: number }
type Screen = "landing" | "app";

/** Lakeside's plain address explains the project first. Every other address is the app itself. */
export function opens(site: PlaceId, search: string): Screen {
  const link = new URLSearchParams(search);
  return site === "lakeside" && !["start", "desk", "room"].some((word) => link.has(word)) ? "landing" : "app";
}

export interface RootProps {
  site: PlaceId;
  landing: ComponentType<{ onStart: (first?: Need) => void }>;
  app: ComponentType<{ first?: Need }>;
}

/** Shows what the address asks for. Starting changes the address, so the browser's back button leads here again. */
export function Root({ site, landing: Landing, app: App }: RootProps) {
  const [{ screen, first }, setNow] = useState<{ screen: Screen; first?: Need }>(() => ({ screen: opens(site, location.search) }));
  useEffect(() => {
    const moved = () => startTransition(() => setNow((was) => ({ ...was, screen: opens(site, location.search) })));
    addEventListener("popstate", moved);
    return () => removeEventListener("popstate", moved);
  }, [site]);
  useLayoutEffect(() => { if (screen === "app") scrollTo(0, 0); }, [screen]);

  function start(wanted?: Need) {
    history.pushState(null, "", "?start");
    startTransition(() => setNow({ screen: "app", first: wanted }));
  }
  return <Suspense>{screen === "landing" ? <Landing onStart={start} /> : <App first={first} />}</Suspense>;
}
