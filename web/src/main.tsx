import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-condensed/700.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { askOwnAgent, newEngine } from "./agents/engine";
import { Finder } from "./agents/finder";
import { reportCount, type Count } from "./agents/report";
import type { City } from "./city/city";
import { answersFor, PLACES, type Group, type PlaceId } from "./data/places";
import { Room } from "./room/room";
import { Desk } from "./screens/Desk";
import { Hospital } from "./screens/Hospital";

const { site, addresses, switchboard } = JSON.parse(document.getElementById("site")!.textContent!) as { site: PlaceId; addresses: Record<PlaceId, string>; switchboard: string };

/** `?room=…&visit=…` is this visitor's private room. `?desk` opens a hospital as the staff who get the alarm. */
const link = new URLSearchParams(location.search);
const staff = link.has("desk") || PLACES[site].kind !== "hospital";
const joined = link.get("room") ? Room.join(switchboard, link.get("room")!, link.get("visit") ?? "", site) : null;
let room: Room | null = joined;

/** The room in the address if it still exists, otherwise a new one, kept in the address so a reload comes back to it. */
async function openRoom(): Promise<Room> {
  const alive = room && (await new Promise<boolean>((known) => { room!.on(({ link }) => { if (link !== "connecting") known(link !== "ended"); }); }));
  if (alive) return room!;
  room = await Room.create(switchboard, site);
  history.replaceState(null, "", `?room=${room.code}&visit=${room.visit}`);
  return room;
}

const engine = () => newEngine(room?.visit);
const say = (words: string) => askOwnAgent(words, room?.visit);

async function readStock(group: Group): Promise<number> {
  const at = new URL(`${switchboard}/api/stock/${answersFor(site)}`);
  at.search = new URLSearchParams({ group, visit: room?.visit ?? "" }).toString();
  const reply = await fetch(at);
  if (!reply.ok) throw new Error("The stock list cannot be read right now.");
  return (await reply.json()).units;
}

async function readRegister(): Promise<Count[]> {
  const reply = await fetch(`${switchboard}/api/register?${new URLSearchParams({ visit: room?.visit ?? "" })}`);
  if (!reply.ok) throw new Error("The register cannot be read right now.");
  return reply.json();
}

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

const visit = (link: string) => location.assign(link);

createRoot(document.getElementById("root")!).render(
  staff
    ? <Desk site={site} room={joined} readStock={readStock} report={(group) => reportCount(group, say)} readRegister={readRegister} say={say} openCity={openCity} addresses={addresses} visit={visit} />
    : <Hospital home={site} finder={new Finder(engine, site, addresses)} openCity={openCity} say={say} addresses={addresses} openRoom={openRoom} joined={joined} newEngine={() => newEngine()} visit={visit} />,
);
