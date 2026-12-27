import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-condensed/700.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { askOwnAgent, newEngine } from "./agents/engine";
import { Finder } from "./agents/finder";
import type { City } from "./city/city";
import { PLACES, type PlaceId } from "./data/places";
import { Hospital } from "./screens/Hospital";

const { site, addresses } = JSON.parse(document.getElementById("site")!.textContent!) as { site: PlaceId; addresses: Record<PlaceId, string> };

/** Phones have no city, so its code is only fetched once there is room for it on the screen. */
async function openCity(host: HTMLElement): Promise<City> {
  await new Promise<void>((roomy) => {
    const watch = new ResizeObserver(() => {
      if (!host.clientWidth) return;
      watch.disconnect();
      roomy();
    });
    watch.observe(host);
  });
  const [{ createCity }] = await Promise.all([import("./city/city"), document.fonts.ready]);
  return createCity(host);
}

const hospitals = Object.fromEntries(Object.entries(addresses).filter(([id]) => PLACES[id as PlaceId]?.kind === "hospital"));

createRoot(document.getElementById("root")!).render(
  PLACES[site].kind === "hospital"
    ? <Hospital home={site} finder={new Finder(newEngine, site, addresses)} openCity={openCity} say={askOwnAgent} hospitals={hospitals} />
    : <main className="band plain"><h1>{PLACES[site].name}</h1></main>,
);
