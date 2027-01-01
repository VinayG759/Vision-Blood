import { ChevronDown, Droplet, Hospital, Landmark, MapPin } from "lucide-react";
import { useEffect, type RefObject } from "react";
import type { City } from "../city/city";
import { km, PLACES, type PlaceId } from "../data/places";
import "./sites.css";

const ICON = { hospital: Hospital, bank: Droplet, register: Landmark };

export interface SitesProps {
  here: PlaceId;
  /** Where every site lives. */
  addresses: Partial<Record<PlaceId, string>>;
  /** This visitor's private room. It goes along, so every site they open belongs to the same story. */
  room?: { code: string; visit: string } | null;
}

const list = (addresses: SitesProps["addresses"]) => Object.entries(addresses) as [PlaceId, string][];
/** Straight to a site's app: Lakeside's plain address is the landing page. */
export const linkTo = (address: string, room: SitesProps["room"]) => `${new URL("/", address)}?${room ? `room=${room.code}&visit=${room.visit}` : "start"}`;

/** The name of this site. While it is free to leave, pressing the name lists all the others. */
export function SiteName({ here, addresses, room, free }: SitesProps & { free: boolean }) {
  const Sign = ICON[PLACES[here].kind];
  if (!free) return <strong className="where"><Sign size={21} aria-hidden="true" />{PLACES[here].name}</strong>;
  return (
    <>
      <button className="where" popoverTarget="sites" aria-label={`${PLACES[here].name}. See all sites`}><Sign size={21} aria-hidden="true" />{PLACES[here].name}<ChevronDown size={21} aria-hidden="true" /></button>
      <nav id="sites" className="sites" popover="auto" aria-label="All sites">
        {list(addresses).map(([id, address]) => {
          const { name, kind } = PLACES[id], Icon = ICON[kind];
          return <a key={id} href={linkTo(address, room)} aria-current={id === here ? "page" : undefined}><Icon size={24} aria-hidden="true" /><strong>{name}</strong><span>{id === here ? <><MapPin size={17} aria-hidden="true" />You are here</> : `${km(here, id)} km`}</span></a>;
        })}
      </nav>
    </>
  );
}

/** While this site is free to leave, pressing a building in the city opens that place's site. */
export function useBuildings(city: RefObject<City | null>, ready: boolean, free: boolean, { addresses, room }: SitesProps, visit: (link: string) => void) {
  useEffect(() => {
    if (ready) city.current!.open(free ? list(addresses).map(([id]) => id) : null, (id) => visit(linkTo(addresses[id]!, room)));
  }, [ready, free, addresses, room, visit]);
}
