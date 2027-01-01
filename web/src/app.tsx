import { useEffect, useState } from "react";
import { askOwnAgent, newEngine, prepareAgents } from "./agents/engine";
import { Finder, recordReader, visitFor } from "./agents/finder";
import { reportCount, type Count } from "./agents/report";
import type { City } from "./city/city";
import { answersFor, PLACES, type Group, type PlaceId } from "./data/places";
import { opens, type Need } from "./landing/Root";
import { Room } from "./room/room";
import { Desk, type Fridge } from "./screens/Desk";
import { Hospital } from "./screens/Hospital";
import { addresses, site, switchboard } from "./site";

let room: Room | null = null;

/** `?room=…&visit=…` is this visitor's private room. `?desk` opens a hospital as the staff who get the alarm.
 *  `?beside` is a staff screen shown next to the hospital's, on the same computer. */
function enter() {
  const link = new URLSearchParams(location.search), code = link.get("room");
  if (code && code !== room?.code) room = Room.join(switchboard, code, link.get("visit") ?? "", site);
  return { joined: room, staff: link.has("desk") || PLACES[site].kind !== "hospital", beside: link.has("beside") };
}

/** This visitor's room if it still exists, otherwise a new one, kept in the address so a reload comes back to it. */
async function openRoom(): Promise<Room> {
  const alive = room && (await new Promise<boolean>((known) => { room!.on(({ link }) => { if (link !== "connecting") known(link !== "ended"); }); }));
  if (!alive) room = await Room.create(switchboard, site);
  // Someone who already went back to the landing page keeps that address.
  if (opens(site, location.search) === "app") history.replaceState(null, "", `?room=${room!.code}&visit=${room!.visit}`);
  return room!;
}

const engine = (liar?: PlaceId) => newEngine(visitFor(room?.visit, liar));
const say = (words: string) => askOwnAgent(words, room?.visit);

async function readStock(group: Group): Promise<Fridge> {
  const at = new URL(`${switchboard}/api/bags/${answersFor(site)}`);
  at.search = new URLSearchParams({ group, visit: room?.visit ?? "" }).toString();
  const reply = await fetch(at);
  if (!reply.ok) throw new Error("The stock list cannot be read right now.");
  return reply.json();
}

async function readRegister(): Promise<Count[]> {
  const reply = await fetch(`${switchboard}/api/register?${new URLSearchParams({ visit: room?.visit ?? "" })}`);
  if (!reply.ok) throw new Error("The register cannot be read right now.");
  return reply.json();
}

const NO_CITY = "(max-width: 700px)"; // as in styles.css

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
  void prepareAgents();
  return createCity(host);
}

const visit = (link: string) => location.assign(link);

const ownSite = () => newEngine();

export function App({ first }: { first?: Need }) {
  const [{ joined, staff, beside }] = useState(enter);
  const [finder] = useState(() => new Finder(engine, site, addresses, recordReader(switchboard, () => room?.visit)));
  useEffect(() => () => finder.cancel(), [finder]);
  useEffect(() => { if (beside || matchMedia(NO_CITY).matches) void prepareAgents(); }, [beside]); // otherwise openCity does
  return staff
    ? <Desk site={site} beside={beside} room={joined} readStock={readStock} report={(group) => reportCount(group, say)} readRegister={readRegister} say={say} openCity={beside ? undefined : openCity} addresses={addresses} visit={visit} />
    : <Hospital home={site} first={first} finder={finder} openCity={openCity} say={say} addresses={addresses} openRoom={openRoom} joined={joined} newEngine={ownSite} visit={visit} />;
}
